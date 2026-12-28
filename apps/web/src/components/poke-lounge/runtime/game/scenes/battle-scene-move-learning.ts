import {
  TOURNAMENT_PROGRESSION_DEADLINE_MS,
  TOURNAMENT_PROGRESSION_SUBMIT_MARGIN_MS,
} from "@poke-lounge/battle/timing";
import {
  planPostBattleProgression,
  type BattleEvolutionTransition,
  type PendingMoveLearning,
  type PostBattleProgression,
} from "@/features/poke-lounge/application/battle/plan-battle-progression";
import { getPokemonIdentityKey } from "@/features/poke-lounge/domain/player/player-helpers";
import type { PokeLoungeRuntimeAssets } from "../assets/poke-lounge-runtime-assets";
import { BATTLE_END_CONFIRM_MESSAGE } from "../battle/battle-logic";
import type { BattleMove, BattleScreenState } from "../battle/battle-types";
import { formatReplacedMoveMessage, formatSkippedMoveMessage } from "../battle/level-up-moves";
import { normalizePokemonEvolutionTable } from "../battle/pokemon-evolution";
import type {
  RomPersonalRecordCollection,
  RomRefinedMoveCollection,
} from "../battle/wild-battle-factory";
import {
  MOVE_CHOICE_TIMEOUT_DEFERRED_MESSAGE,
  MOVE_CHOICE_TIMEOUT_SKIPPED_MESSAGE,
} from "../i18n/runtime-game-localization";
import { resetVirtualGamepad } from "../input/virtual-gamepad";
import type { MultiplayerRoom } from "../network/local-preview-room";
import type { RuntimeKeyboard } from "../runtime-input";
import type { GameStateStore } from "../state/game-state-store";
import {
  createMoveReplacementConfirmation,
  isMoveReplacementConfirmationCurrent,
  type MoveLearningSummary,
  type MoveReplacementConfirmation,
  type MoveSkipChoice,
} from "../ui/move-learning-model";
import { dispatchPokeLoungeNotice } from "../ui/poke-lounge-ui-events";
import type { BattleSceneSettlement } from "./battle-scene-settlement";

interface BattleSceneMoveLearningDependencies {
  gameStateStore: GameStateStore;
  keyboard: RuntimeKeyboard;
  multiplayerRoom?: MultiplayerRoom;
  ownerDocument: Document;
  runtimeAssets: PokeLoungeRuntimeAssets;
  settlement: BattleSceneSettlement;
  clearQueuedEvolutions(): void;
  getProjectedProgressionEndsAtMs(): number | null | undefined;
  getSelectedMoveIndex(): number;
  getState(): BattleScreenState;
  isReturningToWorld(): boolean;
  isSpectating(): boolean;
  queueEvolutions(transitions: readonly BattleEvolutionTransition[]): void;
  render(): void;
  returnToWorld(): void;
  selectMove(moveIndex: number): void;
  setBattleState(nextState: BattleScreenState): void;
}

/** Owns the level-up moves of a finished battle, the choice of a replaced move and its time limit. */
export class BattleSceneMoveLearning {
  private pendingMoveLearnings: PendingMoveLearning[] = [];
  private moveLearningEndsAtMs: number | null = null;
  private moveLearningRemainingSeconds: number | null = null;
  private wildPartySyncPending = false;
  private moveReplacementConfirmation: MoveReplacementConfirmation | null = null;
  private moveSkipChoice: MoveSkipChoice | null = null;
  private learnedMovesByMessage = new Map<string, MoveLearningSummary>();
  private levelUpMoveLearningApplied = false;
  private tournamentPreviousLevels = new Map<number, number>();
  private tournamentProgressionEndsAtMs: number | null = null;

  constructor(private readonly dependencies: BattleSceneMoveLearningDependencies) {}

  get currentPending(): PendingMoveLearning | null {
    return this.pendingMoveLearnings[0] ?? null;
  }

  get confirmation(): MoveReplacementConfirmation | null {
    return this.moveReplacementConfirmation;
  }

  get skipChoice(): MoveSkipChoice | null {
    return this.moveSkipChoice;
  }

  get isConfirming(): boolean {
    return this.moveReplacementConfirmation !== null || this.moveSkipChoice !== null;
  }

  get remainingSeconds(): number | null {
    return this.moveLearningRemainingSeconds;
  }

  get needsWildPartySync(): boolean {
    return this.wildPartySyncPending;
  }

