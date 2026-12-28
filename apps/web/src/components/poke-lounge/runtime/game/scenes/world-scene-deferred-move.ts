import type { DeferredMoveLearning } from "@/features/poke-lounge/contracts/game-state";
import { getPokemonIdentityKey } from "@/features/poke-lounge/domain/player/player-helpers";
import { playBattleCancelSound, playBattleConfirmSound } from "../battle/battle-audio";
import { FIELD_EXPLORATION_STATUS } from "../i18n/scene-texts";
import { consumeDirectionPress, consumeDirectionPresses } from "../input/direction-input";
import { consumeVirtualGamepadPress, resetVirtualGamepad } from "../input/virtual-gamepad";
import type { RuntimeKeyboard } from "../runtime-input";
import type { GameStateStore, PlayerPokemon } from "../state/game-state-store";
import type { MobileWorldMoveReplacementState } from "../ui/mobile-world-ui";
import {
  createMoveReplacementConfirmation,
  getMoveSkipChoice,
  isMoveReplacementConfirmationCurrent,
  type MoveReplacementConfirmation,
  type MoveSkipChoice,
} from "../ui/move-learning-model";
import { dispatchPokeLoungeAccessibleStatus } from "../ui/poke-lounge-ui-events";

interface WorldSceneDeferredMoveDependencies {
  store: Pick<GameStateStore, "getCurrentLocalPlayer" | "resolveDeferredMoveLearning">;
  keyboard: RuntimeKeyboard;
  /** True while the room still accepts party changes for the coming tournament. */
  canOffer(): boolean;
  consumeKeyboardConfirm(): boolean;
  isNurseBusy(): boolean;
  leavePartyView(): void;
  publish(): void;
  renderPartyHud(): void;
}

/** Owns the field's move-replace screen for the moves a tournament left no time to choose. */
export class WorldSceneDeferredMove {
  private learning: DeferredMoveLearning | null = null;
  private pokemon: PlayerPokemon | null = null;
  private slotIndex = 0;
  private replaceIndex = 0;
  private confirmation: MoveReplacementConfirmation | null = null;
  private skipChoice: MoveSkipChoice | null = null;

  constructor(private readonly dependencies: WorldSceneDeferredMoveDependencies) {}

  get isOpen(): boolean {
    return this.learning !== null;
  }

  get partySlotIndex(): number {
    return this.slotIndex;
  }

  createMoveReplacement(): MobileWorldMoveReplacementState | null {
    const newMove = this.learning?.move;
    if (!this.pokemon || !newMove) return null;
    return {
      moves: (this.pokemon.moves ?? []).map((move, index) => ({
        id: move.id,
        index,
        name: move.name,
        pp: move.pp,
        maxPp: move.maxPp,
        selected: index === this.replaceIndex,
      })),
      confirmationIndex: this.confirmation?.index ?? null,
      skipChoice: this.skipChoice,
      newMovePp: newMove.pp,
      newMoveMaxPp: newMove.maxPp,
      newMoveId: newMove.id,
      newMoveName: newMove.name,
      pokemonName: this.pokemon.name,
    };
  }

  /** Offers one tournament move the player ran out of time to choose, reusing the move-replace screen. */
  open(): boolean {
    const { store } = this.dependencies;
    const localPlayer = store.getCurrentLocalPlayer();
    const learnings = localPlayer.deferredMoveLearnings ?? [];
    if (learnings.length === 0 || this.dependencies.isNurseBusy() || !this.dependencies.canOffer())
      return false;
    const findPokemonSlot = (pokemonKey: string) =>
      localPlayer.party.find(
        candidate => candidate.pokemon && getPokemonIdentityKey(candidate.pokemon) === pokemonKey,
      );
    const inBox = (pokemonKey: string) =>
      localPlayer.pokemonBox.some(pokemon => getPokemonIdentityKey(pokemon) === pokemonKey);
    // A Pokémon resting in the PC keeps its move until it returns to the party.
    const learning = learnings.find(
      candidate => findPokemonSlot(candidate.pokemonKey) || !inBox(candidate.pokemonKey),
    );
    if (!learning) return false;
    const slot = findPokemonSlot(learning.pokemonKey);
    const moves = slot?.pokemon?.moves ?? [];
    if (!slot?.pokemon || moves.some(move => move.id === learning.move.id)) {
      // The Pokémon is gone or already knows the move.
      store.resolveDeferredMoveLearning(learning, null);
      return false;
    }
    if (moves.length < 4) {
      store.resolveDeferredMoveLearning(learning, moves.length);
      return false;
    }
    this.dependencies.leavePartyView();
    this.learning = learning;
    this.slotIndex = slot.slotIndex;
    this.pokemon = slot.pokemon;
    this.replaceIndex = 0;
    this.confirmation = null;
    this.skipChoice = null;
    this.dependencies.publish();
    return true;
  }

