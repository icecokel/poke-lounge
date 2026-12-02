import type {
  DeferredMoveLearning,
  GameStateStore,
  LocalPlayerState,
} from "@/features/poke-lounge/contracts/game-state";
import type {
  BattleParticipant,
  BattlePokemon,
  BattleReturnToWorld,
  BattleScreenState,
} from "@poke-lounge/battle/adventure/battle/battle-types";
import { restoreGen4FieldPokemon } from "@poke-lounge/battle/gen4/adventure";
import { isBattleParticipantDefeated } from "../../domain/battle/party-defeat";
import * as partyOperations from "../../domain/player/party-operations";
import { getPokemonIdentityKey } from "../../domain/player/player-helpers";
import { getRuntimePokemonMoveDetails } from "@poke-lounge/battle/adventure/data/game-data-json";
import type { NormalizedCompetitiveParty } from "@poke-lounge/battle/competitive-party";
import {
  persistBattlePartyToWorld,
  persistCapturedPokemonToWorld,
  toPlayerPokemon,
} from "./battle-world-persistence";
import type { PendingMoveLearning } from "./plan-battle-progression";
export type BattleSettlementPort = Pick<
  GameStateStore,
  | "getCurrentLocalPlayer"
  | "getState"
  | "upsertLocalPlayer"
  | "setCurrentPlayer"
  | "setActivePartySlot"
  | "updateActivePokemon"
  | "updatePokemonInPartySlot"
  | "addPokemonToParty"
  | "setLocalPlayerPosition"
  | "completeSoloChallenge"
>;
export function settleBattleToWorld({
  state,
  store,
  completedCompetitiveBattle,
  authoritative,
  persistPosition,
  soloChallenge,
  recoveryPosition,
  nowMs,
}: {
  state: BattleScreenState;
  store: BattleSettlementPort;
  completedCompetitiveBattle: boolean;
  authoritative: boolean;
  persistPosition: boolean;
  soloChallenge: boolean;
  recoveryPosition: BattleReturnToWorld;
  nowMs: number;
}) {
  const returnToWorld = state.returnToWorld;
  if (!returnToWorld) throw new Error("Cannot settle a battle without a return destination");
  state = restoreFieldBattleParty(state);
  const localPlayer = store.getCurrentLocalPlayer();
  const previousCurrentPlayerId = store.getState().currentPlayerId;

  // Competitive display stats hide actual IVs; growth is persisted from the server reward party.
  const tournamentReward = state.tournamentMatchId && (state.result?.experienceGained ?? 0) > 0;
  if (
    !tournamentReward &&
    !completedCompetitiveBattle &&
    state.battleKind === "trainer" &&
    !authoritative
  ) {
    upsertTrainerBattleParticipant(store, state.player);
    upsertTrainerBattleParticipant(store, state.opponent);
    store.setCurrentPlayer(previousCurrentPlayerId);
  } else if (!tournamentReward) {
    persistBattlePartyToWorld({
      completedCompetitiveBattle: Boolean(completedCompetitiveBattle),
      gameStateStore: store,
      localPlayer,
      participant: state.player,
    });
  }

  const capturedPokemon =
    state.result?.reason === "capture" ? state.result.capturedPokemon : undefined;
  const placement = persistCapturedPokemonToWorld({ capturedPokemon, gameStateStore: store });

  const destination = getBattleReturnDestination(
    state,
    localPlayer.playerId,
    returnToWorld,
    recoveryPosition,
  );

  if (persistPosition) {
    store.setLocalPlayerPosition(destination);
  }

  if (soloChallenge && state.result) {
    store.completeSoloChallenge(state.result.winnerPlayerId === localPlayer.playerId, nowMs);
  }

  return {
    state,
    destination,
    boxedPokemon: placement?.destination === "box" ? capturedPokemon : null,
  };
}

function restoreFieldBattleParty(state: BattleScreenState): BattleScreenState {
  if (state.mechanicsVersion !== 3 || !state.gen4Session) return state;
  for (const side of [0, 1] as const) {
    const key = side === 0 ? "player" : "opponent";
    const participant = state[key];
    const party = participant.party.map(slot => ({
      ...slot,
      pokemon: slot.pokemon ? restoreGen4FieldPokemon(state, side, slot.slotIndex) : null,
    }));
    state = {
      ...state,
      [key]: {
        ...participant,
        party,
        pokemon: party.find(slot => slot.slotIndex === participant.activePartySlotIndex)!.pokemon!,
      },
    };
  }
  return state;
}

function getBattleReturnDestination(
  state: BattleScreenState,
  playerId: string,
  returnToWorld: BattleReturnToWorld,
  recoveryPosition: BattleReturnToWorld,
): BattleReturnToWorld {
  const participant = [state.player, state.opponent].find(side => side.playerId === playerId);
  const { mapKey, x, y, facing } =
    state.result?.loserPlayerId === playerId &&
    participant &&
    isBattleParticipantDefeated(participant)
      ? recoveryPosition
      : returnToWorld;
  return { mapKey, x, y, facing };
}

