import type {
  CreateGameStateStoreOptions,
  GameState,
  GameStateListener,
  GameStateStore,
  LocalPlayerState,
  LocalPlayersSaveState,
  RemotePlayerState,
} from "@/features/poke-lounge/contracts/game-state";
import * as playerOperations from "@/features/poke-lounge/domain/player/operations";
import { createVisibleTournamentStandings } from "@/features/poke-lounge/presentation/tournament/tournament-view-model";
import type { PlayerChange } from "@/features/poke-lounge/domain/player/player-change";
import { healLocalPlayer } from "@/features/poke-lounge/domain/player/player-helpers";
import type { PlayerPokemon } from "@poke-lounge/battle/adventure/player/pokemon-types";
import {
  accumulateTournamentScores,
  rankCumulativeTournamentScores,
  scoreTournamentStandings,
} from "@poke-lounge/battle/tournament-scoring";
import { findCurrentMatch } from "../network/tournament-projection";
import { type PlayerPokemonSlot } from "../player/player-types";
import {
  ROUND_TOTAL_COUNT,
  createDefaultRoundState,
  startPreparationRound as startPreparationRoundState,
  transitionPreparationIfExpired,
} from "../round/round-state";
import {
  createTournamentSession,
  getCurrentTournamentMatch as getCurrentTournamentSessionMatch,
  getTournamentSessionStandings,
  recordTournamentSessionMatchResult,
  type TournamentSession,
} from "../tournament/tournament-session";
import {
  createDefaultGameState,
  createDefaultGameTournamentState,
  createDefaultLocalPlayer,
} from "./game-state-defaults";
import {
  ensureCurrentPlayerExists,
  normalizePositiveInteger,
  normalizeScore,
  normalizeTimestampMs,
} from "./game-state-normalization";
import {
  applyFinalTournamentCompetitiveStats,
  createRoomCumulativeStandingRows,
  createRoundScoresFromCumulativeRows,
  hasAppliedTournamentRoundResult,
  hasSameCanonicalTournamentProjection,
  normalizeRoomTournamentStandingRows,
  normalizeUniquePlayerIds,
  readExistingTournamentSeed,
  resolvePlayerDisplayName,
  resolveServerTournamentRoundPhase,
  upsertTournamentScoreRow,
} from "./game-state-tournament";
export { createDefaultLocalPlayer } from "./game-state-defaults";
export { resolvePlayerDisplayName } from "./game-state-tournament";
export type {
  AddPokemonToPartyResult,
  ApplyRoundScoreUpdatedFromRoomInput,
  ApplyTournamentCompletedFromRoomInput,
  ApplyTournamentRoomEventResult,
  ApplyTournamentSnapshotFromRoomResult,
  ApplyTournamentStartedFromRoomInput,
  ConsumeInventoryItemResult,
  CreateGameStateStoreOptions,
  GameState,
  GameStateListener,
  GameStateStorage,
  GameStateStore,
  GameStateUnsubscribe,
  GameTournamentState,
  LocalPlayerState,
  LocalPlayersSaveState,
  MoveBoxPokemonToPartyResult,
  MovePartyPokemonToBoxResult,
  MultiplayerSessionState,
  PlayerCompetitiveStats,
  PlayerGuideState,
  PlayerInventory,
  RecordTournamentMatchResultResult,
  RemotePlayerPokemonSummary,
  RemotePlayerState,
  ReplacePokemonMoveResult,
  SetActivePartySlotResult,
  StartTournamentSessionResult,
  SwapPartyPokemonWithBoxResult,
  UpdatePokemonInPartySlotResult,
} from "@/features/poke-lounge/contracts/game-state";
export { healLocalPlayer } from "@/features/poke-lounge/domain/player/player-helpers";
export type {
  PlayerPokemon,
  PlayerPokemonMove,
  PlayerPokemonStatus,
} from "@poke-lounge/battle/adventure/player/pokemon-types";

/** True when only the remote player map changed between two store states. */
export function isRemotePlayersOnlyChange(previous: GameState, next: GameState): boolean {
  if (previous === next || previous.remotePlayers === next.remotePlayers) return false;
  const keys = new Set([...Object.keys(previous), ...Object.keys(next)]) as Set<keyof GameState>;
  for (const key of keys) {
    if (key !== "remotePlayers" && previous[key] !== next[key]) return false;
  }
  return true;
}