  isTimed(): boolean {
    return this.moveLearningEndsAtMs !== null;
  }

  reset(): void {
    this.pendingMoveLearnings = [];
    this.moveReplacementConfirmation = null;
    this.moveSkipChoice = null;
    this.learnedMovesByMessage.clear();
    this.levelUpMoveLearningApplied = false;
    this.tournamentPreviousLevels.clear();
    this.tournamentProgressionEndsAtMs = null;
  }

  cleanup(): void {
    this.moveLearningEndsAtMs = null;
    this.moveLearningRemainingSeconds = null;
    this.wildPartySyncPending = false;
    this.dependencies.multiplayerRoom?.setMoveLearningPending?.(false);
  }

  /** Only shortens a running timer. */
  limitTimer(endsAtMs: number): void {
    if (this.moveLearningEndsAtMs !== null)
      this.moveLearningEndsAtMs = Math.min(this.moveLearningEndsAtMs, endsAtMs);
  }

  recordPreviousLevels(levels: Map<number, number>): void {
    this.tournamentPreviousLevels = levels;
  }

  /** Must run before the projection is cleared: the move choice still has to meet its deadline. */
  holdProgressionDeadline(): void {
    this.tournamentProgressionEndsAtMs =
      this.dependencies.getProjectedProgressionEndsAtMs() ?? null;
  }

  getLearnedMove(message: string | undefined): MoveLearningSummary | null {
    return this.learnedMovesByMessage.get(message ?? "") ?? null;
  }

  planLevelUpMoveLearning(state: BattleScreenState): PostBattleProgression | null {
    const { gameStateStore, runtimeAssets } = this.dependencies;
    const moveRecords = runtimeAssets.json.get("romRefinedBattleRecords");
    const personalRecords = runtimeAssets.json.get("romPersonalData");
    const evolutionTable = normalizePokemonEvolutionTable(runtimeAssets.json.get("pokemonData"));

    if (
      !isRomRefinedMoveCollection(moveRecords) ||
      !isRomPersonalRecordCollection(personalRecords)
    ) {
      return null;
    }

    return planPostBattleProgression({
      state,
      localPlayer: gameStateStore.getCurrentLocalPlayer(),
      tournamentPreviousLevels: this.tournamentPreviousLevels,
      moveRecords,
      personalRecords,
      evolutionTable,
    });
  }

  applyLevelUpMoveLearning(state: BattleScreenState): BattleScreenState {
    if (
      this.dependencies.isSpectating() ||
      this.levelUpMoveLearningApplied ||
      this.pendingMoveLearnings.length > 0
    ) {
      return state;
    }
    const { multiplayerRoom } = this.dependencies;
    const saved = this.dependencies.settlement.savedWildProgression;
    const result = saved ?? this.planLevelUpMoveLearning(state);
    if (!result) return state;

    this.levelUpMoveLearningApplied = true;
    const tournamentReward = Boolean(state.tournamentMatchId && state.battleKind === "trainer");
    this.pendingMoveLearnings.push(...result.pendingMoveLearnings);
    if (result.pendingMoveLearnings.length > 0) {
      const now = multiplayerRoom?.getServerNowMs?.() ?? Date.now();
      // Result messages can plan this before the projection is cleared on the final confirm.
      const progressionEndsAtMs =
        this.tournamentProgressionEndsAtMs ?? this.dependencies.getProjectedProgressionEndsAtMs();
      // The choice time starts when this screen opens, but cannot outlast the server's wait for the next match.
      this.moveLearningEndsAtMs =
        tournamentReward && progressionEndsAtMs != null
          ? Math.min(
              now + TOURNAMENT_PROGRESSION_DEADLINE_MS,
              progressionEndsAtMs - TOURNAMENT_PROGRESSION_SUBMIT_MARGIN_MS,
            )
          : now + TOURNAMENT_PROGRESSION_DEADLINE_MS;
      this.moveLearningRemainingSeconds = Math.max(
        0,
        Math.ceil((this.moveLearningEndsAtMs - now) / 1000),
      );
      // A wild party still needs publishing on return or preemption after the choice timer stops.
      this.wildPartySyncPending = state.battleKind === "wild";
      multiplayerRoom?.setMoveLearningPending?.(true);
    }
    this.dependencies.queueEvolutions(result.evolutionTransitions);
    for (const learned of result.learnedMoves)
      this.learnedMovesByMessage.set(learned.message, toMoveLearningSummary(learned));
    if (result.pendingMoveLearnings.length > 0) this.dependencies.selectMove(0);
    return saved
      ? {
          ...state,
          phase: saved.state.phase,
          player: saved.state.player,
          messageQueue: saved.state.messageQueue,
        }
      : result.state;
  }

