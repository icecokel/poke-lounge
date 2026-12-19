import { withDirectionParticle } from "@poke-lounge/battle/battle-message-text";
import { transferPcPokemon } from "@/features/poke-lounge/application/world/pc-transfer";
import type { DeferredMoveLearning } from "@/features/poke-lounge/contracts/game-state";
import { getPokemonIdentityKey } from "@/features/poke-lounge/domain/player/player-helpers";
import { FISHING_ACTION_LABEL } from "../world/fishing";
import { formatFieldInteractionKey } from "@/features/poke-lounge/presentation/world/interaction-copy";
import { formatPcTransferResult } from "@/features/poke-lounge/presentation/world/pc-transfer-message";
import { FIELD_AREA_ANNOUNCEMENT_DURATION_MS } from "@poke-lounge/battle/timing";
import {
  playBattleCancelSound,
  playBattleConfirmSound,
  playPartyHealSound,
} from "../battle/battle-audio";
import { getBattlePokemonAssets } from "../battle/battle-pokemon-assets";
import type { BattleSpriteRef } from "../battle/battle-types";
import { setShortcutGuideTouchControlsSuppressed } from "../input/mobile-touch-controls-visibility";
import { consumeVirtualGamepadPress } from "../input/virtual-gamepad";
import { getRuntimeItemIds, type RuntimeItemId } from "../items/runtime-items";
import { PLAYER_PARTY_SLOT_COUNT } from "../player/player-types";
import { scheduleRuntimeTask, type RuntimeAnimation } from "../runtime-animation";
import type { RuntimeKeyboard } from "../runtime-input";
import {
  getInventoryItemById,
  type GameStateStore,
  type PlayerPokemon,
  type PlayerPokemonMove,
  type PlayerPokemonStatus,
  type InventoryItemDetails,
} from "../state/game-state-store";
import {
  hasPokeLoungeMobileFullscreenScene,
  usesPokeLoungeMobileShell,
} from "../ui/mobile-ui-capability";
import {
  createPokeLoungePartySlotSummaries,
  type MobileWorldUiAction,
  type MobileWorldUiScreen,
  type MobileWorldMoveOption,
} from "../ui/mobile-world-ui";
import {
  createMoveReplacementConfirmation,
  isMoveReplacementConfirmationCurrent,
  type MoveReplacementConfirmation,
} from "../ui/move-learning-model";
import { dispatchPokeLoungeAccessibleStatus } from "../ui/poke-lounge-ui-events";
import { createShortcutGuideTitle, type ShortcutGuideInputMode } from "../ui/shortcut-guide";
import {
  FIELD_MAP,
  NURSE_INTERACTION_DISTANCE,
  resolveFieldEncounterAreaId,
} from "../world/field-map";
import type { WorldUiStore } from "../world/world-ui-store";
import type { ObjectLayerLookup } from "./world-scene";
import type { PokemonStatusPanelSnapshot } from "./world-scene-hud";

type KnownInventoryItemId = RuntimeItemId;
type PcBoxFocus = "party" | "box";
type InventoryFocus = "items" | "move-replace" | "party";

const FIELD_AREA_LABELS: Record<string, string> = {
  "town-west-field": "라운지 마을 · 서쪽 야생초원",
  "town-plaza-field": "라운지 마을 · 중앙 광장",
  "town-south-field": "라운지 마을 · 남쪽 산책로",
};

export interface WorldScenePlayerPosition {
  readonly x: number;
  readonly y: number;
}

export interface WorldSceneInteractions {
  handleInput(): boolean;
  destroy(): void;
}

export interface WorldSceneInteractionsController extends WorldSceneInteractions {
  canOpenPokemonStatusPanel(): boolean;
  createStaticNpcs(map: ObjectLayerLookup): void;
  handleUiAction(action: MobileWorldUiAction): void;
  showInitialShortcutGuideIfNeeded(): void;
}

export interface WorldSceneInteractionsDependencies {
  gameStateStore: GameStateStore;
  competitiveRoundsEnabled: boolean;
  getExplorationGuideKey(): string;
  getDocument(): Document;
  keyboard: RuntimeKeyboard;
  getPlayerPosition(): WorldScenePlayerPosition | null;
  canStartSoloChallenge(): boolean;
  /** True while the room still accepts party changes for the coming tournament. */
  canOfferDeferredMoveLearning(): boolean;
  startSoloChallenge(): void;
  canFish(): boolean;
  startFishing(): void;
  getSoloChallengerHint?(): string | undefined;
  getSoloChallengerPosition?(): WorldScenePlayerPosition | null | undefined;
  consumeSoloChallengerContact?(): boolean;
  playNurseHealingEffect(nursePosition: WorldScenePlayerPosition, onComplete: () => void): void;
  isBattleIntroPlaying(): boolean;
  renderPartyHud(): void;
  closePokemonStatusPanel(options?: { rerenderPartyHud?: boolean }): void;
  getPartyPokemonBySlotIndex(slotIndex: number): PlayerPokemon | null;
  getPokemonStatusPanelSnapshot(): PokemonStatusPanelSnapshot | null;
  isPokemonStatusPanelOpen(): boolean;
  worldUiStore: WorldUiStore;
}

export function createWorldSceneInteractions(
  dependencies: WorldSceneInteractionsDependencies,
): WorldSceneInteractionsController {
  return new DefaultWorldSceneInteractions(dependencies);
}

function clampSelectionIndex(index: number, itemCount: number): number {
  if (itemCount <= 0) {
    return 0;
  }

  return Math.max(0, Math.min(itemCount - 1, index));
}

export function getShortcutGuideInputMode(): ShortcutGuideInputMode {
  if (typeof document === "undefined") {
    return "keyboard";
  }

  return usesPokeLoungeMobileShell(document) ? "touch" : "keyboard";
}