export function createGameStateStore(options: CreateGameStateStoreOptions = {}): GameStateStore {
  const { storage } = options;
  const defaultState = options.initialState ?? createDefaultGameState();
  const loadStateFromStorage = (): { state: GameState; restored: boolean } => {
    const persistedLocalPlayers = storage?.loadLocalPlayers() ?? null;

    return {
      state: ensureCurrentPlayerExists({
        ...defaultState,
        ...(persistedLocalPlayers ?? {
          currentPlayerId: defaultState.currentPlayerId,
          playersById: defaultState.playersById,
        }),
        remotePlayers: {},
        round: defaultState.round ?? createDefaultRoundState(),
        tournament: {
          ...createDefaultGameTournamentState(),
          ...(defaultState.tournament ?? {}),
        },
      }),
      restored: persistedLocalPlayers !== null,
    };
  };
  let state = loadStateFromStorage().state;
  const listeners = new Set<GameStateListener>();

  const notify = () => {
    for (const listener of listeners) {
      listener(state);
    }
  };

  const persistLocalPlayers = () => {
    storage?.saveLocalPlayers({
      currentPlayerId: state.currentPlayerId,
      playersById: state.playersById,
    });
  };

  const setLocalPlayers = (localPlayers: LocalPlayersSaveState) => {
    state = ensureCurrentPlayerExists({
      ...state,
      ...localPlayers,
    });
    persistLocalPlayers();
    notify();
  };

  const setCurrentLocalPlayer = (localPlayer: LocalPlayerState) => {
    setLocalPlayers({
      currentPlayerId: localPlayer.playerId,
      playersById: {
        ...state.playersById,
        [localPlayer.playerId]: localPlayer,
      },
    });
  };

  const commitPlayerChange = <Result>(change: PlayerChange<Result>): Result => {
    if (change.changed) setCurrentLocalPlayer(change.player);
    return change.result;
  };

  return {
    getState() {
      return state;
    },
    getCurrentLocalPlayer() {
      return getCurrentLocalPlayer(state);
    },
    canChooseStarter() {
      return getCurrentLocalPlayer(state).party.length === 0;
    },
    subscribe(listener) {
      listeners.add(listener);

      return function callback() {
        listeners.delete(listener);
      };
    },
    reloadLocalPlayersFromStorage() {
      const loaded = loadStateFromStorage();
      state = loaded.state;
      notify();
      return loaded.restored;
    },
    hydrateLocalPlayers(localPlayers) {
      setLocalPlayers(localPlayers);
    },
    setCurrentPlayer(playerId) {
      setLocalPlayers({
        currentPlayerId: playerId,
        playersById: {
          ...state.playersById,
          [playerId]: state.playersById[playerId] ?? createDefaultLocalPlayer(playerId),
        },
      });
    },
    upsertLocalPlayer(localPlayer) {
      setCurrentLocalPlayer(localPlayer);
    },
    markCurrentLocalPlayerShortcutGuideViewed() {
      const localPlayer = getCurrentLocalPlayer(state);

      if (localPlayer.guide.shortcutGuideViewed) {
        return;
      }

      setCurrentLocalPlayer({
        ...localPlayer,
        guide: {
          ...localPlayer.guide,
          shortcutGuideViewed: true,
        },
      });
    },
    consumeInventoryItem(...args: Parameters<GameStateStore["consumeInventoryItem"]>) {
      return commitPlayerChange(
        playerOperations.consumeInventoryItem(getCurrentLocalPlayer(state), ...args),
      );
    },
    healCurrentParty(...args: Parameters<GameStateStore["healCurrentParty"]>) {
      return commitPlayerChange(
        playerOperations.healCurrentParty(getCurrentLocalPlayer(state), ...args),
      );
    },
    setStarterPokemon(...args: Parameters<GameStateStore["setStarterPokemon"]>) {
      return commitPlayerChange(
        playerOperations.setStarterPokemon(getCurrentLocalPlayer(state), ...args),
      );
    },
    updateActivePokemon(...args: Parameters<GameStateStore["updateActivePokemon"]>) {
      return commitPlayerChange(
        playerOperations.updateActivePokemon(getCurrentLocalPlayer(state), ...args),
      );
    },
    addPokemonToParty(...args: Parameters<GameStateStore["addPokemonToParty"]>) {
      return commitPlayerChange(
        playerOperations.addPokemonToParty(getCurrentLocalPlayer(state), ...args),
      );
    },
    movePartyPokemonToBox(...args: Parameters<GameStateStore["movePartyPokemonToBox"]>) {
      return commitPlayerChange(
        playerOperations.movePartyPokemonToBox(getCurrentLocalPlayer(state), ...args),
      );
    },
    moveBoxPokemonToParty(...args: Parameters<GameStateStore["moveBoxPokemonToParty"]>) {
      return commitPlayerChange(
        playerOperations.moveBoxPokemonToParty(getCurrentLocalPlayer(state), ...args),
      );
    },
    swapPartyPokemonWithBox(...args: Parameters<GameStateStore["swapPartyPokemonWithBox"]>) {
      return commitPlayerChange(
        playerOperations.swapPartyPokemonWithBox(getCurrentLocalPlayer(state), ...args),
      );
    },
    setActivePartySlot(...args: Parameters<GameStateStore["setActivePartySlot"]>) {
      return commitPlayerChange(
        playerOperations.setActivePartySlot(getCurrentLocalPlayer(state), ...args),
      );
    },
    updatePokemonInPartySlot(...args: Parameters<GameStateStore["updatePokemonInPartySlot"]>) {
      return commitPlayerChange(
        playerOperations.updatePokemonInPartySlot(getCurrentLocalPlayer(state), ...args),
      );
    },
    deferMoveLearnings(...args: Parameters<GameStateStore["deferMoveLearnings"]>) {
      commitPlayerChange(
        playerOperations.deferMoveLearnings(getCurrentLocalPlayer(state), ...args),
      );
    },
    resolveDeferredMoveLearning(
      ...args: Parameters<GameStateStore["resolveDeferredMoveLearning"]>
    ) {
      commitPlayerChange(
        playerOperations.resolveDeferredMoveLearning(getCurrentLocalPlayer(state), ...args),
      );
    },
    replacePokemonMove(...args: Parameters<GameStateStore["replacePokemonMove"]>) {
      return commitPlayerChange(
        playerOperations.replacePokemonMove(getCurrentLocalPlayer(state), ...args),
      );
    },
    setLocalPlayerPosition(position) {
      setCurrentLocalPlayer({
        ...getCurrentLocalPlayer(state),
        position,
      });
    },
    upsertRemotePlayer(player) {
      const existing = state.remotePlayers[player.sessionId];
      if (existing && isSameRemotePlayerState(existing, player)) {
        return;
      }
      state = {
        ...state,
        remotePlayers: {
          ...state.remotePlayers,
          [player.sessionId]: player,
        },
      };
      notify();
    },
    removeRemotePlayer(sessionId) {
      const remotePlayers = { ...state.remotePlayers };
      delete remotePlayers[sessionId];
      state = {
        ...state,
        remotePlayers,
      };
      notify();
    },
    setSession(session) {
      state = {
        ...state,
        session,
      };
      notify();
    },
    startPreparationRound(nowMs, preparationDurationMs) {
      state = {
        ...state,
        round: startPreparationRoundState(state.round, nowMs, preparationDurationMs),
      };
      notify();
    },
    advanceRoundClock(nowMs) {
      if (state.tournament.serverProjection) {
        return;
      }

      const nextRound = transitionPreparationIfExpired(state.round, nowMs);

      if (nextRound === state.round) {
        return;
      }

      state = {
        ...state,
        round: nextRound,
      };
      notify();
    },
    completeSoloChallenge(won, nowMs) {
      state = {
        ...state,
        round: {
          ...state.round,
          phase: "game-result",
          phaseStartedAtMs: normalizeTimestampMs(nowMs),
          preparationEndsAtMs: null,
        },
        tournament: {
          ...createDefaultGameTournamentState(),
          scoresByPlayerId: {
            [state.currentPlayerId]: won ? 100 : 0,
          },
        },
      };
      notify();
    },
    startTournamentSession(participants) {
      if (
        state.round.phase !== "tournament" ||
        !Number.isInteger(state.round.roundIndex) ||
        state.round.roundIndex < 1 ||
        state.round.roundIndex > state.round.totalRounds
      ) {
        return { ok: false, reason: "round-not-active" };
      }

      let session: TournamentSession;

      try {
        session = createTournamentSession({
          roundIndex: state.round.roundIndex,
          participants,
        });
      } catch {
        return { ok: false, reason: "invalid-participants" };
      }

      state = {
        ...state,
        tournament: {
          ...state.tournament,
          session,
          serverProjection: null,
          lastRoundScores: [],
        },
      };
      notify();

      return { ok: true, session };
    },
    getCurrentTournamentMatch() {
      const session = state.tournament.session;

      if (state.tournament.serverProjection) {
        return findCurrentMatch(
          state.tournament.serverProjection.tournament.bracket,
          state.tournament.serverProjection.tournament.activeMatchId,
        );
      }

      return session && session.status === "in-progress"
        ? getCurrentTournamentSessionMatch(session)
        : null;
    },
    recordTournamentMatchResult(matchId, winnerPlayerId, nowMs) {
      if (state.tournament.serverProjection) {
        return { ok: false, reason: "invalid-result", message: "Server projection is canonical." };
      }

      const session = state.tournament.session;

      if (!session || session.status !== "in-progress") {
        return { ok: false, reason: "no-active-session" };
      }

      let nextSession: TournamentSession;

      try {
        nextSession = recordTournamentSessionMatchResult(session, matchId, winnerPlayerId, nowMs);
      } catch (error) {
        return {
          ok: false,
          reason: "invalid-result",
          message: error instanceof Error ? error.message : undefined,
        };
      }

      if (nextSession.status !== "completed") {
        state = {
          ...state,
          tournament: {
            ...state.tournament,
            session: nextSession,
          },
        };
        notify();

        return {
          ok: true,
          completed: false,
          session: nextSession,
          roundScores: [],
          standings: state.tournament.standings,
        };
      }

      const roundScores = scoreTournamentStandings(getTournamentSessionStandings(nextSession));
      const scoresByPlayerId = accumulateTournamentScores(
        state.tournament.scoresByPlayerId,
        roundScores,
      );
      const standings = rankCumulativeTournamentScores(
        scoresByPlayerId,
        nextSession.tournament.participants,
      );
      const finalRound = state.round.roundIndex >= state.round.totalRounds;
      const playersById = finalRound
        ? applyFinalTournamentCompetitiveStats(state.playersById, standings)
        : state.playersById;

      state = {
        ...state,
        playersById,
        round: {
          ...state.round,
          phase: finalRound ? "game-result" : "round-result",
          phaseStartedAtMs: normalizeTimestampMs(nowMs),
          preparationEndsAtMs: null,
        },
        tournament: {
          ...state.tournament,
          session: nextSession,
          scoresByPlayerId,
          lastRoundScores: roundScores,
          standings,
        },
      };

      if (finalRound) {
        persistLocalPlayers();
      }

      notify();

      return {
        ok: true,
        completed: true,
        session: nextSession,
        roundScores,
        standings,
      };
    },
    applyTournamentSnapshotFromRoom(input, nowMs) {
      const previousProjection = state.tournament.serverProjection;
      const roomChanged =
        previousProjection !== null && previousProjection.roomCode !== input.roomCode;

      if (previousProjection && !roomChanged && input.revision < previousProjection.revision) {
        return { ok: false, reason: "stale-revision" };
      }

      if (
        previousProjection &&
        !roomChanged &&
        input.revision === previousProjection.revision &&
        !hasSameCanonicalTournamentProjection(previousProjection, input)
      ) {
        return { ok: false, reason: "invalid-projection" };
      }

      const bracket = input.tournament.bracket;

      if (
        !Number.isSafeInteger(input.revision) ||
        input.revision < 0 ||
        !Number.isSafeInteger(input.roundIndex) ||
        input.roundIndex < 0 ||
        input.roomRound.index !== input.roundIndex ||
        input.tournament.version !== 2 ||
        (bracket !== null && (bracket.version !== 1 || bracket.gameRoundIndex !== input.roundIndex))
      ) {
        return { ok: false, reason: "invalid-projection" };
      }

      const normalizedNowMs = normalizeTimestampMs(nowMs);
      const session: TournamentSession | null = bracket
        ? {
            roundIndex: input.roundIndex,
            status: bracket.status,
            tournament: bracket,
            completedAtMs: bracket.status === "completed" ? normalizedNowMs : null,
          }
        : null;
      const finalRows = normalizeRoomTournamentStandingRows(
        state,
        input.finalStandings,
        bracket?.participants,
        input.participants,
      );

      if (input.finalStandings.length > 0 && !finalRows) {
        return { ok: false, reason: "invalid-projection" };
      }

      const rows =
        finalRows ??
        (input.finalStandings.length === 0 ? createRoomCumulativeStandingRows(input) : null);
      const completedRoundAdvanced =
        input.roomStatus === "round-started" &&
        input.roundIndex === state.round.roundIndex + 1 &&
        (previousProjection?.roomCode === input.roomCode || state.round.phase === "round-result");

      const projectionAdvanced =
        !previousProjection || roomChanged || input.revision > previousProjection.revision;
      const roundPhase = resolveServerTournamentRoundPhase(input);
      const shouldRestoreCurrentParty =
        roundPhase === "tournament" &&
        (state.round.phase !== "tournament" || state.round.roundIndex !== input.roundIndex) &&
        input.participants.some(function testItem(participant) {
          return participant.playerId === input.ownPlayerId && participant.role === "participant";
        });
      const playersById = shouldRestoreCurrentParty
        ? {
            ...state.playersById,
            [state.currentPlayerId]: healLocalPlayer(getCurrentLocalPlayer(state)),
          }
        : state.playersById;

      state = {
        ...state,
        playersById,
        round: {
          ...state.round,
          phase: roundPhase,
          roundIndex: input.roundIndex,
          totalRounds: ROUND_TOTAL_COUNT,
          preparationDurationMs: input.roomRound.durationMs,
          phaseStartedAtMs:
            input.roomStatus === "waiting" || input.roomStatus === "round-started"
              ? input.roomRound.startedAtMs
              : (input.roomRound.startedAtMs ??
                (projectionAdvanced ? normalizedNowMs : state.round.phaseStartedAtMs)),
          preparationEndsAtMs:
            input.roomStatus === "round-started" ? input.roomRound.endsAtMs : null,
        },
        tournament: {
          ...state.tournament,
          session,
          serverProjection: input,
          lastRoundResult: roomChanged ? null : state.tournament.lastRoundResult,
          scoresByPlayerId: { ...input.tournament.cumulativeScores },
          standings: rows ?? (roomChanged ? [] : state.tournament.standings),
          lastRoundScores:
            bracket?.status === "completed" && rows && session
              ? scoreTournamentStandings(getTournamentSessionStandings(session))
              : completedRoundAdvanced && rows
                ? hasAppliedTournamentRoundResult(state, input.roundIndex - 1)
                  ? state.tournament.lastRoundScores
                  : createRoundScoresFromCumulativeRows(state.tournament.scoresByPlayerId, rows)
                : roomChanged
                  ? []
                  : state.tournament.lastRoundScores,
        },
      };
      if (bracket?.status === "completed" && rows && rows.length > 0) {
        state = {
          ...state,
          tournament: {
            ...state.tournament,
            lastRoundResult: {
              roundIndex: input.roundIndex,
              standings: createVisibleTournamentStandings(state),
              roundScores: state.tournament.lastRoundScores.map(row => ({ ...row })),
              cumulativeScores: { ...input.tournament.cumulativeScores },
            },
          },
        };
      }
      if (shouldRestoreCurrentParty) {
        persistLocalPlayers();
      }
      notify();

      return { ok: true };
    },
    applyTournamentStartedFromRoom(input, nowMs) {
      const roundIndex = normalizePositiveInteger(input.roundIndex);

      if (roundIndex === null || roundIndex > state.round.totalRounds) {
        return { ok: false, reason: "invalid-round" };
      }

      const participantIds = normalizeUniquePlayerIds(input.participantIds, 2, 8);

      if (!participantIds) {
        return { ok: false, reason: "invalid-participants" };
      }

      let session: TournamentSession;

      try {
        session = createTournamentSession({
          roundIndex,
          participants: participantIds.map(function mapItem(playerId) {
            return {
              playerId,
              displayName: resolvePlayerDisplayName(state, playerId),
            };
          }),
        });
      } catch {
        return { ok: false, reason: "invalid-participants" };
      }

      state = {
        ...state,
        round: {
          ...state.round,
          phase: "tournament",
          roundIndex,
          phaseStartedAtMs: normalizeTimestampMs(nowMs),
          preparationEndsAtMs: null,
        },
        tournament: {
          ...state.tournament,
          session,
          serverProjection: null,
          lastRoundScores: [],
        },
      };
      notify();

      return { ok: true };
    },
    applyTournamentCompletedFromRoom(input, nowMs) {
      const roundIndex = normalizePositiveInteger(input.roundIndex);

      if (roundIndex === null || roundIndex > state.round.totalRounds) {
        return { ok: false, reason: "invalid-round" };
      }

      const rows = normalizeRoomTournamentStandingRows(state, input.standings);

      if (
        !rows ||
        !rows.some(function testItem(row) {
          return row.playerId === input.championPlayerId.trim() && row.rank === 1;
        })
      ) {
        return { ok: false, reason: "invalid-standings" };
      }

      const scoresByPlayerId = Object.fromEntries(
        rows.map(function mapItem(row) {
          return [row.playerId, row.score];
        }),
      );
      const roundScores = hasAppliedTournamentRoundResult(state, roundIndex)
        ? state.tournament.lastRoundScores
        : createRoundScoresFromCumulativeRows(state.tournament.scoresByPlayerId, rows);
      const finalRound = roundIndex >= state.round.totalRounds;
      const playersById = finalRound
        ? applyFinalTournamentCompetitiveStats(state.playersById, rows)
        : state.playersById;

      state = {
        ...state,
        playersById,
        round: {
          ...state.round,
          phase: finalRound ? "game-result" : "round-result",
          roundIndex,
          phaseStartedAtMs: normalizeTimestampMs(nowMs),
          preparationEndsAtMs: null,
        },
        tournament: {
          ...state.tournament,
          session: null,
          serverProjection: null,
          scoresByPlayerId,
          lastRoundScores: roundScores,
          standings: rows,
        },
      };

      if (finalRound) {
        persistLocalPlayers();
      }

      notify();

      return { ok: true };
    },
    applyRoundScoreUpdatedFromRoom(input) {
      const roundIndex = normalizePositiveInteger(input.roundIndex);
      const playerId = input.playerId.trim();
      const rank = normalizePositiveInteger(input.rank);

      if (roundIndex === null || roundIndex > state.round.totalRounds) {
        return { ok: false, reason: "invalid-round" };
      }

      if (!playerId || rank === null) {
        return { ok: false, reason: "invalid-standings" };
      }

      const row = {
        playerId,
        displayName: resolvePlayerDisplayName(state, playerId),
        seed: readExistingTournamentSeed(state, playerId),
        rank,
        score: normalizeScore(input.score),
      };
      const nextScoresByPlayerId = {
        ...state.tournament.scoresByPlayerId,
        [playerId]: row.score,
      };
      const nextStandings = upsertTournamentScoreRow(state.tournament.standings, row).sort(
        function compareItems(left, right) {
          return left.rank - right.rank || left.seed - right.seed;
        },
      );

      state = {
        ...state,
        tournament: {
          ...state.tournament,
          scoresByPlayerId: nextScoresByPlayerId,
          standings: nextStandings,
        },
      };
      notify();

      return { ok: true };
    },
    resetCompetitiveSession() {
      state = {
        ...state,
        round: createDefaultRoundState(),
        tournament: createDefaultGameTournamentState(),
      };
      notify();
    },
    reset() {
      storage?.clear();
      state = createDefaultGameState();
      notify();
    },
  };
}

