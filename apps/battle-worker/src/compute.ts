import { parentPort } from "node:worker_threads";
import { z } from "zod";
import { computeFailureDiagnostic } from "./diagnostics";
import {
  hashCanonicalState,
  createCanonicalIdRecord,
  type CanonicalBattleState,
} from "@poke-lounge/battle/canonical-state";
import { createInitialBattleState } from "@poke-lounge/battle/ruleset";
import {
  Gen4CompetitiveActionRejectedError,
  getGen4CompetitiveActionRequest,
  initializeGen4Canonical,
} from "@poke-lounge/battle/gen4/canonical";
import type { ResolvedTurnPresentation } from "@poke-lounge/battle/battle-presentation";
import { readBattlerForms } from "@poke-lounge/battle/battler-forms";
import { defaultGen4Action } from "@poke-lounge/battle/gen4/engine";
import { createSeededRandom } from "@poke-lounge/battle/prng";
import {
  COMPETITIVE_RULESET_V2,
  COMPETITIVE_RULESET_VERSION,
} from "@poke-lounge/battle/competitive-ruleset-config";
import { validateCompetitiveAction, resolveTurn } from "@poke-lounge/battle/resolve-turn";
import { getCompetitiveActionPlayerIds } from "@poke-lounge/battle/actions";
import {
  normalizeCompetitiveParty,
  restoreCompetitiveParty,
  CompetitivePartyValidationError,
} from "@poke-lounge/battle/competitive-party";
import { acceptPartySubmission, PartyAcceptanceError } from "@poke-lounge/battle/party-acceptance";
import { chooseAiCompetitiveAction, createAiStarterParty } from "@poke-lounge/battle/ai-policy";
import { getStarterLevel, getStarterSpeciesIds } from "@poke-lounge/battle/starter-selection";
import {
  createAiAdventure,
  advanceAiAdventure,
  aiCompetitiveParty,
  type AiAdventureState,
} from "@poke-lounge/battle/adventure/ai-world";
import { getRoundStartPosition } from "@poke-lounge/battle/round-start";
import { getTournamentGatherPosition } from "@poke-lounge/battle/tournament-gathering";
import {
  getExperienceMultiplier,
  getPartyExperienceRatio,
  sharesPartyExperience,
} from "@poke-lounge/battle/round-settings";
import {
  requestSchema,
  partySchema,
  actionSchema,
  ENGINE_VERSION,
  type ComputeRequest,
  type ComputeResponse,
} from "./protocol";
import { getContext } from "./runtime-data";
import {
  settleTournamentExperience,
  completeTournamentProgression,
  getTournamentRewardParty,
  learnAvailableTournamentMoves,
} from "@poke-lounge/battle/tournament-experience";

/** The caller's input broke a rule; anything else thrown by a computation is an internal fault. */
class ComputeInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ComputeInputError";
  }
}

function logComputeEvent(
  level: "warn" | "error",
  event: string,
  fields: Record<string, unknown>,
): void {
  process.stderr.write(
    JSON.stringify({ level, event, timestamp: new Date().toISOString(), ...fields }) + "\n",
  );
}

