import { cloneSnapshotParty } from "../network/player-snapshot-clone";
import {
  createTournamentBriefingText,
  createVisibleTournamentStandings,
  getMatchParticipantIds,
} from "@/features/poke-lounge/presentation/tournament/tournament-view-model";
import { findBattleReadyPartySlot } from "@poke-lounge/battle/adventure/player/battle-ready-party";
import {
  shuffleTournamentParticipants,
  type TournamentMatch,
} from "@poke-lounge/battle/tournament-bracket";
import { TOURNAMENT_PROGRESSION_DEADLINE_MS } from "@poke-lounge/battle/timing";
import type { BattleResultReason } from "../battle/battle-types";
import { formatWaitingTrainers } from "../i18n/runtime-game-localization";
import {
  ELIMINATED_WAITING_MESSAGE,
  OPPONENT_CHOICE_WAITING_MESSAGE,
  OTHER_PLAYERS_PREPARING_MESSAGE,
  PREPARATION_OVER_MESSAGE,
  STARTER_SELECTION_WAITING_MESSAGE,
  TOURNAMENT_WAITING_MESSAGE,
} from "../i18n/scene-texts";
import type { PlayerSnapshot } from "../network/local-preview-room";
import {
  createRoundScoreUpdatedAuthorityPayloads,
  createTournamentCompletedAuthorityPayload,
  createTournamentMatchResultAuthorityPayload,
} from "../network/tournament-authority";
import {
  isLastPlayerStaying,
  isOwnPlayerEliminated,
  type TournamentStateRoomPayload,
} from "../network/tournament-projection";
import { isWaitingForStarterSelections } from "../starter-selection-flow";
import {
  createDefaultLocalPlayer,
  type GameStateStore,
  type LocalPlayerState,
} from "../state/game-state-store";
import {
  createTournamentResultPanelViewModel,
  type TournamentResultPanelViewModel,
} from "../tournament/tournament-result-view-model";
import type { TournamentSession } from "../tournament/tournament-session";
export {
  createServerTournamentAnnouncementText,
  createTournamentBracketPreview,
  createTournamentBriefingText,
  formatRemainingTime,
} from "@/features/poke-lounge/presentation/tournament/tournament-view-model";
export type { TournamentBracketPreview } from "@/features/poke-lounge/presentation/tournament/tournament-view-model";

export interface WorldTournamentBattleResult {
  matchId: string;
  winnerPlayerId: string;
  loserPlayerId: string;
  reason: BattleResultReason;
}

export interface WorldSceneTournament {
  update(nowMs: number): void;
  applyReturnedResult(result: WorldTournamentBattleResult): void;
  destroy(): void;
}

export interface WorldSceneTournamentController extends WorldSceneTournament {
  clearPresentation(): void;
  showResultPresentationIfNeeded(): void;
}

interface TournamentAnnouncement {
  destroy(): void;
}

export { TOURNAMENT_BRIEFING_DURATION_MS } from "@poke-lounge/battle/tournament-gathering";

export interface WorldSceneTournamentDependencies {
  gameStateStore: GameStateStore;
  isBattleIntroPlaying(): boolean;
  hasWorldPlayer(): boolean;
  isRoomTournamentHost(): boolean;
  getRemotePlayerSnapshots(): ReadonlyArray<PlayerSnapshot>;
  startTrainerBattle(
    match: TournamentMatch,
    player: LocalPlayerState,
    opponent: LocalPlayerState,
  ): void;
  getRoomHostPlayerId(): string | null;
  sendTournamentStarted(session: TournamentSession): void;
  sendTournamentMatchResult(
    payload: ReturnType<typeof createTournamentMatchResultAuthorityPayload> extends infer Payload
      ? Exclude<Payload, null>
      : never,
  ): void;
  sendTournamentCompleted(
    payload: ReturnType<typeof createTournamentCompletedAuthorityPayload> extends infer Payload
      ? Exclude<Payload, null>
      : never,
  ): void;
  sendRoundScoreUpdates(
    payloads: ReturnType<typeof createRoundScoreUpdatedAuthorityPayloads>,
  ): void;
  createAnnouncement(text: string): TournamentAnnouncement;
  createResultPanel(panel: TournamentResultPanelViewModel): TournamentAnnouncement;
}

export function createWorldSceneTournament(
  dependencies: WorldSceneTournamentDependencies,
): WorldSceneTournamentController {
  return new DefaultWorldSceneTournament(dependencies);
}

class DefaultWorldSceneTournament implements WorldSceneTournamentController {
  private announcement: TournamentAnnouncement | null = null;
  private announcementText: string | null = null;
  private tournamentBattleStarting = false;
  private ownBattleIntroPlaying = false;

