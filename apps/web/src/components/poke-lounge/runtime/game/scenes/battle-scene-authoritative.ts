import type { CanonicalCompetitiveAction } from "@poke-lounge/battle/actions";
import { getBattleMessageDisplayMs } from "@poke-lounge/battle/battle-presentation";
import { COMPETITIVE_STRUGGLE_MOVE_ID } from "@poke-lounge/battle/competitive-ruleset-config";
import { getAutomaticFightAction } from "@poke-lounge/battle/gen4/request";
import { TOURNAMENT_RESULT_MIN_VISIBLE_MS } from "@poke-lounge/battle/timing";
import { getBracketMatchGameRound } from "@poke-lounge/battle/tournament-bracket";
import { formatForfeitMessage } from "@/features/poke-lounge/presentation/battle/result-message";
import type { PokeLoungeCopy } from "../../../poke-lounge-copy";
import {
  canUseAuthoritativeStruggle,
  isLegalAuthoritativeAction,
  isWaitingForOpponentReplacement,
  toAuthoritativeBattleState,
} from "../battle/authoritative-battle-adapter";
import { playBattleCancelSound } from "../battle/battle-audio";
import type { BattleScreenState } from "../battle/battle-types";
import { ACTION_UNAVAILABLE_MESSAGE } from "../i18n/runtime-game-localization";
import type {
  CompetitiveProjection,
  CompetitiveRoomProjectionEvent,
  MultiplayerRoom,
  RoomEvent,
  RoomUnsubscribe,
} from "../network/local-preview-room";
import {
  isRoundReadinessDue,
  type TournamentStateRoomPayload,
} from "../network/tournament-projection";
import { resolvePlayerDisplayName, type GameStateStore } from "../state/game-state-store";
import {
  isCompetitiveAssignmentForPlayer,
  type CompetitiveBattleLaunchKey,
} from "./competitive-battle-launch";

type ConnectionStatus = RoomEvent["CONNECTION_STATUS"]["connectionStatus"];

type AuthoritativeTerminalTransition = {
  key: CompetitiveBattleLaunchKey;
  status: "visible" | "acknowledged" | "transitioned";
};

interface AuthoritativeBattleStart {
  ownPlayerId: string;
  projection: CompetitiveProjection;
  spectating?: boolean;
}

interface BattleSceneAuthoritativeDependencies {
  gameStateStore: GameStateStore;
  multiplayerRoom?: MultiplayerRoom;
  finishEntranceAnimation(): void;
  getSceneGeneration(): number;
  getState(): BattleScreenState;
  getStatusCopy(): PokeLoungeCopy["mobile"];
  isPreemptionQueued(): boolean;
  isReturningToWorld(): boolean;
  leaveForNextRound(
    destination: NonNullable<BattleScreenState["returnToWorld"]>,
    sceneGeneration: number,
  ): void;
  recordPreviousLevels(levels: Map<number, number>): void;
  render(): void;
  /** Replaces the state and renders it without starting effects or message timers. */
  replaceState(nextState: BattleScreenState): void;
  restartForAssignment(event: CompetitiveRoomProjectionEvent): void;
  setBattleState(nextState: BattleScreenState): void;
}

/** No choice can be made while watching, or while the server waits for someone else. */
function isInputLockedBy(
  projection: CompetitiveProjection,
  playerId: string,
  spectating: boolean,
): boolean {
  return (
    projection.status !== "completed" &&
    (spectating ||
      isWaitingForOpponentReplacement(projection, playerId) ||
      projection.submittedPlayerIds.includes(playerId))
  );
}

function createVisibleTerminalTransition(
  projection: CompetitiveProjection,
): AuthoritativeTerminalTransition {
  return {
    key: {
      matchId: projection.matchId,
      assignmentRevision: projection.assignmentRevision,
    },
    status: "visible",
  };
}

/** Owns the server projection, the command waiting for its answer and the room subscriptions. */
export class BattleSceneAuthoritative {
  private currentProjection: CompetitiveProjection | null = null;
  private viewedPlayerId: string | null = null;
  private isSpectating = false;
  private isInputPending = false;
  private pendingCommandId: string | null = null;
  // A validated projection may arrive before CONNECTION_STATUS=online.
  private recoveryState: BattleScreenState | null = null;
  private terminalTransition: AuthoritativeTerminalTransition | null = null;
  private tournamentResultVisibleAtMs: number | null = null;
  /** The result's queue only loses its first message, so its length names the one on screen. */
  private resultMessage: { remaining: number; visibleAtMs: number } | null = null;
  private pendingCompetitiveAssignment: CompetitiveRoomProjectionEvent | null = null;
  private pendingTournamentResultReturn = false;
  private currentConnectionStatus: ConnectionStatus = "offline";
  private unsubscribers: RoomUnsubscribe[] = [];

