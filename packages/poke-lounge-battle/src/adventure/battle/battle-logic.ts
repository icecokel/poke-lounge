import { withObjectParticle, withSubjectParticle } from "../../battle-message-text";
import { formatBattleFaintMessage } from "../../battle-presentation";
import {
  restoreGen4FieldPokemon,
  resolveGen4Adventure,
  ensureGen4Adventure,
} from "../../gen4/adventure";
import { getGen4EscapeInfo, canUseGen4ItemOnMember, validateGen4Action } from "../../gen4/engine";
import { GEN4_ROM_ITEMS } from "../../gen4/rom-catalog.generated";
import { isMoveUsableWithoutRequest, STRUGGLE_MOVE_ID } from "../../competitive-ruleset-config";
import { awardGen4EffortValues } from "../../gen4/traits";
import {
  RUNTIME_ITEM_ROM_IDS,
  type RuntimeItemId,
  getRuntimeGameItem,
} from "../items/runtime-items";
import { getAutomaticFightAction, isGen4ActionLegal } from "../../gen4/request";
import type { Gen4Action, Gen4ActionRequest } from "../../gen4/types";
import type {
  BattleCommand,
  BattleMessageHpSnapshot,
  BattleMove,
  BattlePokemon,
  BattleScreenState,
} from "./battle-types";
import { syncActivePartyPokemon } from "./battle-party";
import {
  createBlackoutMessages,
  formatBallThrownMessage,
  formatCaptureSuccessMessage,
  formatTrainerVictoryMessage,
  ACTION_FAILURE_MESSAGE,
  getCaptureFailureMessage,
  NO_PP_MESSAGE,
  RUN_FAILURE_MESSAGE,
  SWITCH_FAILURE_MESSAGE,
  TRAINER_BATTLE_BALL_MESSAGES,
  TRAINER_BATTLE_RUN_MESSAGE,
} from "./battle-texts";
import { resolveGen4CaptureAttempt } from "./capture-logic";
import { materializeResolvedWildBattleReward, planWildVictoryReward } from "./wild-reward";
import { calculateGen4BattleStats } from "./gen4-pokemon-stats";

export { formatWildVictoryRewardMessage, materializeResolvedWildBattleReward } from "./wild-reward";

export const BATTLE_END_CONFIRM_MESSAGE = "전투가 종료되었다. 확인을 누르면 필드로 돌아간다.";
export const ULTRA_BALL_BONUS = 2;

export interface RunChanceInput {
  playerSpeed: number;
  opponentSpeed: number;
  runAttemptCount: number;
}

export interface RunAttemptInput extends RunChanceInput {
  randomByte?: number;
}

export interface RunAttemptResult {
  escaped: boolean;
  chanceByte: number;
  randomByte: number | null;
  nextRunAttemptCount: number;
}

export interface ChooseBattleCommandOptions {
  randomByte?: () => number;
  random?: () => number;
}

export interface ChooseBattleBagItemOptions {
  random?: () => number;
  itemCount?: number;
  captureRandom16?: () => number;
  captureRateMultiplier?: number;
}

export interface ChoosePlayerMoveOptions {
  random?: () => number;
}

export function popBattleMessage(state: BattleScreenState): BattleScreenState {
  if (state.messageQueue.length === 0) {
    return state.phase === "intro" || state.phase === "resolving"
      ? { ...state, phase: state.result ? "ended" : "command" }
      : state;
  }

  const [, ...rest] = state.messageQueue;
  const [, ...restHpSnapshots] = state.messageHpSnapshots ?? [];

  return applyPendingBattleExperienceReward({
    ...state,
    messageQueue: rest,
    messageHpSnapshots: restHpSnapshots,
    phase:
      rest.length === 0 && (state.phase === "intro" || state.phase === "resolving")
        ? state.result
          ? "ended"
          : "command"
        : state.phase,
  });
}

export function applyPendingBattleExperienceReward(state: BattleScreenState): BattleScreenState {
  return state.pendingExperienceReward &&
    state.pendingExperienceReward.message === state.messageQueue[0]
    ? materializeResolvedWildBattleReward(state)
    : state;
}