class DefaultWorldSceneInteractions implements WorldSceneInteractionsController {
  private soloChallengerPosition: { x: number; y: number } | null = null;
  private nursePosition: { x: number; y: number } | null = null;
  private storagePcPosition: { x: number; y: number } | null = null;
  private nurseMessage = "";
  private nurseHealing = false;
  private nurseHealingEffectCount = 0;
  private nurseHealGeneration = 0;
  private nurseMessageTimer: RuntimeAnimation | null = null;
  private inventoryOpen = false;
  private inventoryFocus: InventoryFocus = "items";
  private inventorySelectedIndex = 0;
  private inventoryPartySlotIndex = 0;
  private inventoryMoveReplaceIndex = 0;
  private inventoryMoveConfirmation: MoveReplacementConfirmation | null = null;
  private inventoryMoveReplacementDecisions: Array<number | null> = [];
  private pendingInventoryMovePokemon: PlayerPokemon | null = null;
  private pendingInventoryMoveReplacements: PlayerPokemonMove[] = [];
  private deferredMoveLearning: DeferredMoveLearning | null = null;
  private inventoryMessage = "";
  private pcBoxOpen = false;
  private pcBoxFocus: PcBoxFocus = "party";
  private pcBoxPartySlotIndex = 0;
  private pcBoxBoxIndex = 0;
  // A box Pokémon counts as selected only after the player picked it (tap or cursor move);
  // the remembered index alone must not enable "withdraw" or carry over to the next one.
  private pcBoxBoxChosen = false;
  private pcBoxMessage = "";
  // Full-party withdraw: the box Pokémon waiting for an explicitly chosen party slot.
  private pcBoxSwapBoxIndex: number | null = null;
  private pcBoxSwapChosen = false;
  private shortcutGuideOpen = false;
  private mobileWorldView: "explore" | "party" = "explore";
  private fieldHintText = "";
  private lastEncounterAreaId: string | null | undefined;
  private areaAnnouncementExpiresAt = 0;
  private explorationGuideShown = false;
  private explorationGuideEndsAtMs = 0;
  private mobileShellDetected = false;

  constructor(private readonly dependencies: WorldSceneInteractionsDependencies) {}

  private get gameStateStore(): GameStateStore {
    return this.dependencies.gameStateStore;
  }

  private get document(): Document {
    return this.dependencies.getDocument();
  }

  private get battleIntroPlaying(): boolean {
    return this.dependencies.isBattleIntroPlaying();
  }

  /**
   * Asked every field frame. The shell wraps the game for its whole life, so a positive
   * lookup is kept until destroy(); a missing shell is looked up again.
   */
  private usesMobileWorldDeck(): boolean {
    if (!this.mobileShellDetected)
      this.mobileShellDetected = usesPokeLoungeMobileShell(this.document);
    return this.mobileShellDetected;
  }

  handleUiAction(action: MobileWorldUiAction): void {
    if (action.type === "open-inventory") {
      return;
    }

    if (action.type === "open-help") {
      if (!this.isMobileWorldSurfaceOpen() && !this.battleIntroPlaying) {
        playBattleConfirmSound();
        this.openShortcutGuide();
      }
      return;
    }

    if (action.type === "open-party") {
      if (!this.isMobileWorldSurfaceOpen() && !this.battleIntroPlaying) {
        this.mobileWorldView = "party";
        this.publishMobileWorldUiState();
      }
      return;
    }

    if (action.type === "close") {
      this.closeMobileWorldSurface();
      return;
    }

    if (action.type === "back") {
      if (this.inventoryOpen) {
        this.cancelInventorySelection();
        return;
      }

      this.closeMobileWorldSurface();
      return;
    }

    if (action.type === "select-inventory-move") {
      if (
        !this.inventoryOpen ||
        this.inventoryFocus !== "move-replace" ||
        this.inventoryMoveConfirmation
      )
        return;
      const pokemon = this.getInventoryMoveReplacementPokemon();
      if (!Number.isInteger(action.index) || !pokemon?.moves?.[action.index]) return;
      this.inventoryMoveReplaceIndex = action.index;
      this.confirmInventoryMoveReplacement();
      return;
    }
    if (action.type === "confirm-inventory-move") {
      if (
        this.inventoryOpen &&
        this.inventoryFocus === "move-replace" &&
        this.inventoryMoveConfirmation
      ) {
        playBattleConfirmSound();
        this.confirmInventoryMoveReplacement();
      }
      return;
    }

    if (action.type === "use-inventory-item") {
      if (!this.inventoryOpen) {
        return;
      }

      playBattleConfirmSound();
      this.confirmInventorySelection();
      return;
    }

    if (action.type === "skip-inventory-move") {
      if (!this.inventoryOpen || this.inventoryFocus !== "move-replace") {
        return;
      }

      playBattleCancelSound();
      this.skipInventoryMoveReplacement();
      return;
    }

    if (action.type === "select-pc-focus") {
      if (!this.pcBoxOpen) {
        return;
      }

      this.pcBoxFocus = action.focus;
      this.pcBoxMessage = "";
      this.cancelPcSwap();
      this.renderPcBoxUi();
      return;
    }

    if (action.type === "select-pc-party") {
      if (!this.pcBoxOpen || action.slotIndex < 0 || action.slotIndex >= PLAYER_PARTY_SLOT_COUNT) {
        return;
      }

      this.pcBoxFocus = "party";
      this.pcBoxPartySlotIndex = action.slotIndex;
      this.pcBoxSwapChosen = true;
      this.pcBoxMessage = "";
      this.renderPcBoxUi();
      return;
    }

    if (action.type === "select-pc-box") {
      const boxCount = this.gameStateStore.getCurrentLocalPlayer().pokemonBox.length;

      if (!this.pcBoxOpen || action.boxIndex < 0 || action.boxIndex >= boxCount) {
        return;
      }

      this.pcBoxFocus = "box";
      this.pcBoxBoxIndex = action.boxIndex;
      this.pcBoxBoxChosen = true;
      this.pcBoxMessage = "";
      this.cancelPcSwap();
      this.renderPcBoxUi();
      return;
    }

    if (action.type === "confirm-pc-selection") {
      if (!this.pcBoxOpen) {
        return;
      }

      playBattleConfirmSound();
      this.confirmPcBoxSelection();
      return;
    }

    if (action.type === "set-party-lead") {
      if (this.mobileWorldView !== "party") {
        return;
      }

      const pokemon = this.getPartyPokemonBySlotIndex(action.slotIndex);
      const localPlayer = this.gameStateStore.getCurrentLocalPlayer();

      if (
        !pokemon ||
        pokemon.status === "fainted" ||
        action.slotIndex === localPlayer.activePartySlotIndex
      ) {
        return;
      }

      if (this.gameStateStore.setActivePartySlot(action.slotIndex).ok) {
        playBattleConfirmSound();
        this.renderPartyHud();
        this.publishMobileWorldUiState();
      }
    }
  }

