import {
  transferPcPokemon,
  type PcTransferPort,
} from "@/features/poke-lounge/application/world/pc-transfer";
import { formatPcTransferResult } from "@/features/poke-lounge/presentation/world/pc-transfer-message";
import { playBattleCancelSound, playBattleConfirmSound } from "../battle/battle-audio";
import { getBattlePokemonAssets } from "../battle/battle-pokemon-assets";
import { FIELD_EXPLORATION_STATUS } from "../i18n/scene-texts";
import { consumeDirectionPress } from "../input/direction-input";
import { consumeVirtualGamepadPress } from "../input/virtual-gamepad";
import { PLAYER_PARTY_SLOT_COUNT } from "../player/player-types";
import type { RuntimeKeyboard } from "../runtime-input";
import type { MobileWorldBoxOption } from "../ui/mobile-world-ui";
import { dispatchPokeLoungeAccessibleStatus } from "../ui/poke-lounge-ui-events";

type PcBoxFocus = "party" | "box";

interface WorldScenePcBoxDependencies {
  store: PcTransferPort;
  keyboard: RuntimeKeyboard;
  consumeKeyboardConfirm(): boolean;
  publish(): void;
  renderPartyHud(): void;
}

function clampSelectionIndex(index: number, itemCount: number): number {
  if (itemCount <= 0) {
    return 0;
  }

  return Math.max(0, Math.min(itemCount - 1, index));
}

/** Owns the PC box screen of the field: its cursor, the pending swap and its message. */
export class WorldScenePcBox {
  private opened = false;
  private currentFocus: PcBoxFocus = "party";
  private partySlotIndex = 0;
  // Cleared after each deposit, like boxChosen after a withdrawal: the slot fills up with the next
  // Pokémon, which a second press must not send to the box as well.
  private partyChosen = true;
  private boxIndex = 0;
  // A box Pokémon counts as selected only after the player picked it (tap or cursor move);
  // the remembered index alone must not enable "withdraw" or carry over to the next one.
  private boxChosen = false;
  private currentMessage = "";
  // Full-party withdraw: the box Pokémon waiting for an explicitly chosen party slot.
  private swapBoxIndex: number | null = null;
  private swapChosen = false;

  constructor(private readonly dependencies: WorldScenePcBoxDependencies) {}

  get isOpen(): boolean {
    return this.opened;
  }

  get focus(): PcBoxFocus {
    return this.currentFocus;
  }

  get message(): string {
    return this.currentMessage;
  }

  get swapPending(): boolean {
    return this.swapBoxIndex !== null;
  }

  /** -1 while the player still has to pick a party slot. */
  get selectedPartySlotIndex(): number {
    const chosen = this.swapBoxIndex !== null ? this.swapChosen : this.partyChosen;
    return chosen ? this.partySlotIndex : -1;
  }

  /** Party and box can change while the screen is open, so this runs before every publish. */
  clampSelection(): void {
    if (this.opened) this.clampIndexes();
  }

  createBoxOptions(): MobileWorldBoxOption[] {
    return this.dependencies.store.getCurrentLocalPlayer().pokemonBox.map((pokemon, boxIndex) => ({
      boxIndex,
      sprite: getBattlePokemonAssets(pokemon.speciesId).front,
      currentHp: pokemon.currentHp ?? null,
      level: pokemon.level,
      maxHp: pokemon.maxHp ?? null,
      gender: pokemon.gender,
      name: pokemon.name,
      selected: this.currentFocus === "box" && this.boxChosen && boxIndex === this.boxIndex,
      status: pokemon.status ?? null,
    }));
  }

  open(): void {
    this.opened = true;
    this.currentFocus = "party";
    this.partyChosen = true;
    this.boxChosen = false;
    this.cancelSwap();
    this.clampIndexes();
    this.currentMessage = "";
    this.dependencies.publish();
  }

  close(): void {
    this.opened = false;
    this.currentMessage = "";
    this.cancelSwap();
    dispatchPokeLoungeAccessibleStatus(document, FIELD_EXPLORATION_STATUS);
    this.dependencies.publish();
  }

  selectFocus(focus: PcBoxFocus): void {
    if (!this.opened) {
      return;
    }

    this.currentFocus = focus;
    this.currentMessage = "";
    this.cancelSwap();
    this.dependencies.publish();
  }

  selectPartySlot(slotIndex: number): void {
    if (!this.opened || slotIndex < 0 || slotIndex >= PLAYER_PARTY_SLOT_COUNT) {
      return;
    }

    this.currentFocus = "party";
    this.partySlotIndex = slotIndex;
    this.partyChosen = true;
    this.swapChosen = true;
    this.currentMessage = "";
    this.dependencies.publish();
  }