export function chooseBattleCommand(
  state: BattleScreenState,
  command: BattleCommand,
  options: ChooseBattleCommandOptions = {},
): BattleScreenState {
  if (state.phase !== "command") {
    return state;
  }

  if (!canPokemonBattle(state.player.pokemon)) return requirePlayerReplacement(state);

  // Older local battles can reach the first command without an engine request.
  if (!state.gen4Requests) state = ensureGen4Adventure(state, options.random);
  const req = state.gen4Requests![0];
  const escape =
    command === "run" && state.gen4Session ? getGen4EscapeInfo(state.gen4Session) : null;
  const automatic = getAutomaticFightAction(req);
  if (automatic && (automatic.kind === "continue" || command === "fight"))
    return resolveGen4Action(state, automatic, options.random);
  // A trainer battle is refused before any trapping check, and the turn is not spent.
  if (command === "run" && state.battleKind !== "wild")
    return {
      ...state,
      messageQueue: [TRAINER_BATTLE_RUN_MESSAGE],
      result: null,
      usedInventoryItemId: null,
    };
  if (
    command === "run" &&
    (escape?.trapped ?? req?.trapped) &&
    !(escape?.guaranteed ?? hasGuaranteedGen4Escape(state.player.pokemon))
  )
    return { ...state, messageQueue: [RUN_FAILURE_MESSAGE] };
  if (command === "pokemon" && req?.trapped)
    return { ...state, messageQueue: [SWITCH_FAILURE_MESSAGE] };
  if (command === "run") {
    const runAttempt =
      (escape?.guaranteed ?? hasGuaranteedGen4Escape(state.player.pokemon))
        ? {
            escaped: true,
            nextRunAttemptCount: state.runAttemptCount,
            chanceByte: 256,
            randomByte: null,
          }
        : resolveRunAttempt({
            playerSpeed: state.player.pokemon.speed,
            opponentSpeed: state.opponent.pokemon.speed,
            runAttemptCount: state.runAttemptCount,
            randomByte: options.randomByte?.(),
          });

    if (!runAttempt.escaped) {
      const next = resolveGen4Action(state, { kind: "wait" }, options.random);
      return {
        ...next,
        runAttemptCount: runAttempt.nextRunAttemptCount,
        messageQueue: [RUN_FAILURE_MESSAGE, ...next.messageQueue],
        messageHpSnapshots: [
          createBattleMessageHpSnapshot(state.player.pokemon, state.opponent.pokemon),
          ...(next.messageHpSnapshots ?? []),
        ],
      };
    }

    return {
      ...state,
      phase: "ended",
      runAttemptCount: runAttempt.nextRunAttemptCount,
      messageQueue: appendBattleEndConfirmMessage(["무사히 도망쳤다!"]),
      usedInventoryItemId: null,
      result: {
        winnerPlayerId: state.player.playerId,
        loserPlayerId: state.opponent.playerId,
        reason: "run",
      },
    };
  }

  if (command === "bag") {
    return {
      ...state,
      phase: "bag-select",
      selectedMoveId: null,
      messageQueue: [],
      result: null,
      usedInventoryItemId: null,
    };
  }

  if (command === "pokemon") {
    return {
      ...state,
      phase: "party-select",
      selectedMoveId: null,
      messageQueue: [],
      result: null,
      usedInventoryItemId: null,
    };
  }

  if (command !== "fight") {
    return {
      ...state,
      messageQueue: ["아직 사용할 수 없다."],
      usedInventoryItemId: null,
    };
  }

  return {
    ...state,
    phase: "move-select",
    messageQueue: [],
    usedInventoryItemId: null,
  };
}

export function chooseBattleBagItem(
  state: BattleScreenState,
  itemId: string,
  options: ChooseBattleBagItemOptions = {},
): BattleScreenState {
  if (state.phase !== "bag-select") {
    return state;
  }

  if (!canPokemonBattle(state.player.pokemon)) return requirePlayerReplacement(state);
  const itemCount = normalizeInventoryCount(options.itemCount ?? 0);
  if (itemId !== "pokeball" && itemId !== "ultraBall") {
    const romId = RUNTIME_ITEM_ROM_IDS[itemId as RuntimeItemId];
    if (itemCount <= 0)
      return { ...state, messageQueue: ["아이템이 없다!"], usedInventoryItemId: null };
    if (
      !romId ||
      !state.player.party.some(slot => slot.pokemon && canUseGen4ItemOnMember(romId, slot.pokemon))
    )
      return { ...state, messageQueue: ["효과가 없다."], usedInventoryItemId: null };
    return {
      ...state,
      phase: "party-select",
      pendingBattleItemId: itemId,
      messageQueue: [],
      usedInventoryItemId: null,
    };
  }

  // 몬스터볼은 의도적으로 무제한이라 보유 수량(itemCount)을 확인하지 않는다.
  return chooseCaptureBallItem(state, options, {
    itemId,
    displayName: battleItemDisplayName(itemId),
    ballBonus: itemId === "ultraBall" ? ULTRA_BALL_BONUS : 1,
  });
}