function state(value: unknown): CanonicalBattleState {
  const parsed = z
    .object({
      rulesetVersion: z.literal(COMPETITIVE_RULESET_VERSION),
      turn: z.number().int().nonnegative(),
      participantIds: z.array(z.string()).length(2),
      playersById: z.record(z.string(), z.unknown()),
    })
    .safeParse(value);
  if (!parsed.success) throw new Error("Invalid battle state", { cause: parsed.error });
  if (parsed.data.participantIds[0] === parsed.data.participantIds[1])
    throw new Error("Duplicate participants");
  return value as CanonicalBattleState;
}
function project(value: CanonicalBattleState) {
  return {
    rulesetVersion: value.rulesetVersion,
    turn: value.turn,
    participantIds: value.participantIds,
    playersById: Object.fromEntries(
      value.participantIds.map(playerId => {
        const player = value.playersById[playerId]!;
        return [
          playerId,
          {
            playerId,
            activeSlotIndex: player.activeSlotIndex,
            ...(player.actionRequest
              ? { actionRequest: getGen4CompetitiveActionRequest(value, playerId) }
              : {}),
            team: player.team.map(member => ({
              speciesId: member.speciesId,
              slotIndex: member.slotIndex,
              level: member.level,
              maxHp: member.maxHp,
              currentHp: member.currentHp,
              status: member.status,
              statStages: member.statStages,
              ...(member.experience !== undefined ? { experience: member.experience } : {}),
              ...(member.experienceGained !== undefined
                ? { experienceGained: member.experienceGained, previousLevel: member.previousLevel }
                : {}),
              moves: member.moves.map(({ moveId, pp }) => ({ moveId, pp })),
            })),
          },
        ];
      }),
    ),
    terminal: value.terminal,
    ...(value.lastTurnPresentation
      ? { lastTurnPresentation: { ...value.lastTurnPresentation, ...projectForms(value) } }
      : {}),
  };
}
/** A room never gets the session, so it is told who has a doll or another form on the field. */
function projectForms(value: CanonicalBattleState): Pick<ResolvedTurnPresentation, "forms"> {
  const forms = value.gen4Session ? readBattlerForms(value.gen4Session) : null;
  if (!forms) return {};
  const [first, second] = value.participantIds;
  return {
    forms: createCanonicalIdRecord([
      [first, forms[0]],
      [second, forms[1]],
    ]),
  };
}
function pack(value: CanonicalBattleState) {
  return {
    state: value,
    publicState: project(value),
    stateHash: hashCanonicalState(value),
    requiredPlayerIds: value.terminal ? [] : getCompetitiveActionPlayerIds(value),
  };
}
async function calculate(input: ComputeRequest): Promise<unknown> {
  const op = input.operation;
  switch (op.kind) {
    case "normalize-party": {
      const party = normalizeCompetitiveParty(partySchema.parse(op.party), {
        requireBattleReady: !op.restore,
      });
      if (op.starterSelection) {
        await getContext();
        const candidates = getStarterSpeciesIds(op.starterSelection);
        if (
          party.members.length !== 1 ||
          party.members[0]!.level !==
            getStarterLevel(op.starterSelection, party.members[0]!.speciesId) ||
          !candidates.includes(party.members[0]!.speciesId)
        ) {
          throw new ComputeInputError("Invalid starter party");
        }
      }
      return op.restore ? restoreCompetitiveParty(party) : party;
    }
    case "accept-party": {
      const accepted = acceptPartySubmission(
        {
          proposed: partySchema.parse(op.party),
          roster: op.roster,
          previousParty: op.previousParty,
          nowMs: op.nowMs,
          trusted: op.trusted,
          starterSelection: op.starterSelection,
        },
        (await getContext()).pokemonData,
      );
      for (const rejection of accepted.rejections) {
        logComputeEvent("warn", "compute.party_rejected", {
          requestId: input.requestId,
          roomInstanceId: input.roomInstanceId,
          operation: op.kind,
          ...rejection,
          partial: true,
        });
      }
      return accepted;
    }
    case "settle-tournament": {
      const next = settleTournamentExperience(state(op.state));
      next.tournamentRewardParties = Object.fromEntries(
        next.participantIds.map(id => {
          const previousLevels = Object.fromEntries(
            next.playersById[id]!.team.map(member => [
              member.slotIndex,
              member.previousLevel ?? member.level,
            ]),
          );
          return [
            id,
            learnAvailableTournamentMoves(
              getTournamentRewardParty(next, id),
              previousLevels,
              op.aiPlayerIds.includes(id),
            ),
          ];
        }),
      );
      return pack(next);
    }
    case "complete-progression": {
      const party = normalizeCompetitiveParty(partySchema.parse(op.party));
      const proposed = partySchema.parse(op.proposed);
      try {
        return completeTournamentProgression(party, proposed, op.previousLevels);
      } catch (error) {
        // It rejects a proposal with a plain Error; TypeError and the like remain internal faults.
        if (!(error instanceof Error) || error.constructor !== Error) throw error;
        const rejected = new ComputeInputError(error.message);
        rejected.stack = error.stack;
        throw rejected;
      }
    }
    case "initial-party": {
      await getContext();
      const random = createSeededRandom(op.seed);
      return createAiStarterParty(() => random.next(), op.starterSelection);
    }
    case "initialize": {
      const players = op.players.map(p => ({
        playerId: p.playerId,
        seed: p.seed,
        party: restoreCompetitiveParty(
          normalizeCompetitiveParty(partySchema.parse(p.party), { requireBattleReady: false }),
        ),
      }));
      const draft = createInitialBattleState([players[0]!, players[1]!]);
      return pack(initializeGen4Canonical(draft, createSeededRandom(`${op.seed}:initial`)));
    }
    case "validate": {
      validateCompetitiveAction({
        state: state(op.state),
        playerId: op.playerId,
        action: actionSchema.parse(op.action),
      });
      return { valid: true };
    }
    case "resolve": {
      const current = state(op.state);
      const actions = Object.entries(op.actions).map(
        ([key, value]) => [key, actionSchema.parse(value)] as const,
      );
      const result = resolveTurn({
        state: current,
        actionsByPlayerId: createCanonicalIdRecord(actions),
        random: createSeededRandom(`${op.seed}:${current.turn}`),
      });
      return pack(result.state);
    }
    case "choose-ai": {
      const current = state(op.state);
      const random = createSeededRandom(op.seed);
      const action = chooseAiCompetitiveAction(current, op.playerId, {
        difficulty: op.difficulty,
        random: () => random.next(),
      });
      try {
        validateCompetitiveAction({ state: current, playerId: op.playerId, action });
        return action;
      } catch (error) {
        if (!(error instanceof Gen4CompetitiveActionRejectedError)) throw error;
        const fallback = defaultGen4Action(getGen4CompetitiveActionRequest(current, op.playerId));
        if (!fallback || fallback.kind === "item" || fallback.kind === "wait") throw error;
        validateCompetitiveAction({ state: current, playerId: op.playerId, action: fallback });
        return fallback;
      }
    }
    case "forfeit": {
      const current = structuredClone(state(op.state));
      const winner = current.participantIds.find(id => id !== op.loserPlayerId);
      if (!winner || !current.participantIds.includes(op.loserPlayerId))
        throw new Error("Invalid forfeiting player");
      current.terminal = {
        winnerPlayerId: winner,
        loserPlayerId: op.loserPlayerId,
        reason: "forfeit",
        scoreByPlayerId: createCanonicalIdRecord([
          [winner, COMPETITIVE_RULESET_V2.scores.win],
          [op.loserPlayerId, COMPETITIVE_RULESET_V2.scores.loss],
        ]),
      };
      return pack(current);
    }
    case "ai-step": {
      const context = {
        ...(await getContext()),
        experienceMultiplier: getExperienceMultiplier(op.roundDurationMs),
        sharePartyExperience: sharesPartyExperience(op.roundDurationMs),
        partyExperienceRatio: getPartyExperienceRatio(op.roundDurationMs),
      };
      const adventure = op.adventure
        ? (structuredClone(op.adventure) as AiAdventureState)
        : createAiAdventure(
            normalizeCompetitiveParty(partySchema.parse(op.party)),
            op.nowMs,
            context,
          );
      if (op.starting || (!op.adventure && op.roundIndex === 1)) {
        const position = getRoundStartPosition(op.playerId, op.playerIds);
        adventure.position = { x: position.x, y: position.y };
        adventure.facing = position.facing;
        adventure.path = [];
        adventure.battle = null;
        adventure.activity = "idle";
        adventure.updatedAtMs = op.nowMs;
        adventure.readyAtMs = op.startAtMs ?? op.nowMs;
      }
      if (!op.starting) {
        const random = createSeededRandom(op.seed);
        advanceAiAdventure(
          adventure,
          op.nowMs,
          op.roundIndex,
          op.preparing,
          context,
          () => random.next(),
          op.difficulty,
        );
      }
      if (op.gathering) {
        const position = getTournamentGatherPosition(op.playerId, op.playerIds);
        adventure.position = { x: position.x, y: position.y };
        adventure.facing = position.facing;
        adventure.path = [];
        adventure.battle = null;
      }
      return { adventure, party: aiCompetitiveParty(adventure) };
    }
  }
}