  /** 저장된 항목을 해결하지 않고 닫으면 나중 필드 프레임에 다시 제안한다. */
  close(): void {
    this.learning = null;
    this.pokemon = null;
    this.replaceIndex = 0;
    this.confirmation = null;
    this.skipChoice = null;
    dispatchPokeLoungeAccessibleStatus(document, FIELD_EXPLORATION_STATUS);
    this.dependencies.publish();
  }

  selectMove(index: number): void {
    if (!this.learning || this.confirmation || this.skipChoice) return;
    if (!Number.isInteger(index) || !this.pokemon?.moves?.[index]) return;
    this.replaceIndex = index;
    this.confirmReplacement();
  }

  confirm(): void {
    if (this.confirmation) {
      playBattleConfirmSound();
      this.confirmReplacement();
    }
  }

  cancel(): void {
    if (!this.learning) {
      return;
    }

    playBattleCancelSound();
    this.skip();
  }

  /** Leaves the open confirmation first; without one it asks whether to give the move up. */
  skip(): void {
    if (this.confirmation || this.skipChoice) {
      this.confirmation = null;
      this.skipChoice = null;
      this.dependencies.publish();
      return;
    }

    this.skipChoice = "keep";
    this.dependencies.keyboard.clearPresses();
    resetVirtualGamepad();
    this.dependencies.publish();
  }

  confirmSkip(): void {
    if (!this.skipChoice) return;
    playBattleConfirmSound();
    this.complete(null);
  }

  handleKeyboardInput(): void {
    const { keyboard } = this.dependencies;
    if (this.skipChoice) {
      const previousChoice = this.skipChoice;
      consumeDirectionPresses(keyboard, direction => {
        this.skipChoice = getMoveSkipChoice(direction);
      });
      // The new answer is shown for a frame before it can be confirmed.
      if (this.skipChoice !== previousChoice) {
        this.dependencies.publish();
        return;
      }
    }
    if (consumeDirectionPress(keyboard, "up")) {
      this.moveSelection(-1);
      return;
    }
    if (consumeDirectionPress(keyboard, "down")) {
      this.moveSelection(1);
      return;
    }
    if (consumeVirtualGamepadPress("confirm") || this.dependencies.consumeKeyboardConfirm()) {
      playBattleConfirmSound();
      if (this.skipChoice === "give-up") this.complete(null);
      else if (this.skipChoice === "keep") this.skip();
      else this.confirmReplacement();
      return;
    }
    if (consumeVirtualGamepadPress("back") || keyboard.consume("KeyI", "Escape", "Backspace")) {
      playBattleCancelSound();
      this.skip();
    }
  }

  private moveSelection(delta: number): void {
    if (this.confirmation) return;
    const moveCount = this.pokemon?.moves?.length ?? 0;

    if (moveCount === 0) {
      return;
    }

    this.replaceIndex = (this.replaceIndex + delta + moveCount) % moveCount;
    this.dependencies.publish();
  }

  private confirmReplacement(): void {
    const moves = this.pokemon?.moves ?? [];
    const newMove = this.learning?.move;

    if (!newMove || !moves[this.replaceIndex]) {
      this.close();
      return;
    }

    if (!this.confirmation) {
      this.confirmation = createMoveReplacementConfirmation(moves, newMove, this.replaceIndex);
      this.dependencies.publish();
      return;
    }
    if (!isMoveReplacementConfirmationCurrent(this.confirmation, moves, newMove)) {
      this.confirmation = null;
      this.dependencies.publish();
      return;
    }
    this.complete(this.confirmation.index);
  }

  private complete(replacedMoveIndex: number | null): void {
    // After the round locks the party the choice would miss the server, so keep it for the next field.
    if (this.learning && this.dependencies.canOffer())
      this.dependencies.store.resolveDeferredMoveLearning(this.learning, replacedMoveIndex);
    this.close();
    this.dependencies.renderPartyHud();
  }
}