function chooseCaptureBallItem(
  state: BattleScreenState,
  options: ChooseBattleBagItemOptions,
  ball: CaptureBallConfig,
): BattleScreenState {
  if (state.battleKind !== "wild") {
    return {
      ...state,
      messageQueue: [...TRAINER_BATTLE_BALL_MESSAGES],
      result: null,
      usedInventoryItemId: null,
    };
  }

  const captureAttempt = resolveGen4CaptureAttempt({
    maxHp: state.opponent.pokemon.maxHp,
    currentHp: state.opponent.pokemon.currentHp,
    catchRate: Math.min(
      255,
      Math.max(
        1,
        Math.round(
          state.opponent.pokemon.catchRate * Math.max(0, options.captureRateMultiplier ?? 1),
        ),
      ),
    ),
    ballBonus: ball.ballBonus,
    statusBonus: ["asleep", "frozen"].includes(state.opponent.pokemon.status)
      ? 2
      : ["poisoned", "badlyPoisoned", "paralyzed", "burned"].includes(state.opponent.pokemon.status)
        ? 1.5
        : 1,
    random16: options.captureRandom16,
  });

  if (captureAttempt.caught) {
    return {
      ...state,
      phase: "ended",
      selectedMoveId: null,
      messageQueue: appendBattleEndConfirmMessage([
        formatBallThrownMessage(state.player.displayName, ball.displayName),
        formatCaptureSuccessMessage(state.opponent.pokemon.name),
      ]),
      usedInventoryItemId: ball.itemId,
      captureAttempt: {
        ballItemId: ball.itemId,
        caught: true,
        shakes: captureAttempt.shakes,
      },
      result: {
        winnerPlayerId: state.player.playerId,
        loserPlayerId: state.opponent.playerId,
        reason: "capture",
        capturedPokemon: restoreGen4FieldPokemon(state, 1),
      },
    };
  }

  const resolved = resolveGen4Action(state, { kind: "wait" }, options.random);
  return {
    ...resolved,
    usedInventoryItemId: ball.itemId,
    captureAttempt: { ballItemId: ball.itemId, caught: false, shakes: captureAttempt.shakes },
    messageQueue: [
      formatBallThrownMessage(state.player.displayName, ball.displayName),
      getCaptureFailureMessage(captureAttempt.shakes),
      ...resolved.messageQueue,
    ],
    messageHpSnapshots: [
      createBattleMessageHpSnapshot(state.player.pokemon, state.opponent.pokemon),
      createBattleMessageHpSnapshot(state.player.pokemon, state.opponent.pokemon),
      ...(resolved.messageHpSnapshots ?? []),
    ],
  };
}

function requirePlayerReplacement(state: BattleScreenState): BattleScreenState {
  return createPlayerFaintState({
    state,
    playerPokemon: state.player.pokemon,
    opponentPokemon: state.opponent.pokemon,
    // No turn was played, so the engine has not reported this faint.
    messageQueue: [formatBattleFaintMessage(state.player.pokemon.name)],
    selectedMoveId: null,
    turn: state.turn,
  });
}

export function isForcedPartySwitch(state: BattleScreenState): boolean {
  return (
    state.phase === "party-select" &&
    !state.pendingBattleItemId &&
    (state.gen4Requests?.[0].kind === "switch" || !canPokemonBattle(state.player.pokemon))
  );
}

export function choosePartySlot(
  state: BattleScreenState,
  slotIndex: number,
  random: () => number = Math.random,
): BattleScreenState {
  if (state.phase !== "party-select") {
    return state;
  }

  if (state.pendingBattleItemId) {
    const itemId = state.pendingBattleItemId;
    const pokemon = state.player.party.find(slot => slot.slotIndex === slotIndex)?.pokemon;
    const romId = RUNTIME_ITEM_ROM_IDS[itemId as RuntimeItemId];
    if (!pokemon || !romId || !canUseGen4ItemOnMember(romId, pokemon))
      return { ...state, messageQueue: ["효과가 없다."] };
    const resolved = resolveGen4Action(state, { kind: "item", itemId: romId, slotIndex }, random);
    return { ...resolved, usedInventoryItemId: resolved.pendingBattleItemId ? null : itemId };
  }
  return resolveGen4Action(state, { kind: "switch", slotIndex }, random);
}