  selectBoxSlot(boxIndex: number): void {
    const boxCount = this.dependencies.store.getCurrentLocalPlayer().pokemonBox.length;

    if (!this.opened || boxIndex < 0 || boxIndex >= boxCount) {
      return;
    }

    this.currentFocus = "box";
    this.boxIndex = boxIndex;
    this.boxChosen = true;
    this.currentMessage = "";
    this.cancelSwap();
    this.dependencies.publish();
  }

  confirm(): void {
    if (!this.opened) {
      return;
    }

    playBattleConfirmSound();
    this.confirmSelection();
  }

  handleKeyboardInput(): void {
    const { keyboard } = this.dependencies;
    if (consumeDirectionPress(keyboard, "up")) {
      this.moveSelection(-1);
      return;
    }
    if (consumeDirectionPress(keyboard, "down")) {
      this.moveSelection(1);
      return;
    }
    // Both sides share one toggle and one key press per frame, so this is not consumeDirectionPress().
    if (
      consumeVirtualGamepadPress("left") ||
      consumeVirtualGamepadPress("right") ||
      keyboard.consume("ArrowLeft", "ArrowRight", "KeyA", "KeyD")
    ) {
      playBattleConfirmSound();
      this.toggleFocus();
      return;
    }
    if (consumeVirtualGamepadPress("confirm") || this.dependencies.consumeKeyboardConfirm()) {
      playBattleConfirmSound();
      this.confirmSelection();
      return;
    }
    if (consumeVirtualGamepadPress("back") || keyboard.consume("Escape", "Backspace")) {
      playBattleCancelSound();
      this.close();
    }
  }

  private clampIndexes(): void {
    this.partySlotIndex = clampSelectionIndex(this.partySlotIndex, PLAYER_PARTY_SLOT_COUNT);
    this.boxIndex = clampSelectionIndex(
      this.boxIndex,
      Math.max(1, this.dependencies.store.getCurrentLocalPlayer().pokemonBox.length),
    );
  }

  private moveSelection(delta: number): void {
    if (this.currentFocus === "party") {
      // The first cursor press after a deposit selects the slot under the cursor.
      if (this.selectedPartySlotIndex >= 0 || this.swapPending)
        this.partySlotIndex =
          (this.partySlotIndex + delta + PLAYER_PARTY_SLOT_COUNT) % PLAYER_PARTY_SLOT_COUNT;
      this.partyChosen = true;
      this.swapChosen = true;
    } else {
      const boxItemCount = Math.max(
        1,
        this.dependencies.store.getCurrentLocalPlayer().pokemonBox.length,
      );
      // The first cursor press selects the slot under the cursor instead of skipping past it.
      if (this.boxChosen) this.boxIndex = (this.boxIndex + delta + boxItemCount) % boxItemCount;
      this.boxChosen = true;
    }

    this.currentMessage = "";
    this.dependencies.publish();
  }

  private cancelSwap(): void {
    this.swapBoxIndex = null;
    this.swapChosen = false;
  }

  private toggleFocus(): void {
    this.currentFocus = this.currentFocus === "party" ? "box" : "party";
    this.currentMessage = "";
    this.cancelSwap();
    this.dependencies.publish();
  }

  private confirmSelection(): void {
    const swapping = this.currentFocus === "party" && this.swapBoxIndex !== null;
    const result =
      this.currentFocus === "party" && this.selectedPartySlotIndex < 0
        ? ({ kind: "rejected", reason: swapping ? "select-party" : "select-deposit" } as const)
        : this.currentFocus === "box" && !this.boxChosen
          ? ({ kind: "rejected", reason: "select-box" } as const)
          : transferPcPokemon(this.dependencies.store, {
              focus: this.currentFocus,
              partySlot: this.partySlotIndex,
              boxIndex: this.boxIndex,
              swapBoxIndex: swapping ? this.swapBoxIndex : null,
            });
    this.currentMessage = formatPcTransferResult(result);
    if (result.kind === "choose-party") {
      this.currentFocus = "party";
      this.swapBoxIndex = result.boxIndex;
      this.swapChosen = false;
    } else if (result.kind !== "rejected") {
      this.cancelSwap();
    }
    if (result.kind === "deposited") {
      this.partySlotIndex = clampSelectionIndex(result.slotIndex, PLAYER_PARTY_SLOT_COUNT);
      this.partyChosen = false;
      this.boxIndex = result.boxIndex;
    } else if (result.kind === "withdrawn") {
      this.partySlotIndex = result.slotIndex;
      this.boxIndex = result.boxIndex;
      this.boxChosen = false;
    }
    this.dependencies.renderPartyHud();
    this.dependencies.publish();
  }
}