  private isMobileWorldSurfaceOpen(): boolean {
    return (
      this.shortcutGuideOpen ||
      this.inventoryOpen ||
      this.pcBoxOpen ||
      this.battleIntroPlaying ||
      this.mobileWorldView === "party"
    );
  }

  private hasMobileFullscreenSceneOpen(): boolean {
    return hasPokeLoungeMobileFullscreenScene(this.document);
  }

  private closeMobileWorldSurface(): void {
    if (this.shortcutGuideOpen) {
      this.closeShortcutGuide();
      return;
    }

    if (this.inventoryOpen) {
      this.closeInventory();
      return;
    }

    if (this.pcBoxOpen) {
      this.closePcBox();
      return;
    }

    if (this.mobileWorldView === "party") {
      this.mobileWorldView = "explore";
      this.publishMobileWorldUiState();
    }
  }

  private publishMobileWorldUiState(): void {
    if (!this.dependencies.worldUiStore) {
      return;
    }

    const localPlayer = this.gameStateStore.getCurrentLocalPlayer();
    const inventoryItemIds = this.getInventoryItemIds();

    if (this.inventoryOpen) {
      this.inventorySelectedIndex = clampSelectionIndex(
        this.inventorySelectedIndex,
        inventoryItemIds.length,
      );
    }

    if (this.pcBoxOpen) {
      this.pcBoxPartySlotIndex = clampSelectionIndex(
        this.pcBoxPartySlotIndex,
        PLAYER_PARTY_SLOT_COUNT,
      );
      this.pcBoxBoxIndex = clampSelectionIndex(
        this.pcBoxBoxIndex,
        Math.max(1, localPlayer.pokemonBox.length),
      );
    }

    const activeItemIds = this.inventoryOpen ? inventoryItemIds : [];
    const selectedIndex = this.inventorySelectedIndex;
    const items = activeItemIds.flatMap(
      function mapItem(
        this: DefaultWorldSceneInteractions,
        itemId:
          | "potion"
          | "pokeball"
          | "antidote"
          | "superPotion"
          | "hyperPotion"
          | "revive"
          | "ultraBall"
          | "rareCandy"
          | "sunStone"
          | "moonStone"
          | "fireStone"
          | "thunderStone"
          | "waterStone"
          | "leafStone"
          | "shinyStone"
          | "duskStone"
          | "dawnStone",
        index: number,
      ): {
        count: number;
        description: string;
        disabled: boolean;
        id: string;
        index: number;
        name: string;
        selected: boolean;
      }[] {
        const item = this.getKnownInventoryItem(itemId);

        if (!item) {
          return [];
        }

        const count = localPlayer.inventory[item.id] ?? 0;

        return [
          {
            count,
            description: item.description,
            disabled: false,
            id: item.id,
            index,
            name: item.displayName,
            selected: index === selectedIndex,
          },
        ];
      }.bind(this),
    );
    const selectedItem =
      items.find(function findItem(item) {
        return item.selected;
      }) ?? items[0];
    const party = createPokeLoungePartySlotSummaries(localPlayer);
    const moveReplacementPokemon = this.getInventoryMoveReplacementPokemon();
    const pendingMoveReplacement = this.pendingInventoryMoveReplacements[0] ?? null;
    const moveReplacement =
      this.inventoryFocus === "move-replace" && moveReplacementPokemon && pendingMoveReplacement
        ? {
            moves: (moveReplacementPokemon.moves ?? []).map(
              function mapItem(
                this: DefaultWorldSceneInteractions,
                move: PlayerPokemonMove,
                index: number,
              ): MobileWorldMoveOption {
                return {
                  id: move.id,
                  index,
                  name: move.name,
                  pp: move.pp,
                  maxPp: move.maxPp,
                  selected: index === this.inventoryMoveReplaceIndex,
                };
              }.bind(this),
            ),
            confirmationIndex: this.inventoryMoveConfirmation?.index ?? null,
            newMovePp: pendingMoveReplacement.pp,
            newMoveMaxPp: pendingMoveReplacement.maxPp,
            newMoveId: pendingMoveReplacement.id,
            newMoveName: pendingMoveReplacement.name,
            pokemonName: moveReplacementPokemon.name,
          }
        : null;
    const box = localPlayer.pokemonBox.map(
      function mapItem(
        this: DefaultWorldSceneInteractions,
        pokemon: PlayerPokemon,
        boxIndex: number,
      ): {
        sprite: BattleSpriteRef;
        boxIndex: number;
        currentHp: number | null;
        level: number;
        maxHp: number | null;
        name: string;
        selected: boolean;
        status: PlayerPokemonStatus | null;
      } {
        return {
          boxIndex,
          sprite: getBattlePokemonAssets(pokemon.speciesId).front,
          currentHp: pokemon.currentHp ?? null,
          level: pokemon.level,
          maxHp: pokemon.maxHp ?? null,
          name: pokemon.name,
          selected:
            this.pcBoxFocus === "box" && this.pcBoxBoxChosen && boxIndex === this.pcBoxBoxIndex,
          status: pokemon.status ?? null,
        };
      }.bind(this),
    );
    let screen: MobileWorldUiScreen = "explore";
    let title = "필드 조작";
    let message = "";

    if (this.shortcutGuideOpen) {
      screen = "help";
      title = createShortcutGuideTitle("world", getShortcutGuideInputMode());
    } else if (this.inventoryOpen) {
      screen =
        this.inventoryFocus === "move-replace"
          ? "inventory-move-replace"
          : this.inventoryFocus === "party"
            ? "inventory-party"
            : "inventory-items";
      title =
        this.inventoryFocus === "move-replace"
          ? "기술 교체"
          : this.inventoryFocus === "party"
            ? "사용할 포켓몬"
            : "가방";
      message = this.inventoryMessage;
    } else if (this.pcBoxOpen) {
      screen = "pc";
      title = "PC 박스";
      message = this.pcBoxMessage;
    } else if (this.mobileWorldView === "party") {
      screen = "party";
      title = "파티";
    }

    const state = {
      box,
      items,
      inputMode: getShortcutGuideInputMode(),
      message,
      moveReplacement,
      party,
      pcFocus: this.pcBoxFocus,
      pcSwapPending: this.pcBoxSwapBoxIndex !== null,
      screen,
      selectedItemDescription: selectedItem?.description ?? "",
      selectedItemName: selectedItem?.name ?? "",
      selectedPartySlotIndex:
        this.inventoryFocus === "party" || this.inventoryFocus === "move-replace"
          ? this.inventoryPartySlotIndex
          : this.pcBoxSwapBoxIndex !== null && !this.pcBoxSwapChosen
            ? -1
            : this.pcBoxPartySlotIndex,
      title,
    };

    this.dependencies.worldUiStore.publishMobile(state);
  }