  constructor(private readonly dependencies: BattleSceneAuthoritativeDependencies) {}

  get projection(): CompetitiveProjection | null {
    return this.currentProjection;
  }

  get ownPlayerId(): string | null {
    return this.viewedPlayerId;
  }

  get spectating(): boolean {
    return this.isSpectating;
  }

  get inputPending(): boolean {
    return this.isInputPending;
  }

  get connectionStatus(): ConnectionStatus {
    return this.currentConnectionStatus;
  }

  /**
   * The game round of the decided match until its result is first seen, or null. It is set in time:
   * applySnapshot() in server-room.ts emits the deciding turn of a snapshot before the tournament
   * state that names the winner.
   */
  get unseenResultRound(): number | null {
    return this.currentProjection &&
      this.terminalTransition?.status === "visible" &&
      this.tournamentResultVisibleAtMs === null
      ? getBracketMatchGameRound(this.currentProjection.bracketMatchId)
      : null;
  }

  /** The player's own next match runs on a turn clock and starts without further result messages. */
  get leavesResultForSpectating(): boolean {
    return this.pendingCompetitiveAssignment?.spectating === true;
  }

  get resultReturnPending(): boolean {
    return this.pendingTournamentResultReturn;
  }

  /** The decided match still on screen, or null once it was acknowledged. */
  get visibleResultKey(): CompetitiveBattleLaunchKey | null {
    return this.currentProjection?.status === "completed" &&
      this.viewedPlayerId &&
      this.terminalTransition?.status === "visible"
      ? this.terminalTransition.key
      : null;
  }

  reset(): void {
    this.tournamentResultVisibleAtMs = null;
    this.resultMessage = null;
    this.pendingCompetitiveAssignment = null;
    this.pendingTournamentResultReturn = false;
    this.currentConnectionStatus = "offline";
  }

  /** Must run before bindRoom(), whose replayed events are checked against this projection. */
  begin(data: AuthoritativeBattleStart | null): void {
    if (data) {
      this.currentProjection = data.projection;
      this.viewedPlayerId = data.ownPlayerId;
      this.isSpectating = data.spectating === true;
      this.isInputPending = isInputLockedBy(data.projection, data.ownPlayerId, this.isSpectating);
      this.terminalTransition =
        data.projection.status === "completed"
          ? createVisibleTerminalTransition(data.projection)
          : null;
    } else {
      this.currentProjection = null;
      this.viewedPlayerId = null;
      this.isSpectating = false;
      this.isInputPending = false;
      this.terminalTransition = null;
    }
  }

  /** The caller holds the result only if the replayed events left this battle running. */
  bindRoom(): RoomUnsubscribe[] {
    const { multiplayerRoom } = this.dependencies;
    if (!multiplayerRoom) {
      return [];
    }

    return [
      multiplayerRoom.on("CONNECTION_STATUS", event => this.handleConnectionStatus(event)),
      multiplayerRoom.on("TOURNAMENT_STATE", payload => this.handleTournamentState(payload)),
      multiplayerRoom.on("COMPETITIVE_STATE", event => this.handleCompetitiveState(event)),
      multiplayerRoom.on("COMPETITIVE_ACTION_FAILED", event => this.handleActionFailed(event)),
      multiplayerRoom.on("COMPETITIVE_ASSIGNMENT", event => this.handleAssignment(event)),
    ];
  }

  /** Also holds a local battle's room subscriptions, which end at the same points. */
  holdSubscriptions(unsubscribers: RoomUnsubscribe[]): void {
    this.unsubscribers.push(...unsubscribers);
  }

  clearSubscriptions(): void {
    this.recoveryState = null;
    this.pendingCommandId = null;
    this.unsubscribers.forEach(unsubscribe => unsubscribe());
    this.unsubscribers = [];
  }