  /** The first call asks for confirmation; the second replaces the move that was asked about. */
  confirmMoveReplacement(): void {
    if (this.updateDeadline()) return;
    const { settlement } = this.dependencies;
    const state = this.dependencies.getState();
    const pending = this.currentPending;

    if (!pending) {
      this.dependencies.setBattleState({ ...state, phase: "ended" });
      return;
    }

    const targetSlot = state.player.party.find(slot => slot.slotIndex === pending.slotIndex);
    const targetPokemon = targetSlot?.pokemon ?? state.player.pokemon;
    if (!this.moveReplacementConfirmation) {
      this.moveReplacementConfirmation = createMoveReplacementConfirmation(
        targetPokemon.moves,
        pending.newMove,
        this.dependencies.getSelectedMoveIndex(),
      );
      this.dependencies.keyboard.clearPresses();
      resetVirtualGamepad();
      this.dependencies.render();
      return;
    }
    if (
      !isMoveReplacementConfirmationCurrent(
        this.moveReplacementConfirmation,
        targetPokemon.moves,
        pending.newMove,
      )
    ) {
      this.cancelConfirmation();
      return;
    }
    const replacedMoveIndex = this.moveReplacementConfirmation.index;
    this.dependencies.selectMove(replacedMoveIndex);
    const replacedMove = targetPokemon.moves[replacedMoveIndex]!;
    this.moveReplacementConfirmation = null;
    this.pendingMoveLearnings.shift();

    const nextPokemon = {
      ...targetPokemon,
      moves: targetPokemon.moves.map((move, index) =>
        index === replacedMoveIndex ? pending.newMove : move,
      ),
    };
    const nextParty = state.player.party.map(slot =>
      slot.slotIndex === pending.slotIndex ? { ...slot, pokemon: nextPokemon } : slot,
    );
    const nextActivePokemon =
      pending.slotIndex === state.player.activePartySlotIndex ? nextPokemon : state.player.pokemon;
    const message = formatReplacedMoveMessage(
      pending.pokemonName,
      replacedMove.name,
      pending.newMove.name,
    );

    this.learnedMovesByMessage.set(message, toMoveLearningSummary(pending));
    settlement.saveWildMoveChoice(pending, replacedMoveIndex);
    this.dependencies.selectMove(0);
    // Saving the choice notifies store listeners, so the state is read again.
    const savedState = this.dependencies.getState();
    this.dependencies.setBattleState({
      ...savedState,
      phase: this.pendingMoveLearnings.length > 0 ? "move-replace-select" : "ended",
      player: {
        ...savedState.player,
        pokemon: nextActivePokemon,
        party: nextParty,
      },
      messageQueue:
        this.pendingMoveLearnings.length > 0 ? [message] : appendBattleEndConfirmMessage([message]),
    });
    settlement.synchronizeWildMoveChoices();
    this.finishMoveChoices();
  }

  cancelConfirmation(): void {
    this.moveReplacementConfirmation = null;
    this.moveSkipChoice = null;
    this.dependencies.render();
  }

  /** Asks before the move is given up. The cursor starts on keeping it. */
  askMoveSkip(): void {
    if (!this.currentPending) {
      this.skipMoveReplacement();
      return;
    }
    this.moveSkipChoice = "keep";
    this.dependencies.keyboard.clearPresses();
    resetVirtualGamepad();
    this.dependencies.render();
  }

  selectSkipChoice(choice: MoveSkipChoice): void {
    if (this.moveSkipChoice === null) return;
    this.moveSkipChoice = choice;
    this.dependencies.render();
  }

  skipMoveReplacement(): void {
    // An answer that arrives after the deadline must not give the move up; the timeout decides.
    if (this.updateDeadline()) return;
    this.moveSkipChoice = null;
    const pending = this.pendingMoveLearnings.shift();
    if (!pending) {
      this.dependencies.setBattleState({ ...this.dependencies.getState(), phase: "ended" });
      return;
    }

    this.dependencies.settlement.saveWildMoveChoice(pending, null);
    this.dependencies.selectMove(0);
    const message = formatSkippedMoveMessage(pending.pokemonName, pending.newMove.name);
    this.dependencies.setBattleState({
      ...this.dependencies.getState(),
      phase: this.pendingMoveLearnings.length > 0 ? "move-replace-select" : "ended",
      messageQueue:
        this.pendingMoveLearnings.length > 0 ? [message] : appendBattleEndConfirmMessage([message]),
    });
    this.finishMoveChoices();
  }