  handleInput(): boolean {
    if (
      this.usesMobileWorldDeck() &&
      (this.isMobileWorldSurfaceOpen() || this.hasMobileFullscreenSceneOpen())
    ) {
      return true;
    }

    if (this.shortcutGuideOpen) {
      this.handleShortcutGuideKeyboardInput();
      return true;
    }

    if (this.inventoryOpen) {
      this.handleInventoryKeyboardInput();
      return true;
    }

    if (this.pcBoxOpen) {
      this.handlePcBoxKeyboardInput();
      return true;
    }

    if (this.dependencies.isPokemonStatusPanelOpen()) {
      this.handlePokemonStatusPanelKeyboardInput();
      return true;
    }

    if (this.openDeferredMoveLearning()) return true;

    if (this.handleFieldInteractionInput()) return true;

    return this.inventoryOpen || this.pcBoxOpen || this.mobileWorldView === "party";
  }

  canOpenPokemonStatusPanel(): boolean {
    return (
      !this.usesMobileWorldDeck() &&
      !this.shortcutGuideOpen &&
      !this.inventoryOpen &&
      !this.pcBoxOpen &&
      !this.battleIntroPlaying
    );
  }

  destroy(): void {
    // Tournament gathering reuses this controller. Never restore a stale party task.
    this.mobileWorldView = "explore";
    this.closeInventory();
    this.closePcBox();
    this.closeShortcutGuide({ markViewed: false });
    this.closePokemonStatusPanel({ rerenderPartyHud: false });
    // A heal still running belongs to the field that is closing.
    this.nurseHealGeneration += 1;
    this.nurseMessageTimer?.stop();
    this.nurseMessageTimer = null;
    if (this.nurseMessage || this.nurseHealing) {
      this.nurseMessage = "";
      this.nurseHealing = false;
      this.publishNursePresentation();
    }
    this.fieldHintText = "";
    this.areaAnnouncementExpiresAt = 0;
    this.lastEncounterAreaId = undefined;
    this.mobileShellDetected = false;
  }

  private renderPartyHud(): void {
    this.dependencies.renderPartyHud();
    this.publishMobileWorldUiState();
  }

  private closePokemonStatusPanel(options: { rerenderPartyHud?: boolean } = {}): void {
    this.dependencies.closePokemonStatusPanel(options);
  }

  private handlePokemonStatusPanelKeyboardInput(): void {
    const closeRequested =
      consumeVirtualGamepadPress("back") ||
      this.dependencies.keyboard.consume("Escape", "Backspace");
    if (closeRequested) {
      playBattleCancelSound();
      this.closePokemonStatusPanel();
      return;
    }
    if (!(consumeVirtualGamepadPress("confirm") || this.isConfirmJustDown())) return;
    const snapshot = this.dependencies.getPokemonStatusPanelSnapshot();
    if (!snapshot) return;
    const localPlayer = this.gameStateStore.getCurrentLocalPlayer();
    if (
      snapshot.slotIndex !== localPlayer.activePartySlotIndex &&
      snapshot.status !== "fainted" &&
      this.gameStateStore.setActivePartySlot(snapshot.slotIndex).ok
    ) {
      playBattleConfirmSound();
      this.renderPartyHud();
    }
  }

  private getPartyPokemonBySlotIndex(slotIndex: number): PlayerPokemon | null {
    return this.dependencies.getPartyPokemonBySlotIndex(slotIndex);
  }

  createStaticNpcs(map: ObjectLayerLookup): void {
    for (const object of map.getObjectLayer("Npcs")?.objects ?? []) {
      const npcKey = object.name as keyof typeof FIELD_MAP.npcs | undefined;
      if (
        !npcKey ||
        !FIELD_MAP.npcs[npcKey] ||
        typeof object.x !== "number" ||
        typeof object.y !== "number"
      )
        continue;
      const position = { x: object.x, y: object.y };
      if (npcKey === "soloChallenger") this.soloChallengerPosition = position;
      else if (npcKey === "nurse") this.nursePosition = position;
      else if (npcKey === "storagePc") this.storagePcPosition = position;
    }
  }