async function run(raw: unknown): Promise<ComputeResponse> {
  const input = requestSchema.parse(raw);
  const identity = {
    protocolVersion: 1 as const,
    requestId: input.requestId,
    roomInstanceId: input.roomInstanceId,
    stateRevision: input.stateRevision,
    engineVersion: ENGINE_VERSION,
  };
  try {
    return { ...identity, ok: true, data: await calculate(input) };
  } catch (error) {
    const partyRule =
      error instanceof PartyAcceptanceError
        ? error.rule
        : error instanceof CompetitivePartyValidationError
          ? error.reason
          : error instanceof z.ZodError
            ? "party-schema-invalid"
            : null;
    if (
      (input.operation.kind === "accept-party" || input.operation.kind === "normalize-party") &&
      partyRule !== null
    ) {
      logComputeEvent("warn", "compute.party_rejected", {
        requestId: input.requestId,
        roomInstanceId: input.roomInstanceId,
        operation: input.operation.kind,
        rule: partyRule,
        issues: computeFailureDiagnostic(error).issues,
      });
    }
    const kind = input.operation.kind;
    // Classified by error type, so an engine fault in any operation is reported as COMPUTE_FAILED.
    const invalid =
      error instanceof PartyAcceptanceError ||
      error instanceof z.ZodError ||
      error instanceof ComputeInputError ||
      (error instanceof CompetitivePartyValidationError &&
        (kind === "accept-party" ||
          kind === "normalize-party" ||
          kind === "complete-progression")) ||
      (error instanceof Gen4CompetitiveActionRejectedError && kind === "validate");
    return {
      ...identity,
      ok: false,
      code: invalid ? "INVALID_INPUT" : "COMPUTE_FAILED",
      diagnostic: computeFailureDiagnostic(error),
    };
  }
}

// Workers own no database connection, room registry, queue or authoritative state.
void getContext()
  .then(() => parentPort?.postMessage({ ready: true, engineVersion: ENGINE_VERSION }))
  .catch(error => {
    logComputeEvent("error", "compute.assets_invalid", {
      diagnostic: computeFailureDiagnostic(error),
    });
    process.exit(1);
  });
parentPort?.on("message", (input: unknown) => {
  void run(input)
    .then(result => parentPort?.postMessage(result))
    .catch((error: unknown) => {
      // The request envelope itself was unusable; the parent restarts this thread.
      logComputeEvent("error", "compute.protocol_error", {
        diagnostic: computeFailureDiagnostic(error),
      });
      parentPort?.postMessage({ protocolError: true });
    });
});