  /**
   * Starts the display time on the first call after the result became visible, and that of each
   * message on the first call it is the one on screen.
   */
  hasShownResultLongEnough(): boolean {
    if (this.terminalTransition?.status !== "visible") return false;
    const nowMs = Date.now();
    const { messageQueue } = this.dependencies.getState();
    this.tournamentResultVisibleAtMs ??= nowMs;
    if (this.resultMessage?.remaining !== messageQueue.length)
      this.resultMessage = { remaining: messageQueue.length, visibleAtMs: nowMs };
    return (
      nowMs - this.tournamentResultVisibleAtMs >= TOURNAMENT_RESULT_MIN_VISIBLE_MS &&
      nowMs - this.resultMessage.visibleAtMs >= getBattleMessageDisplayMs(messageQueue[0] ?? "")
    );
  }

  restartForPendingAssignment(): boolean {
    if (!this.pendingCompetitiveAssignment) return false;
    // The next round has begun: the match to watch is over, and everyone waits for this player. The
    // caller returns to the field instead, and reset() drops the assignment.
    if (this.pendingTournamentResultReturn && this.leavesResultForSpectating) return false;
    this.dependencies.restartForAssignment(this.pendingCompetitiveAssignment);
    return true;
  }

  /** Ends the server battle but keeps the spectator flag, which decides how the scene is left. */
  acknowledgeResult(): void {
    if (this.terminalTransition) this.terminalTransition.status = "acknowledged";
    this.clearSubscriptions();
    this.isInputPending = false;
    this.currentProjection = null;
    this.viewedPlayerId = null;
  }

  markResultTransitioned(key: CompetitiveBattleLaunchKey): void {
    if (
      this.terminalTransition?.key.matchId === key.matchId &&
      this.terminalTransition.key.assignmentRevision === key.assignmentRevision
    ) {
      this.terminalTransition.status = "transitioned";
    }
  }

  createSceneState(
    projection: CompetitiveProjection,
    viewPlayerId: string,
    returnToWorld: BattleScreenState["returnToWorld"],
    previousState?: BattleScreenState,
    spectating = this.isSpectating,
  ): BattleScreenState {
    const statusCopy = this.dependencies.getStatusCopy();
    const opponentId = projection.playerIds.find(playerId => playerId !== viewPlayerId);
    const state = toAuthoritativeBattleState(
      projection,
      viewPlayerId,
      returnToWorld,
      statusCopy.waiting,
      previousState,
      statusCopy.waitingForReplacement,
      // An empty name makes the adapter use its messages without a name.
      opponentId &&
        resolvePlayerDisplayName(this.dependencies.gameStateStore.getState(), opponentId, ""),
    );
    if (!spectating && state.result && (state.result.experienceGained ?? 0) > 0) {
      this.dependencies.recordPreviousLevels(
        new Map(
          projection.currentState.playersById[viewPlayerId]!.team.map(member => [
            member.slotIndex,
            member.previousLevel ?? member.level,
          ]),
        ),
      );
    }
    if (!spectating) {
      return state;
    }

    const { result } = state;
    // The forfeit message and the fallback name are Korean here and are translated when shown.
    const completedMessage =
      result?.reason === "forfeit"
        ? formatForfeitMessage(
            resolvePlayerDisplayName(
              this.dependencies.gameStateStore.getState(),
              result.loserPlayerId,
              "상대",
            ),
          )
        : statusCopy.spectatingCompleted;
    return {
      ...state,
      phase: result ? "ended" : "resolving",
      messageQueue: [result ? completedMessage : statusCopy.spectating],
    };
  }

  /** Returns false when the player has to choose a move. */
  submitAutomaticFight(): boolean {
    const projection = this.currentProjection;
    if (!projection || !this.viewedPlayerId) return false;
    const player = projection.currentState.playersById[this.viewedPlayerId];
    const activePokemon = player?.team.find(
      pokemon => pokemon.slotIndex === player.activeSlotIndex,
    );
    const automatic = player?.actionRequest
      ? getAutomaticFightAction(player.actionRequest)
      : activePokemon && canUseAuthoritativeStruggle(activePokemon.moves, projection.rulesetVersion)
        ? { kind: "move" as const, moveId: COMPETITIVE_STRUGGLE_MOVE_ID }
        : null;
    if (!automatic) return false;
    this.submitAction(automatic);
    return true;
  }

  submitMove(moveIndex: number): void {
    const projection = this.currentProjection;
    if (!projection || !this.viewedPlayerId) return;
    const player = projection.currentState.playersById[this.viewedPlayerId];
    const activePokemon = player?.team.find(
      pokemon => pokemon.slotIndex === player.activeSlotIndex,
    );
    const moveId = activePokemon?.moves[moveIndex]?.moveId;
    if (typeof moveId === "number" && Number.isSafeInteger(moveId)) {
      this.submitAction({ kind: "move", moveId });
    }
  }