export function calculateOccupiedPartyAverageLevel(
  party: Array<PlayerPokemonSlot<PlayerPokemon>>,
): number | null {
  const levels = party
    .map(function mapItem(slot) {
      return slot.pokemon?.level;
    })
    .filter(function filterItem(level): level is number {
      return typeof level === "number" && Number.isFinite(level) && level >= 1;
    });

  if (levels.length === 0) {
    return null;
  }

  return Math.round(
    levels.reduce(function reduceItems(total, level) {
      return total + level;
    }, 0) / levels.length,
  );
}

function getCurrentLocalPlayer(state: GameState): LocalPlayerState {
  const localPlayer = state.playersById[state.currentPlayerId];

  if (!localPlayer) {
    throw new Error(`Missing local player ${state.currentPlayerId}`);
  }

  return localPlayer;
}

function isSameRemotePlayerState(left: RemotePlayerState, right: RemotePlayerState): boolean {
  return (
    left.sessionId === right.sessionId &&
    left.playerId === right.playerId &&
    left.displayName === right.displayName &&
    left.mapKey === right.mapKey &&
    left.x === right.x &&
    left.y === right.y &&
    left.facing === right.facing &&
    left.activePokemon?.speciesId === right.activePokemon?.speciesId &&
    left.activePokemon?.name === right.activePokemon?.name &&
    left.activePokemon?.level === right.activePokemon?.level
  );
}