  constructor(private readonly dependencies: WorldSceneTournamentDependencies) {}

  update(nowMs: number): void {
    const state = this.dependencies.gameStateStore.getState();
    const serverProjection = state.tournament.serverProjection;

    if (
      serverProjection &&
      (state.round.phase === "waiting" || state.round.phase === "preparation")
    ) {
      this.showServerTournamentMessage(serverProjection, nowMs);
      return;
    }

    if (state.round.phase === "tournament") {
      if (this.tryStartTournamentBattle()) {
        return;
      }

      // An opponent who leaves now ends the match, but the battle still opens with its result.
      this.ownBattleIntroPlaying =
        this.dependencies.isBattleIntroPlaying() &&
        (this.ownBattleIntroPlaying || this.isOwnMatchReady(serverProjection));
      if (this.ownBattleIntroPlaying) {
        this.clearPresentation();
        return;
      }

      this.showTournamentPendingMessage(nowMs);
      return;
    }

    this.showResultPresentationIfNeeded();
  }

  applyReturnedResult(result: WorldTournamentBattleResult): void {
    const { gameStateStore } = this.dependencies;
    const tournamentState = gameStateStore.getState().tournament;
    const serverProjection = tournamentState.serverProjection;

    if (serverProjection) {
      const activeMatch = gameStateStore.getCurrentTournamentMatch();

      if (
        activeMatch?.matchId !== result.matchId ||
        !activeMatch ||
        !getMatchParticipantIds(activeMatch).includes(result.winnerPlayerId)
      ) {
        return;
      }

      this.dependencies.sendTournamentMatchResult({
        roundIndex: serverProjection.roundIndex,
        matchId: result.matchId,
        winnerPlayerId: result.winnerPlayerId,
        reason: result.reason,
      });
      this.clearPresentation();
      return;
    }

    const previousSession = tournamentState.session;
    const recorded = gameStateStore.recordTournamentMatchResult(
      result.matchId,
      result.winnerPlayerId,
      Date.now(),
    );
    const hostPlayerId = this.dependencies.getRoomHostPlayerId();

    if (!previousSession || !hostPlayerId || !recorded.ok) {
      return;
    }

    const matchPayload = createTournamentMatchResultAuthorityPayload({
      hostPlayerId,
      session: previousSession,
      matchId: result.matchId,
      winnerPlayerId: result.winnerPlayerId,
      reason: result.reason,
    });

    if (matchPayload) {
      this.dependencies.sendTournamentMatchResult(matchPayload);
    }

    if (!recorded.completed) {
      return;
    }

    const standings = recorded.standings.map(function mapItem(standing) {
      return {
        playerId: standing.playerId,
        rank: standing.rank,
        score: standing.score,
      };
    });
    const completedPayload = createTournamentCompletedAuthorityPayload({
      hostPlayerId,
      session: recorded.session,
      standings,
    });

    if (completedPayload) {
      this.dependencies.sendTournamentCompleted(completedPayload);
    }

    this.dependencies.sendRoundScoreUpdates(
      createRoundScoreUpdatedAuthorityPayloads({
        roundIndex: recorded.session.roundIndex,
        hostPlayerId,
        standings,
      }),
    );
  }

  clearPresentation(): void {
    this.announcement?.destroy();
    this.announcement = null;
    this.announcementText = null;
  }

  showResultPresentationIfNeeded(): void {
    const state = this.dependencies.gameStateStore.getState();

    if (
      this.announcement ||
      (state.round.phase !== "round-result" && state.round.phase !== "game-result")
    ) {
      return;
    }

    const standings = createVisibleTournamentStandings(state);

    if (standings.length === 0) {
      return;
    }

    const projection = state.tournament.serverProjection;
    const panel = createTournamentResultPanelViewModel({
      roundIndex: state.round.roundIndex,
      totalRounds: state.round.totalRounds,
      final: state.round.phase === "game-result",
      standings,
      roundScores: state.tournament.lastRoundScores,
      cumulativeScores: state.tournament.scoresByPlayerId,
      leftPlayerIds: projection?.finalStandings.filter(row => row.left).map(row => row.playerId),
      opponentsLeft: projection !== null && isLastPlayerStaying(projection, projection.ownPlayerId),
    });
    this.announcement = this.dependencies.createResultPanel(panel);
    this.announcementText = null;
  }

  destroy(): void {
    this.clearPresentation();
    this.tournamentBattleStarting = false;
    this.ownBattleIntroPlaying = false;
  }