  submitAction(action: CanonicalCompetitiveAction): void {
    const { multiplayerRoom } = this.dependencies;
    const projection = this.currentProjection;
    const ownPlayerId = this.viewedPlayerId;
    if (
      !projection ||
      !ownPlayerId ||
      !multiplayerRoom ||
      this.isSpectating ||
      this.isInputPending
    ) {
      return;
    }
    if (!isLegalAuthoritativeAction(projection, ownPlayerId, action)) {
      if (action.kind === "switch") {
        playBattleCancelSound();
        this.dependencies.render();
        return;
      }

      this.dependencies.setBattleState({
        ...this.dependencies.getState(),
        phase: "command",
        messageQueue: [ACTION_UNAVAILABLE_MESSAGE],
      });
      this.dependencies.render();
      return;
    }
    if (typeof crypto === "undefined" || !("randomUUID" in crypto)) {
      throw new Error("crypto.randomUUID is required for competitive battle commands");
    }

    this.pendingCommandId = crypto.randomUUID();
    this.isInputPending = true;
    this.dependencies.replaceState({
      ...this.dependencies.getState(),
      phase: "resolving",
      messageQueue: [this.dependencies.getStatusCopy().actionSending],
    });
    multiplayerRoom.send("COMPETITIVE_ACTION", {
      matchId: projection.matchId,
      assignmentRevision: projection.assignmentRevision,
      turn: projection.currentTurn,
      clientCommandId: this.pendingCommandId,
      action,
    });
  }

  private restoreState(): void {
    const projection = this.currentProjection;
    const ownPlayerId = this.viewedPlayerId;
    if (
      !projection ||
      !ownPlayerId ||
      this.currentConnectionStatus !== "online" ||
      this.dependencies.isPreemptionQueued() ||
      this.dependencies.isReturningToWorld()
    ) {
      return;
    }

    const state = this.dependencies.getState();
    const recoveredState =
      this.recoveryState ??
      this.createSceneState(projection, ownPlayerId, state.returnToWorld, state);
    this.recoveryState = null;
    this.pendingCommandId = null;
    this.isInputPending = isInputLockedBy(projection, ownPlayerId, this.isSpectating);
    this.dependencies.setBattleState(recoveredState);
  }

  private handleConnectionStatus({ connectionStatus }: RoomEvent["CONNECTION_STATUS"]): void {
    const { gameStateStore, multiplayerRoom } = this.dependencies;
    this.currentConnectionStatus = connectionStatus;
    gameStateStore.setSession({
      sessionId: multiplayerRoom?.sessionId ?? null,
      roomId: multiplayerRoom?.roomId ?? null,
      connectionStatus,
    });
    if (connectionStatus !== "online" && this.currentProjection?.status !== "completed") {
      this.recoveryState = null;
      this.isInputPending = true;
      this.dependencies.replaceState({
        ...this.dependencies.getState(),
        phase: "resolving",
        messageQueue: [this.dependencies.getStatusCopy().connectionRecovering],
      });
    } else if (connectionStatus === "online" && (this.recoveryState || this.isInputPending)) {
      this.restoreState();
    }
  }

  private handleTournamentState(payload: TournamentStateRoomPayload): void {
    const { gameStateStore } = this.dependencies;
    // Read before the store notifies its listeners, which can replace this battle.
    const sceneGeneration = this.dependencies.getSceneGeneration();
    const nowMs = Date.now();
    const destination = this.dependencies.getState().returnToWorld;
    const applied = gameStateStore.applyTournamentSnapshotFromRoom(payload, nowMs);
    const round = gameStateStore.getState().round;

    if (this.isInputPending) this.restoreState();
    if (this.dependencies.isPreemptionQueued() || !destination) return;

    if (
      applied.ok &&
      this.terminalTransition?.status === "visible" &&
      ((this.isSpectating &&
        payload.tournament.bracket?.status === "completed" &&
        payload.tournament.bracket.gameRoundIndex === round.roundIndex &&
        (round.phase === "round-result" || round.phase === "game-result")) ||
        (this.currentProjection !== null &&
          round.roundIndex > getBracketMatchGameRound(this.currentProjection.bracketMatchId)))
    ) {
      this.pendingTournamentResultReturn = true;
      return;
    }

    if (
      (this.terminalTransition !== null && this.terminalTransition.status !== "transitioned") ||
      (payload.roomStatus !== "completed" &&
        !isRoundReadinessDue(payload.roomStatus, payload.roomRound, nowMs))
    ) {
      return;
    }

    this.dependencies.leaveForNextRound(destination, sceneGeneration);
  }