export function toDeferredBattleMoveLearning(
  party: LocalPlayerState["party"],
  pending: PendingMoveLearning,
): DeferredMoveLearning | null {
  const pokemon = party.find(slot => slot.slotIndex === pending.slotIndex)?.pokemon;
  const pokemonKey = pokemon ? getPokemonIdentityKey(pokemon) : null;
  const { id, name, pp, maxPp } = pending.newMove;
  return pokemonKey ? { pokemonKey, move: { id, name, pp, maxPp } } : null;
}

export function settleLeagueWildBattle({
  state,
  store,
  returnToWorld,
  recoveryPosition,
  pendingMoveLearnings,
}: {
  state: BattleScreenState;
  store: Pick<GameStateStore, "getCurrentLocalPlayer" | "upsertLocalPlayer">;
  returnToWorld: BattleReturnToWorld;
  recoveryPosition: BattleReturnToWorld;
  pendingMoveLearnings: readonly PendingMoveLearning[];
}) {
  state = restoreFieldBattleParty(state);
  const localPlayer = store.getCurrentLocalPlayer();
  let player = localPlayer;
  // Stage the same party and capture operations before publishing a single checkpoint.
  persistBattlePartyToWorld({
    completedCompetitiveBattle: false,
    gameStateStore: {
      updateActivePokemon(pokemon) {
        player = partyOperations.updateActivePokemon(player, pokemon).player;
      },
      updatePokemonInPartySlot(slotIndex, pokemon) {
        const change = partyOperations.updatePokemonInPartySlot(player, slotIndex, pokemon);
        player = change.player;
        return change.result;
      },
      setActivePartySlot(slotIndex) {
        const change = partyOperations.setActivePartySlot(player, slotIndex);
        player = change.player;
        return change.result;
      },
    },
    localPlayer,
    participant: state.player,
  });
  const capturedPokemon = state.result?.reason === "capture" ? state.result.capturedPokemon : null;
  const capture = persistCapturedPokemonToWorld({
    capturedPokemon,
    gameStateStore: {
      addPokemonToParty(pokemon) {
        const change = partyOperations.addPokemonToParty(player, pokemon);
        player = change.player;
        return change.result;
      },
    },
  });
  const learnings = pendingMoveLearnings
    .map(pending => toDeferredBattleMoveLearning(player.party, pending))
    .filter(learning => learning !== null);
  player = partyOperations.deferMoveLearnings(player, learnings).player;
  const destination = getBattleReturnDestination(
    state,
    player.playerId,
    returnToWorld,
    recoveryPosition,
  );
  store.upsertLocalPlayer({ ...player, position: destination });
  return { destination, boxedPokemon: capture?.destination === "box" ? capturedPokemon : null };
}

export function resolveLeagueWildMoveLearning(
  store: Pick<GameStateStore, "getCurrentLocalPlayer" | "upsertLocalPlayer">,
  pending: PendingMoveLearning,
  moveIndex: number | null,
): void {
  const player = store.getCurrentLocalPlayer();
  const learning = toDeferredBattleMoveLearning(player.party, pending);
  if (!learning) return;
  const chosen =
    moveIndex === null
      ? player
      : partyOperations.replacePokemonMove(player, pending.slotIndex, moveIndex, learning.move)
          .player;
  const resolved = partyOperations.resolveDeferredMoveLearning(chosen, learning, null);
  if (chosen !== player || resolved.changed) store.upsertLocalPlayer(resolved.player);
}

export function persistTournamentRewardParty(
  store: Pick<
    GameStateStore,
    "getCurrentLocalPlayer" | "updatePokemonInPartySlot" | "setActivePartySlot"
  >,
  party: NormalizedCompetitiveParty,
): void {
  const player = store.getCurrentLocalPlayer();
  for (const member of party.members) {
    const old = player.party.find(slot => slot.slotIndex === member.slotIndex)?.pokemon;
    if (!old || old.speciesId !== member.speciesId)
      throw new Error("Tournament reward party differs from local party");
    store.updatePokemonInPartySlot(member.slotIndex, {
      ...old,
      ...member,
      moves: member.moves.map(move => {
        const detail = getRuntimePokemonMoveDetails(move.moveId);
        if (!detail) throw new Error("Tournament learned move is missing");
        return { id: move.moveId, name: detail.name, pp: move.pp, maxPp: detail.pp };
      }),
    });
  }
  store.setActivePartySlot(party.activeSlotIndex);
}
function upsertTrainerBattleParticipant(
  store: BattleSettlementPort,
  participant: BattleParticipant,
): void {
  const localPlayer = store.getState().playersById[participant.playerId];

  if (!localPlayer) {
    return;
  }

  const participantPartyBySlot = new Map(
    participant.party
      .filter(function filterItem(slot): slot is BattleParticipant["party"][number] & {
        pokemon: BattlePokemon;
      } {
        return Boolean(slot.pokemon);
      })
      .map(function mapItem(slot) {
        return [slot.slotIndex, toPlayerPokemon(slot.pokemon)] as const;
      }),
  );

  store.upsertLocalPlayer({
    ...localPlayer,
    activePartySlotIndex: participant.activePartySlotIndex,
    party: localPlayer.party.map(function mapItem(slot) {
      return {
        ...slot,
        pokemon: participantPartyBySlot.get(slot.slotIndex) ?? slot.pokemon,
      };
    }),
  });
}