export function calculateRunChanceByte({
  playerSpeed,
  opponentSpeed,
  runAttemptCount,
}: RunChanceInput): number {
  const normalizedPlayerSpeed = Math.max(0, Math.floor(playerSpeed));
  const normalizedOpponentSpeed = Math.max(0, Math.floor(opponentSpeed));

  if (normalizedOpponentSpeed === 0 || normalizedPlayerSpeed >= normalizedOpponentSpeed) {
    return 256;
  }

  const attemptCount = normalizeRunAttemptCount(runAttemptCount);
  const runValue =
    Math.floor((normalizedPlayerSpeed * 128) / normalizedOpponentSpeed) + attemptCount * 30;

  return runValue & 0xff;
}

export function resolveRunAttempt({
  playerSpeed,
  opponentSpeed,
  runAttemptCount,
  randomByte,
}: RunAttemptInput): RunAttemptResult {
  const attemptCount = normalizeRunAttemptCount(runAttemptCount);
  const chanceByte = calculateRunChanceByte({
    playerSpeed,
    opponentSpeed,
    runAttemptCount: attemptCount,
  });
  const nextRunAttemptCount = attemptCount + 1;

  if (chanceByte >= 256) {
    return {
      escaped: true,
      chanceByte,
      randomByte: null,
      nextRunAttemptCount,
    };
  }

  const normalizedRandomByte = normalizeRunRandomByte(randomByte ?? Math.random() * 256);

  return {
    escaped: chanceByte > normalizedRandomByte,
    chanceByte,
    randomByte: normalizedRandomByte,
    nextRunAttemptCount,
  };
}

export function choosePlayerMove(
  state: BattleScreenState,
  moveIndex: number,
  options: ChoosePlayerMoveOptions = {},
): BattleScreenState {
  if (state.phase !== "move-select") {
    return state;
  }

  if (!canPokemonBattle(state.player.pokemon)) return requirePlayerReplacement(state);
  if (!state.gen4Requests) state = ensureGen4Adventure(state, options.random);
  const request = state.gen4Requests![0];
  const automatic = getAutomaticFightAction(request);
  if (automatic) return resolveGen4Action(state, automatic, options.random);
  const move = state.player.pokemon.moves[moveIndex];
  if (!move) return state;
  if (!isBattleMoveSelectable(move, request))
    return move.pp <= 0 ? { ...state, messageQueue: [NO_PP_MESSAGE] } : state;
  return resolveGen4Action(state, { kind: "move", moveId: move.id }, options.random);
}

function appendBattleEndConfirmMessage(messages: string[]): string[] {
  return [...messages, BATTLE_END_CONFIRM_MESSAGE];
}

/**
 * Recalculate stored stats after effort values change. The next battle rebuilds stats from
 * them anyway, so without this the field showed a max HP one point below the battle's.
 * Damage taken is kept: current HP rises only by the max HP increase.
 */
function withRefreshedStats(pokemon: BattlePokemon): BattlePokemon {
  const stats = calculateGen4BattleStats(
    pokemon.baseStats,
    pokemon.level,
    pokemon.individualValues,
    pokemon.effortValues,
    pokemon.natureId,
  );
  // Shedinja always has 1 HP (see createBattlePokemon).
  const maxHp = pokemon.speciesId === 292 ? 1 : stats.maxHp;
  const currentHp =
    pokemon.currentHp === 0
      ? 0
      : Math.min(maxHp, pokemon.currentHp + Math.max(0, maxHp - pokemon.maxHp));
  return {
    ...pokemon,
    maxHp,
    currentHp,
    attack: stats.attack,
    defense: stats.defense,
    specialAttack: stats.specialAttack,
    specialDefense: stats.specialDefense,
    speed: stats.speed,
  };
}

function normalizeRunAttemptCount(runAttemptCount: number): number {
  return Math.max(0, Math.floor(runAttemptCount));
}

function normalizeRunRandomByte(randomByte: number): number {
  const integer = Number.isFinite(randomByte) ? Math.floor(randomByte) : 0;

  return ((integer % 256) + 256) % 256;
}