  private handleFieldInteractionInput(): boolean {
    this.updateFieldGuidance();
    if (
      this.dependencies.canStartSoloChallenge() &&
      this.dependencies.consumeSoloChallengerContact?.()
    ) {
      this.dependencies.startSoloChallenge();
      return true;
    }
    if (consumeVirtualGamepadPress("bag") || this.dependencies.keyboard.consume("KeyI")) {
      return false;
    }
    if (consumeVirtualGamepadPress("help") || this.dependencies.keyboard.consume("KeyH")) {
      playBattleConfirmSound();
      this.openShortcutGuide();
      return false;
    }
    if (consumeVirtualGamepadPress("confirm") || this.isConfirmJustDown()) {
      playBattleConfirmSound();
      this.handleConfirmInteraction();
    }
    return false;
  }

  private handleShortcutGuideKeyboardInput(): void {
    if (
      consumeVirtualGamepadPress("help") ||
      consumeVirtualGamepadPress("back") ||
      consumeVirtualGamepadPress("confirm") ||
      this.dependencies.keyboard.consume("KeyH", "Escape", "Backspace", "Enter", "Space", "KeyZ")
    ) {
      playBattleCancelSound();
      this.closeShortcutGuide();
    }
  }

  private handleInventoryKeyboardInput(): void {
    if (consumeVirtualGamepadPress("up") || this.dependencies.keyboard.consume("ArrowUp", "KeyW")) {
      this.moveInventorySelection(-1);
      return;
    }
    if (
      consumeVirtualGamepadPress("down") ||
      this.dependencies.keyboard.consume("ArrowDown", "KeyS")
    ) {
      this.moveInventorySelection(1);
      return;
    }
    if (consumeVirtualGamepadPress("confirm") || this.isConfirmJustDown()) {
      playBattleConfirmSound();
      this.confirmInventorySelection();
      return;
    }
    if (consumeVirtualGamepadPress("bag") || this.dependencies.keyboard.consume("KeyI")) {
      playBattleCancelSound();
      if (this.inventoryFocus === "move-replace") this.skipInventoryMoveReplacement();
      else this.closeInventory();
      return;
    }
    if (
      consumeVirtualGamepadPress("back") ||
      this.dependencies.keyboard.consume("Escape", "Backspace")
    ) {
      playBattleCancelSound();
      this.cancelInventorySelection();
    }
  }

  private handlePcBoxKeyboardInput(): void {
    if (consumeVirtualGamepadPress("up") || this.dependencies.keyboard.consume("ArrowUp", "KeyW")) {
      this.movePcBoxSelection(-1);
      return;
    }
    if (
      consumeVirtualGamepadPress("down") ||
      this.dependencies.keyboard.consume("ArrowDown", "KeyS")
    ) {
      this.movePcBoxSelection(1);
      return;
    }
    if (
      consumeVirtualGamepadPress("left") ||
      consumeVirtualGamepadPress("right") ||
      this.dependencies.keyboard.consume("ArrowLeft", "ArrowRight", "KeyA", "KeyD")
    ) {
      playBattleConfirmSound();
      this.togglePcBoxFocus();
      return;
    }
    if (consumeVirtualGamepadPress("confirm") || this.isConfirmJustDown()) {
      playBattleConfirmSound();
      this.confirmPcBoxSelection();
      return;
    }
    if (
      consumeVirtualGamepadPress("back") ||
      this.dependencies.keyboard.consume("Escape", "Backspace")
    ) {
      playBattleCancelSound();
      this.closePcBox();
    }
  }

  private isConfirmJustDown(): boolean {
    return this.dependencies.keyboard.consume("Enter", "Space", "KeyZ");
  }

  private handleConfirmInteraction(): void {
    const playerPosition = this.dependencies.getPlayerPosition();

    if (!playerPosition) {
      return;
    }

    const target = this.resolveNearbyInteraction(playerPosition);
    if (target === "storagePc") {
      this.openPcBox();
      return;
    }

    if (target === "nurse") {
      this.healAtNurse();
      return;
    }

    if (target === "soloChallenger") {
      this.dependencies.startSoloChallenge();
      return;
    }

    if (this.dependencies.canFish()) {
      this.dependencies.startFishing();
    }
  }

  private updateFieldGuidance(nowMs = Date.now()): void {
    const playerPosition = this.dependencies.getPlayerPosition();

    if (!playerPosition) {
      this.renderFieldHint("");
      return;
    }

    if (this.areaAnnouncementExpiresAt > 0 && nowMs >= this.areaAnnouncementExpiresAt) {
      this.areaAnnouncementExpiresAt = 0;
      this.dependencies.worldUiStore.publishPresentation({ areaAnnouncement: null });
    }

    const areaId = resolveFieldEncounterAreaId(playerPosition);

    if (areaId !== this.lastEncounterAreaId) {
      this.lastEncounterAreaId = areaId;

      if (areaId && FIELD_AREA_LABELS[areaId] && nowMs >= this.explorationGuideEndsAtMs) {
        this.renderAreaAnnouncement(FIELD_AREA_LABELS[areaId], nowMs);
      }
    }

    const round = this.gameStateStore.getState().round;
    if (
      this.dependencies.competitiveRoundsEnabled &&
      !this.explorationGuideShown &&
      round.roundIndex === 1 &&
      round.phase === "preparation" &&
      round.phaseStartedAtMs !== null &&
      nowMs >= round.phaseStartedAtMs
    ) {
      this.explorationGuideShown = true;
      try {
        const storage = this.document.defaultView?.sessionStorage;
        const key = "poke-lounge.exploration-guide.v1";
        const run = this.dependencies.getExplorationGuideKey();
        if (storage?.getItem(key) === run) return;
        storage?.setItem(key, run);
      } catch {
        // Blocked storage still gets the controller's once-per-game guard.
      }
      this.explorationGuideEndsAtMs = nowMs + 5_000;
      this.renderAreaAnnouncement("풀숲에 들어가 포켓몬을 만나 키우세요!", nowMs);
      this.areaAnnouncementExpiresAt = this.explorationGuideEndsAtMs;
    }

    this.renderFieldHint(this.getNearbyInteractionHint(playerPosition));
  }