  private handleCompetitiveState(event: CompetitiveRoomProjectionEvent): void {
    const { projection } = event;
    const pending = this.pendingCompetitiveAssignment?.projection;
    if (
      pending?.matchId === projection.matchId &&
      pending.assignmentRevision === projection.assignmentRevision &&
      projection.currentTurn >= pending.currentTurn
    ) {
      this.pendingCompetitiveAssignment = event;
      return;
    }
    const current = this.currentProjection;
    if (
      !current ||
      projection.matchId !== current.matchId ||
      projection.assignmentRevision !== current.assignmentRevision ||
      projection.currentTurn < current.currentTurn
    ) {
      return;
    }

    this.currentProjection = projection;
    this.pendingCommandId = null;
    const viewPlayerId = event.viewPlayerId ?? event.ownPlayerId;
    const spectating = event.spectating === true;
    this.viewedPlayerId = viewPlayerId;
    this.isSpectating = spectating;
    this.isInputPending = isInputLockedBy(projection, viewPlayerId, spectating);
    if (projection.status === "completed") {
      const currentTerminal = this.terminalTransition;
      if (
        !currentTerminal ||
        currentTerminal.key.matchId !== projection.matchId ||
        currentTerminal.key.assignmentRevision !== projection.assignmentRevision
      ) {
        this.terminalTransition = createVisibleTerminalTransition(projection);
        this.tournamentResultVisibleAtMs = null;
        this.resultMessage = null;
      }
      this.dependencies.finishEntranceAnimation();
    }
    const state = this.dependencies.getState();
    const nextState = this.createSceneState(
      projection,
      viewPlayerId,
      state.returnToWorld,
      state,
      spectating,
    );
    this.recoveryState = null;
    if (this.currentConnectionStatus !== "online" && projection.status !== "completed") {
      this.recoveryState = nextState;
      this.isInputPending = true;
      this.dependencies.setBattleState({
        ...nextState,
        phase: "resolving",
        messageQueue: [this.dependencies.getStatusCopy().connectionRecovering],
      });
      return;
    }
    this.dependencies.setBattleState(nextState);
  }

  private handleActionFailed({
    matchId,
    turn,
    assignmentRevision,
    clientCommandId,
    status,
    message,
  }: RoomEvent["COMPETITIVE_ACTION_FAILED"]): void {
    const projection = this.currentProjection;
    if (
      !projection ||
      matchId !== projection.matchId ||
      projection.status === "completed" ||
      this.terminalTransition !== null ||
      turn !== projection.currentTurn ||
      assignmentRevision !== projection.assignmentRevision ||
      clientCommandId !== this.pendingCommandId
    ) {
      return;
    }
    this.pendingCommandId = null;
    this.recoveryState = null;
    const state = this.dependencies.getState();
    if (status === 400 && this.viewedPlayerId) {
      this.isInputPending = false;
      this.dependencies.setBattleState({
        ...this.createSceneState(projection, this.viewedPlayerId, state.returnToWorld, state),
        messageQueue: [message],
      });
      return;
    }
    this.isInputPending = true;
    this.dependencies.replaceState({ ...state, phase: "resolving", messageQueue: [message] });
  }

  private handleAssignment(event: CompetitiveRoomProjectionEvent): void {
    const current = this.currentProjection;
    const pending = this.pendingCompetitiveAssignment?.projection;
    if (
      !current ||
      (pending && event.projection.assignmentRevision < pending.assignmentRevision) ||
      (!this.isSpectating &&
        (current.status !== "completed" ||
          event.projection.assignmentRevision <= current.assignmentRevision)) ||
      event.projection.matchId === current.matchId ||
      getBracketMatchGameRound(event.projection.bracketMatchId) <
        getBracketMatchGameRound(current.bracketMatchId) ||
      !this.dependencies.getState().returnToWorld ||
      !isCompetitiveAssignmentForPlayer(event)
    ) {
      return;
    }

    // Keep the decided match visible even when the server has already assigned a spectator view.
    if (this.terminalTransition?.status === "visible") {
      this.pendingCompetitiveAssignment = event;
      return;
    }
    this.dependencies.restartForAssignment(event);
  }
}