function normalizeInventoryCount(count: number): number {
  if (!Number.isFinite(count)) {
    return 0;
  }

  return Math.max(0, Math.floor(count));
}

function battleItemDisplayName(itemId: string): string {
  return getRuntimeGameItem(itemId)?.name ?? "아이템";
}

interface CaptureBallConfig {
  itemId: "pokeball" | "ultraBall";
  displayName: string;
  ballBonus: number;
}

function hasSupportedBattleMoveEffect(move: BattleMove): boolean {
  return move.competitiveEffectSupport !== "unsupported-primary";
}

export function isBattleMoveSelectable(move: BattleMove, request?: Gen4ActionRequest): boolean {
  return request
    ? isGen4ActionLegal(request, { kind: "move", moveId: move.id })
    : isMoveUsableWithoutRequest(move, hasSupportedBattleMoveEffect);
}

function createBattleMessageHpSnapshot(
  playerPokemon: BattlePokemon,
  opponentPokemon: BattlePokemon,
): BattleMessageHpSnapshot {
  return {
    playerCurrentHp: playerPokemon.currentHp,
    playerStatus: playerPokemon.status,
    opponentCurrentHp: opponentPokemon.currentHp,
    opponentStatus: opponentPokemon.status,
    attackHitTarget: null,
  };
}

interface EndOfTurnResolutionInput {
  state: BattleScreenState;
  playerPokemon: BattlePokemon;
  opponentPokemon: BattlePokemon;
  messageQueue: string[];
  selectedMoveId: number | null;
  turn: number;
}

/** The engine reports every faint, whatever its cause, so the queue already holds the message. */
function createOpponentFaintState(input: EndOfTurnResolutionInput): BattleScreenState {
  const player = syncActivePartyPokemon(input.state.player, input.playerPokemon);
  const opponent = syncActivePartyPokemon(input.state.opponent, input.opponentPokemon);
  const replacement = opponent.party.find(function findItem(slot) {
    return (
      slot.slotIndex !== opponent.activePartySlotIndex &&
      slot.pokemon !== null &&
      canPokemonBattle(slot.pokemon)
    );
  });

  if (replacement?.pokemon) {
    return {
      ...input.state,
      phase: "resolving",
      selectedMoveId: input.selectedMoveId,
      turn: input.turn,
      player,
      opponent: {
        ...opponent,
        pokemon: replacement.pokemon,
        activePartySlotIndex: replacement.slotIndex,
      },
      usedInventoryItemId: null,
      messageQueue: [
        ...input.messageQueue,
        `${withSubjectParticle(opponent.displayName)} ${withObjectParticle(replacement.pokemon.name)} 내보냈다!`,
      ],
      result: null,
    };
  }

  const reward =
    input.state.battleKind === "wild"
      ? planWildVictoryReward(input.state, player, input.opponentPokemon)
      : null;
  const victoryMessages = [
    ...input.messageQueue,
    ...(reward?.messages ?? []),
    // A wild victory ends with the experience messages; the result screen reports the win.
    ...(input.state.battleKind === "wild"
      ? []
      : [formatTrainerVictoryMessage(opponent.displayName)]),
  ];

  return {
    ...input.state,
    phase: "ended",
    selectedMoveId: input.selectedMoveId,
    turn: input.turn,
    player,
    opponent,
    usedInventoryItemId: null,
    messageQueue: appendBattleEndConfirmMessage(victoryMessages),
    pendingExperienceReward: reward?.pending ?? null,
    result: {
      winnerPlayerId: input.state.player.playerId,
      loserPlayerId: input.state.opponent.playerId,
      reason: "faint",
      ...reward?.activeGain,
    },
  };
}