  private getNearbyInteractionHint(playerPosition: WorldScenePlayerPosition): string {
    const interactionKey = formatFieldInteractionKey(this.usesMobileWorldDeck());

    const target = this.resolveNearbyInteraction(playerPosition);
    if (target === "storagePc") {
      return `${interactionKey} · PC 박스`;
    }

    if (target === "nurse") {
      return `${interactionKey} · 파티 회복`;
    }

    if (target === "soloChallenger") {
      return `${interactionKey} · ${this.dependencies.getSoloChallengerHint?.() ?? "솔로 챌린지"}`;
    }

    if (this.dependencies.canFish()) {
      return `${interactionKey} · ${FISHING_ACTION_LABEL}`;
    }

    return "";
  }

  private renderFieldHint(nextText: string): void {
    if (this.fieldHintText === nextText) return;
    this.fieldHintText = nextText;
    this.dependencies.worldUiStore.publishPresentation({
      interactionPrompt: nextText || null,
    });
  }

  private renderAreaAnnouncement(label: string, nowMs: number): void {
    this.areaAnnouncementExpiresAt = nowMs + FIELD_AREA_ANNOUNCEMENT_DURATION_MS;
    this.dependencies.worldUiStore.publishPresentation({ areaAnnouncement: label });
  }

  /**
   * The hint and the confirm key share this choice. Of the NPCs in reach, the nearest one
   * wins: a fixed PC → nurse → challenger order let a PC a step away take the talk from a
   * gym leader or tutor the trainer was standing next to.
   */
  private resolveNearbyInteraction(
    playerPosition: WorldScenePlayerPosition,
  ): "storagePc" | "nurse" | "soloChallenger" | null {
    const dynamic = this.dependencies.getSoloChallengerPosition?.();
    const challenger = this.dependencies.canStartSoloChallenge()
      ? dynamic === undefined
        ? this.soloChallengerPosition
        : dynamic
      : null;
    const candidates = [
      { key: "storagePc", position: this.storagePcPosition, reach: 42 },
      { key: "nurse", position: this.nursePosition, reach: NURSE_INTERACTION_DISTANCE },
      { key: "soloChallenger", position: challenger, reach: 56 },
    ] as const;
    let nearest: (typeof candidates)[number]["key"] | null = null;
    let nearestDistance = Infinity;
    for (const { key, position, reach } of candidates) {
      if (!position) continue;
      const distance = Math.hypot(playerPosition.x - position.x, playerPosition.y - position.y);
      // Strictly nearer, so a tie keeps the earlier entry as before.
      if (distance <= reach && distance < nearestDistance) {
        nearest = key;
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  private healAtNurse(): void {
    if (!this.nursePosition || this.nurseHealing) {
      return;
    }

    this.nurseMessageTimer?.stop();
    this.nurseMessageTimer = null;
    this.gameStateStore.healCurrentParty();
    this.renderPartyHud();
    playPartyHealSound();
    this.nurseMessage = "포켓몬이 모두 회복됐다.";
    this.nurseHealing = true;
    this.nurseHealingEffectCount += 1;
    this.publishNursePresentation();
    const generation = ++this.nurseHealGeneration;
    this.dependencies.playNurseHealingEffect(
      this.nursePosition,
      function callback(this: DefaultWorldSceneInteractions): void {
        if (generation !== this.nurseHealGeneration) return;
        this.nurseHealing = false;
        this.publishNursePresentation();
        // Leave the message up long enough to read, then free the field (deferred move offers wait on it).
        this.nurseMessageTimer = scheduleRuntimeTask(
          FIELD_AREA_ANNOUNCEMENT_DURATION_MS,
          function clearNurseMessage(this: DefaultWorldSceneInteractions): void {
            this.nurseMessageTimer = null;
            this.nurseMessage = "";
            this.publishNursePresentation();
          }.bind(this),
        );
      }.bind(this),
    );
  }

  private publishNursePresentation(): void {
    this.dependencies.worldUiStore?.publishPresentation({
      nurseHealing: {
        active: this.nurseHealing,
        effectCount: this.nurseHealingEffectCount,
      },
      nurseMessage: this.nurseMessage || null,
    });
  }

  private getKnownInventoryItem(itemId: string | undefined): InventoryItemDetails | null {
    if (!itemId) {
      return null;
    }

    return getInventoryItemById(itemId) ?? null;
  }

  /** Offers one tournament move the player ran out of time to choose, reusing the move-replace screen. */
  private openDeferredMoveLearning(): boolean {
    const localPlayer = this.gameStateStore.getCurrentLocalPlayer();
    const learnings = localPlayer.deferredMoveLearnings ?? [];
    if (
      learnings.length === 0 ||
      this.nurseHealing ||
      this.nurseMessage ||
      !this.dependencies.canOfferDeferredMoveLearning()
    )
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
      this.gameStateStore.resolveDeferredMoveLearning(learning, null);
      return false;
    }
    if (moves.length < 4) {
      this.gameStateStore.resolveDeferredMoveLearning(learning, moves.length);
      return false;
    }
    this.mobileWorldView = "explore";
    this.inventoryOpen = true;
    this.inventoryFocus = "move-replace";
    this.inventoryPartySlotIndex = slot.slotIndex;
    this.inventoryMoveReplaceIndex = 0;
    this.inventoryMoveReplacementDecisions = [];
    this.pendingInventoryMovePokemon = slot.pokemon;
    this.pendingInventoryMoveReplacements = [learning.move];
    this.inventoryMoveConfirmation = null;
    this.deferredMoveLearning = learning;
    this.inventoryMessage = "토너먼트에서 고르지 못한 기술을 다시 고를 수 있다.";
    this.renderInventoryUi();
    return true;
  }

  private closeInventory(): void {
    this.deferredMoveLearning = null;
    this.inventoryOpen = false;
    this.inventoryFocus = "items";
    this.inventoryMoveReplaceIndex = 0;
    this.inventoryMoveReplacementDecisions = [];
    this.pendingInventoryMovePokemon = null;
    this.pendingInventoryMoveReplacements = [];
    this.inventoryMoveConfirmation = null;
    this.inventoryMessage = "";
    dispatchPokeLoungeAccessibleStatus(document, "필드 탐색");
    this.publishMobileWorldUiState();
  }

  private cancelInventorySelection(): void {
    if (this.inventoryFocus === "move-replace") {
      this.skipInventoryMoveReplacement();
      return;
    }

    this.closeInventory();
  }

  private moveInventorySelection(delta: number): void {
    if (this.inventoryMoveConfirmation) return;
    if (this.inventoryFocus === "move-replace") {
      const pokemon = this.getInventoryMoveReplacementPokemon();
      const moveCount = pokemon?.moves?.length ?? 0;

      if (moveCount === 0) {
        return;
      }

      this.inventoryMoveReplaceIndex =
        (this.inventoryMoveReplaceIndex + delta + moveCount) % moveCount;
      this.renderInventoryUi();
      return;
    }
  }

  private confirmInventorySelection(): void {
    // Items are gone; the only screen this controller still opens is the move replacement.
    if (this.inventoryFocus === "move-replace") this.confirmInventoryMoveReplacement();
  }

  private confirmInventoryMoveReplacement(): void {
    const pokemon = this.getInventoryMoveReplacementPokemon();
    const pendingMove = this.pendingInventoryMoveReplacements[0];
    const replacedMove = pokemon?.moves?.[this.inventoryMoveReplaceIndex];

    if (!pokemon || !pendingMove || !replacedMove) {
      this.cancelInventoryMoveReplacement();
      return;
    }

    if (!this.inventoryMoveConfirmation) {
      this.inventoryMoveConfirmation = createMoveReplacementConfirmation(
        pokemon.moves ?? [],
        pendingMove,
        this.inventoryMoveReplaceIndex,
      );
      this.renderInventoryUi();
      return;
    }
    if (
      !isMoveReplacementConfirmationCurrent(
        this.inventoryMoveConfirmation,
        pokemon.moves ?? [],
        pendingMove,
      )
    ) {
      this.inventoryMoveConfirmation = null;
      this.renderInventoryUi();
      return;
    }
    this.inventoryMoveReplaceIndex = this.inventoryMoveConfirmation.index;
    this.inventoryMoveConfirmation = null;
    this.pendingInventoryMovePokemon = {
      ...pokemon,
      moves: (pokemon.moves ?? []).map(
        function mapItem(
          this: DefaultWorldSceneInteractions,
          move: PlayerPokemonMove,
          index: number,
        ): PlayerPokemonMove {
          return index === this.inventoryMoveReplaceIndex ? pendingMove : move;
        }.bind(this),
      ),
    };
    this.inventoryMoveReplacementDecisions.push(this.inventoryMoveReplaceIndex);
    this.pendingInventoryMoveReplacements.shift();
    const outcomeMessage = `기술이 ${replacedMove.name}에서 ${withDirectionParticle(pendingMove.name)} 바뀌었다!`;

    if (this.pendingInventoryMoveReplacements.length > 0) {
      this.inventoryMoveReplaceIndex = 0;
      this.showPendingInventoryMoveReplacement(outcomeMessage);
      return;
    }

    this.completeInventoryMoveReplacement();
  }

  private skipInventoryMoveReplacement(): void {
    if (this.inventoryMoveConfirmation) {
      this.inventoryMoveConfirmation = null;
      this.renderInventoryUi();
      return;
    }
    const skippedMove = this.pendingInventoryMoveReplacements.shift();

    if (!skippedMove) {
      this.cancelInventoryMoveReplacement();
      return;
    }

    this.inventoryMoveReplacementDecisions.push(null);
    const outcomeMessage = `${skippedMove.name} 습득을 취소했다.`;

    if (this.pendingInventoryMoveReplacements.length > 0) {
      this.inventoryMoveReplaceIndex = 0;
      this.showPendingInventoryMoveReplacement(outcomeMessage);
      return;
    }

    this.completeInventoryMoveReplacement();
  }

  private showPendingInventoryMoveReplacement(prefix = ""): void {
    const pokemon = this.getInventoryMoveReplacementPokemon();
    const pendingMove = this.pendingInventoryMoveReplacements[0];

    if (!pokemon || !pendingMove) {
      this.cancelInventoryMoveReplacement();
      return;
    }

    this.inventoryMessage = prefix;
    this.renderInventoryUi();
  }

  private completeInventoryMoveReplacement(): void {
    if (this.deferredMoveLearning) {
      // After the round locks the party the choice would miss the server, so keep it for the next field.
      if (this.dependencies.canOfferDeferredMoveLearning())
        this.gameStateStore.resolveDeferredMoveLearning(
          this.deferredMoveLearning,
          this.inventoryMoveReplacementDecisions[0] ?? null,
        );
      this.closeInventory();
      this.renderPartyHud();
      return;
    }
    this.closeInventory();
  }

  /** A deferred entry stays saved and is offered again on a later field frame. */
  private cancelInventoryMoveReplacement(): void {
    this.closeInventory();
  }

  private getInventoryMoveReplacementPokemon(): PlayerPokemon | null {
    return (
      this.pendingInventoryMovePokemon ??
      this.getPartyPokemonBySlotIndex(this.inventoryPartySlotIndex)
    );
  }

  private renderInventoryUi(): void {
    this.publishMobileWorldUiState();
  }

  private getInventoryItemIds(): KnownInventoryItemId[] {
    const inventory = this.gameStateStore.getCurrentLocalPlayer().inventory;
    return this.getAllInventoryItemIds().filter(function filterItem(itemId) {
      return (inventory[itemId] ?? 0) > 0;
    });
  }

  private getAllInventoryItemIds(): KnownInventoryItemId[] {
    return getRuntimeItemIds();
  }

  private openPcBox(): void {
    if (this.shortcutGuideOpen || this.inventoryOpen || this.battleIntroPlaying) {
      return;
    }

    this.mobileWorldView = "explore";
    this.closePokemonStatusPanel({ rerenderPartyHud: false });
    this.pcBoxOpen = true;
    this.pcBoxFocus = "party";
    this.pcBoxBoxChosen = false;
    this.cancelPcSwap();
    this.pcBoxPartySlotIndex = clampSelectionIndex(
      this.pcBoxPartySlotIndex,
      PLAYER_PARTY_SLOT_COUNT,
    );
    this.pcBoxBoxIndex = clampSelectionIndex(
      this.pcBoxBoxIndex,
      Math.max(1, this.gameStateStore.getCurrentLocalPlayer().pokemonBox.length),
    );
    this.pcBoxMessage = "";
    this.renderPcBoxUi();
  }

  private closePcBox(): void {
    this.pcBoxOpen = false;
    this.pcBoxMessage = "";
    this.cancelPcSwap();
    dispatchPokeLoungeAccessibleStatus(document, "필드 탐색");
    this.publishMobileWorldUiState();
  }

  private movePcBoxSelection(delta: number): void {
    const localPlayer = this.gameStateStore.getCurrentLocalPlayer();

    if (this.pcBoxFocus === "party") {
      this.pcBoxPartySlotIndex =
        (this.pcBoxPartySlotIndex + delta + PLAYER_PARTY_SLOT_COUNT) % PLAYER_PARTY_SLOT_COUNT;
      this.pcBoxSwapChosen = true;
    } else {
      const boxItemCount = Math.max(1, localPlayer.pokemonBox.length);
      // The first cursor press selects the slot under the cursor instead of skipping past it.
      if (this.pcBoxBoxChosen)
        this.pcBoxBoxIndex = (this.pcBoxBoxIndex + delta + boxItemCount) % boxItemCount;
      this.pcBoxBoxChosen = true;
    }

    this.pcBoxMessage = "";
    this.renderPcBoxUi();
  }

  private cancelPcSwap(): void {
    this.pcBoxSwapBoxIndex = null;
    this.pcBoxSwapChosen = false;
  }

  private togglePcBoxFocus(): void {
    this.pcBoxFocus = this.pcBoxFocus === "party" ? "box" : "party";
    this.pcBoxMessage = "";
    this.cancelPcSwap();
    this.renderPcBoxUi();
  }

  private confirmPcBoxSelection(): void {
    const swapping = this.pcBoxFocus === "party" && this.pcBoxSwapBoxIndex !== null;
    const result =
      swapping && !this.pcBoxSwapChosen
        ? ({ kind: "rejected", reason: "select-party" } as const)
        : this.pcBoxFocus === "box" && !this.pcBoxBoxChosen
          ? ({ kind: "rejected", reason: "select-box" } as const)
          : transferPcPokemon(this.gameStateStore, {
              focus: this.pcBoxFocus,
              partySlot: this.pcBoxPartySlotIndex,
              boxIndex: this.pcBoxBoxIndex,
              swapBoxIndex: swapping ? this.pcBoxSwapBoxIndex : null,
            });
    this.pcBoxMessage = formatPcTransferResult(result);
    if (result.kind === "choose-party") {
      this.pcBoxFocus = "party";
      this.pcBoxSwapBoxIndex = result.boxIndex;
      this.pcBoxSwapChosen = false;
    } else if (result.kind !== "rejected") {
      this.cancelPcSwap();
    }
    if (result.kind === "deposited") {
      this.pcBoxPartySlotIndex = clampSelectionIndex(result.slotIndex, PLAYER_PARTY_SLOT_COUNT);
      this.pcBoxBoxIndex = result.boxIndex;
    } else if (result.kind === "withdrawn") {
      this.pcBoxPartySlotIndex = result.slotIndex;
      this.pcBoxBoxIndex = result.boxIndex;
      this.pcBoxBoxChosen = false;
    }
    this.renderPartyHud();
    this.renderPcBoxUi();
  }

  private renderPcBoxUi(): void {
    this.publishMobileWorldUiState();
  }

  showInitialShortcutGuideIfNeeded(): void {
    // Startup/round changes never interrupt play. Help is explicitly opened with H/menu.
    this.publishMobileWorldUiState();
  }

  private openShortcutGuide(): void {
    this.mobileWorldView = "explore";
    this.shortcutGuideOpen = true;
    setShortcutGuideTouchControlsSuppressed(true);
    this.renderShortcutGuideUi();
  }

  private closeShortcutGuide(options: { markViewed?: boolean } = {}): void {
    const markViewed = options.markViewed ?? true;
    if (this.shortcutGuideOpen && markViewed) {
      this.gameStateStore.markCurrentLocalPlayerShortcutGuideViewed();
    }
    this.shortcutGuideOpen = false;
    setShortcutGuideTouchControlsSuppressed(false);
    this.publishMobileWorldUiState();
  }

  private renderShortcutGuideUi(): void {
    this.publishMobileWorldUiState();
  }
}