  /** Returns true when the time ran out and the battle was left. */
  updateDeadline(): boolean {
    if (this.moveLearningEndsAtMs === null || this.dependencies.isReturningToWorld()) return false;
    const now = this.dependencies.multiplayerRoom?.getServerNowMs?.() ?? Date.now();
    const seconds = Math.max(0, Math.ceil((this.moveLearningEndsAtMs - now) / 1000));
    if (seconds === 0) {
      const deferred = this.dependencies.settlement.savedWildResult
        ? this.pendingMoveLearnings.length > 0
        : this.deferUnchosenTournamentMoves();
      this.pendingMoveLearnings = [];
      this.dependencies.clearQueuedEvolutions();
      this.moveReplacementConfirmation = null;
      this.moveSkipChoice = null;
      this.moveLearningEndsAtMs = null;
      this.dependencies.setBattleState({
        ...this.dependencies.getState(),
        phase: "ended",
        messageQueue: [],
      });
      dispatchPokeLoungeNotice(this.dependencies.ownerDocument, {
        message: deferred
          ? MOVE_CHOICE_TIMEOUT_DEFERRED_MESSAGE
          : MOVE_CHOICE_TIMEOUT_SKIPPED_MESSAGE,
        tone: "info",
      });
      this.dependencies.returnToWorld();
      return true;
    }
    if (seconds !== this.moveLearningRemainingSeconds) {
      this.moveLearningRemainingSeconds = seconds;
      this.dependencies.render();
    }
    return false;
  }

  private finishMoveChoices(): void {
    const { settlement } = this.dependencies;
    const key = settlement.tournamentReturnKey;
    if (this.pendingMoveLearnings.length > 0 || this.dependencies.isSpectating()) return;
    if (!key && this.dependencies.getState().battleKind !== "wild") return;
    // Every choice is made, so reading the result messages must not run out the selection timer.
    this.moveLearningEndsAtMs = null;
    this.moveLearningRemainingSeconds = null;
    if (!key) return;
    try {
      settlement.saveTournamentProgression(key);
    } catch {
      // The battle-end confirmation retries and reports the failure.
    }
  }

  /** Tournament moves left unchosen at the deadline are offered again once the field reopens. */
  private deferUnchosenTournamentMoves(): boolean {
    const { gameStateStore, settlement } = this.dependencies;
    if (!settlement.tournamentReturnKey || this.dependencies.isSpectating()) return false;
    const party = gameStateStore.getCurrentLocalPlayer().party;
    const learnings = this.pendingMoveLearnings.flatMap(pending => {
      const pokemon = party.find(slot => slot.slotIndex === pending.slotIndex)?.pokemon;
      const pokemonKey = pokemon ? getPokemonIdentityKey(pokemon) : null;
      const { id, name, pp, maxPp } = pending.newMove;
      return pokemonKey ? [{ pokemonKey, move: { id, name, pp, maxPp } }] : [];
    });
    if (learnings.length === 0) return false;
    gameStateStore.deferMoveLearnings(learnings);
    return true;
  }
}

function toMoveLearningSummary(learning: {
  pokemonName: string;
  newMove: BattleMove;
}): MoveLearningSummary {
  return {
    pokemonName: learning.pokemonName,
    newMoveId: learning.newMove.id,
    newMoveName: learning.newMove.name,
    newMovePp: learning.newMove.pp,
    newMoveMaxPp: learning.newMove.maxPp,
    newMoveType: learning.newMove.type,
  };
}

function appendBattleEndConfirmMessage(messages: string[]): string[] {
  return [...messages, BATTLE_END_CONFIRM_MESSAGE];
}

function isRomRefinedMoveCollection(value: unknown): value is RomRefinedMoveCollection {
  return isRecord(value) && "moves" in value;
}

function isRomPersonalRecordCollection(value: unknown): value is RomPersonalRecordCollection {
  return isRecord(value) && (Array.isArray(value.records) || isRecord(value.species));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