/** The queue already holds the message for the fainted Pokémon. */
function createPlayerFaintState(input: EndOfTurnResolutionInput): BattleScreenState {
  const player = syncActivePartyPokemon(input.state.player, input.playerPokemon);
  const opponent = syncActivePartyPokemon(input.state.opponent, input.opponentPokemon);
  const hasAvailableReplacement = player.party.some(function testItem(slot) {
    return (
      slot.slotIndex !== player.activePartySlotIndex &&
      slot.pokemon !== null &&
      canPokemonBattle(slot.pokemon)
    );
  });

  if (hasAvailableReplacement) {
    return {
      ...input.state,
      phase: "party-select",
      selectedMoveId: input.selectedMoveId,
      turn: input.turn,
      player,
      opponent,
      usedInventoryItemId: null,
      messageQueue: [...input.messageQueue, "교체할 포켓몬을 선택해 주세요."],
      result: null,
    };
  }

  return {
    ...input.state,
    phase: "ended",
    selectedMoveId: input.selectedMoveId,
    turn: input.turn,
    player,
    opponent,
    usedInventoryItemId: null,
    messageQueue: appendBattleEndConfirmMessage([
      ...input.messageQueue,
      ...createBlackoutMessages(player.displayName),
    ]),
    result: {
      winnerPlayerId: input.state.opponent.playerId,
      loserPlayerId: input.state.player.playerId,
      reason: "faint",
    },
  };
}

export function canPokemonBattle(pokemon: BattlePokemon): boolean {
  return pokemon.status !== "fainted" && pokemon.currentHp > 0;
}

/** 모든 모험 전투는 4세대 실행기로 처리한다. 세션이 없는 상태는 첫 행동에서 세션을 만든다. */
function resolveGen4Action(
  input: BattleScreenState,
  action: Gen4Action,
  random: () => number = Math.random,
): BattleScreenState {
  const ready = ensureGen4Adventure(input, random);
  try {
    validateGen4Action(ready.gen4Requests![0], action);
  } catch {
    return {
      ...ready,
      messageQueue: [
        action.kind === "switch" && ready.gen4Requests![0].trapped
          ? SWITCH_FAILURE_MESSAGE
          : ACTION_FAILURE_MESSAGE,
      ],
      usedInventoryItemId: null,
    };
  }
  const resolved = resolveGen4Adventure(ready, action, random);
  let state = resolved.state;
  if (!resolved.ended) return state;
  if (resolved.escapedBy !== undefined)
    return {
      ...state,
      phase: "ended",
      messageQueue: appendBattleEndConfirmMessage(state.messageQueue),
      result: {
        winnerPlayerId: state.player.playerId,
        loserPlayerId: state.opponent.playerId,
        reason: "run",
        escapedSide: resolved.escapedBy === 1 ? "opponent" : "player",
      },
    };
  if (resolved.winner === null) {
    // The HGSS non-link draw path is the player's blackout/loss, not a free rematch.
    return createPlayerFaintState({
      state,
      playerPokemon: state.player.pokemon,
      opponentPokemon: state.opponent.pokemon,
      messageQueue: state.messageQueue,
      selectedMoveId: null,
      turn: state.turn,
    });
  }
  if (resolved.winner === 0 && state.battleKind === "wild") {
    const party = state.player.party.map(slot => ({
      ...slot,
      pokemon:
        slot.pokemon &&
        slot.pokemon.currentHp > 0 &&
        state.participatedPartySlots?.includes(slot.slotIndex)
          ? withRefreshedStats({
              ...slot.pokemon,
              effortValues: awardGen4EffortValues(
                slot.pokemon.effortValues,
                state.opponent.pokemon.speciesId,
              ),
            })
          : slot.pokemon,
    }));
    state = {
      ...state,
      player: syncActivePartyPokemon(
        { ...state.player, party },
        party.find(s => s.slotIndex === state.player.activePartySlotIndex)!.pokemon!,
      ),
    };
  }
  const params = {
    state,
    playerPokemon: state.player.pokemon,
    opponentPokemon: state.opponent.pokemon,
    messageQueue: state.messageQueue,
    selectedMoveId:
      action.kind === "move"
        ? action.moveId === "struggle"
          ? STRUGGLE_MOVE_ID
          : action.moveId
        : null,
    turn: state.turn,
  };
  const end =
    resolved.winner === 0 ? createOpponentFaintState(params) : createPlayerFaintState(params);
  return {
    ...end,
    messageHpSnapshots: [
      ...(state.messageHpSnapshots ?? []),
      ...Array.from(
        { length: Math.max(0, end.messageQueue.length - state.messageQueue.length) },
        () => createBattleMessageHpSnapshot(state.player.pokemon, state.opponent.pokemon),
      ),
    ],
  };
}

function hasGuaranteedGen4Escape(pokemon: BattlePokemon): boolean {
  return pokemon.abilityId === 50 || GEN4_ROM_ITEMS[pokemon.heldItemId ?? 0]?.holdEffect === 63;
}