  /** The server's active match can be another pair's, so the player's own one is looked up. */
  private isOwnMatchReady(projection: TournamentStateRoomPayload | null): boolean {
    // Without a server the only battle that starts here is the player's own.
    if (!projection) return true;
    return (
      !isOwnPlayerEliminated(projection) &&
      Boolean(
        projection.tournament.bracket?.currentRound?.matches.some(
          match =>
            match.status === "ready" && match.participantIds.includes(projection.ownPlayerId),
        ),
      )
    );
  }

  private showTournamentPendingMessage(nowMs: number): void {
    const projection = this.dependencies.gameStateStore.getState().tournament.serverProjection;

    if (projection) {
      this.showServerTournamentMessage(projection, nowMs);
      return;
    }

    this.setAnnouncement(`${PREPARATION_OVER_MESSAGE}\n${TOURNAMENT_WAITING_MESSAGE}`);
  }

  private tryStartTournamentBattle(): boolean {
    if (
      this.dependencies.isBattleIntroPlaying() ||
      this.tournamentBattleStarting ||
      !this.dependencies.hasWorldPlayer()
    ) {
      return false;
    }

    const { gameStateStore } = this.dependencies;
    const state = gameStateStore.getState();
    const session = state.tournament.session;

    // 서버 방의 경기는 서버가 배정하고 시작한다.
    if (state.tournament.serverProjection) {
      return false;
    }

    if (
      !session ||
      session.status !== "in-progress" ||
      session.roundIndex !== state.round.roundIndex
    ) {
      if (!this.dependencies.isRoomTournamentHost()) {
        return false;
      }

      const tournamentPlayers = this.getEligibleTournamentPlayers();

      if (tournamentPlayers.length < 2) {
        return false;
      }

      const started = gameStateStore.startTournamentSession(
        shuffleTournamentParticipants(tournamentPlayers).map(function mapItem(player) {
          return {
            playerId: player.playerId,
            displayName: player.displayName,
          };
        }),
      );

      if (!started.ok) {
        return false;
      }

      this.dependencies.sendTournamentStarted(started.session);
    }

    if (!this.dependencies.isRoomTournamentHost()) {
      return false;
    }

    const match = gameStateStore.getCurrentTournamentMatch();

    if (!match) {
      return false;
    }

    const player = this.getTournamentBattlePlayer(match.participantA.playerId);
    const opponent = this.getTournamentBattlePlayer(match.participantB.playerId);

    if (
      !player ||
      !opponent ||
      !hasBattleReadyTournamentPokemon(player) ||
      !hasBattleReadyTournamentPokemon(opponent)
    ) {
      return false;
    }

    this.tournamentBattleStarting = true;
    this.dependencies.startTrainerBattle(match, player, opponent);

    return true;
  }

  private getEligibleTournamentPlayers(): LocalPlayerState[] {
    const { gameStateStore } = this.dependencies;
    const state = gameStateStore.getState();
    const currentPlayer = state.playersById[state.currentPlayerId];
    const otherPlayers = Object.values(state.playersById)
      .filter(function filterItem(player) {
        return player.playerId !== state.currentPlayerId;
      })
      .sort(function compareItems(left, right) {
        return left.playerId.localeCompare(right.playerId, undefined, { numeric: true });
      });
    const localPlayers = [currentPlayer, ...otherPlayers].filter(
      function filterItem(player): player is LocalPlayerState {
        return Boolean(player);
      },
    );
    const usedPlayerIds = new Set(
      localPlayers.map(function mapItem(player) {
        return player.playerId;
      }),
    );
    const remotePlayers = this.dependencies
      .getRemotePlayerSnapshots()
      .map(function mapItem(snapshot) {
        const preferredPlayerId = snapshot.playerId?.trim() || snapshot.sessionId;
        const playerId = usedPlayerIds.has(preferredPlayerId)
          ? snapshot.sessionId
          : preferredPlayerId;
        const player = toTournamentLocalPlayerFromSnapshot(snapshot, playerId);

        if (player) {
          usedPlayerIds.add(player.playerId);
        }

        return player;
      })
      .filter(function filterItem(player): player is LocalPlayerState {
        return Boolean(player);
      })
      .sort(function compareItems(left, right) {
        return left.playerId.localeCompare(right.playerId, undefined, { numeric: true });
      });

    return [...localPlayers, ...remotePlayers].filter(hasBattleReadyTournamentPokemon).slice(0, 8);
  }

  private getTournamentBattlePlayer(playerId: string): LocalPlayerState | undefined {
    return this.getEligibleTournamentPlayers().find(function findItem(player) {
      return player.playerId === playerId;
    });
  }

  private showServerTournamentMessage(projection: TournamentStateRoomPayload, nowMs: number): void {
    const waiting = projection.participants.filter(
      p =>
        p.connected &&
        p.controller !== "ai" &&
        !p.ready &&
        // Right after a cut-off wild battle the player's own team is still being sent; if nobody
        // else is missing, the bracket briefing below is shown.
        p.playerId !== projection.ownPlayerId,
    );
    if (
      projection.roomStatus === "round-started" &&
      projection.roomRound.endsAtMs != null &&
      nowMs >= projection.roomRound.endsAtMs &&
      waiting.length > 0
    ) {
      const seconds = Math.max(
        0,
        Math.ceil(
          (projection.roomRound.endsAtMs + TOURNAMENT_PROGRESSION_DEADLINE_MS - nowMs) / 1000,
        ),
      );
      this.setAnnouncement(
        `${OTHER_PLAYERS_PREPARING_MESSAGE}\n${formatWaitingTrainers(
          waiting.map(p => p.displayName),
          seconds,
        )}`,
      );
      return;
    }
    if (projection.roundIndex === 1 && isWaitingForStarterSelections(projection)) {
      this.setAnnouncement(STARTER_SELECTION_WAITING_MESSAGE);
      return;
    }
    if (projection.roomStatus === "tournament") {
      const eliminated = isOwnPlayerEliminated(projection);
      // The opening matches are assigned right after the bracket, and every room snapshot repeats
      // the assignment in case its event was missed. Later ones can wait until the opponent has
      // finished choosing moves, so those keep the waiting text.
      if (
        projection.tournament.bracket?.completedRounds.length === 0 &&
        this.isOwnMatchReady(projection)
      ) {
        this.clearPresentation();
        return;
      }
      this.setAnnouncement(
        eliminated ? ELIMINATED_WAITING_MESSAGE : OPPONENT_CHOICE_WAITING_MESSAGE,
      );
      return;
    }

    const briefing = createTournamentBriefingText(projection, nowMs);
    if (briefing) {
      this.setAnnouncement(briefing);
      return;
    }

    this.clearPresentation();
  }

  private setAnnouncement(text: string): void {
    if (this.announcement && this.announcementText === text) {
      return;
    }

    this.announcement?.destroy();
    this.announcement = this.dependencies.createAnnouncement(text);
    this.announcementText = text;
  }
}

export function hasBattleReadyTournamentPokemon(player: LocalPlayerState): boolean {
  return findBattleReadyPartySlot(player.party, player.activePartySlotIndex) !== null;
}

function toTournamentLocalPlayerFromSnapshot(
  snapshot: PlayerSnapshot,
  playerIdOverride?: string,
): LocalPlayerState | null {
  const playerId = playerIdOverride?.trim() || snapshot.playerId?.trim() || snapshot.sessionId;
  const party = cloneSnapshotParty(snapshot.party) ?? [];
  const activePartySlotIndex = normalizeTournamentActivePartySlotIndex(
    snapshot.activePartySlotIndex,
    party,
  );

  if (activePartySlotIndex === null) {
    return null;
  }

  const defaultPlayer = createDefaultLocalPlayer(playerId);

  return {
    ...defaultPlayer,
    playerId,
    displayName: snapshot.displayName?.trim() || playerId,
    party,
    activePartySlotIndex,
    position: {
      mapKey: snapshot.map,
      x: snapshot.x,
      y: snapshot.y,
      facing: snapshot.facing,
    },
  };
}

function normalizeTournamentActivePartySlotIndex(
  activePartySlotIndex: number | undefined,
  party: NonNullable<PlayerSnapshot["party"]>,
): number | null {
  const requestedSlotIndex =
    typeof activePartySlotIndex === "number" && Number.isInteger(activePartySlotIndex)
      ? activePartySlotIndex
      : 0;

  if (
    party.some(function testItem(slot) {
      return slot.slotIndex === requestedSlotIndex && slot.pokemon;
    })
  ) {
    return requestedSlotIndex;
  }

  return (
    party.find(function findItem(slot) {
      return slot.pokemon;
    })?.slotIndex ?? null
  );
}

export function isWorldTournamentBattleResult(
  value: unknown,
): value is WorldTournamentBattleResult {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as WorldTournamentBattleResult).matchId === "string" &&
    typeof (value as WorldTournamentBattleResult).winnerPlayerId === "string" &&
    typeof (value as WorldTournamentBattleResult).loserPlayerId === "string" &&
    typeof (value as WorldTournamentBattleResult).reason === "string"
  );
}
