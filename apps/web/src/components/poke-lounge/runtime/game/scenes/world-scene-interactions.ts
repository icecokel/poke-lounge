import { FISHING_ACTION_LABEL } from "../world/fishing";
import { formatFieldInteractionKey } from "@/features/poke-lounge/presentation/world/interaction-copy";
import { FIELD_AREA_ANNOUNCEMENT_DURATION_MS } from "@poke-lounge/battle/timing";
import {
  playBattleCancelSound,
  playBattleConfirmSound,
  playPartyHealSound,
} from "../battle/battle-audio";
import { formatFieldInteractionHint } from "../i18n/runtime-game-localization";
import {
  DEFERRED_MOVE_MESSAGE,
  EXPLORATION_GUIDE_MESSAGE,
  FIELD_CONTROLS_TITLE,
  HEAL_PARTY_LABEL,
  MOVE_REPLACEMENT_TITLE,
  PARTY_HEALED_MESSAGE,
  PARTY_LABEL,
  PC_BOX_LABEL,
  PLAZA_FIELD_AREA_LABEL,
  SOLO_CHALLENGE_LABEL,
  SOUTH_FIELD_AREA_LABEL,
  WEST_FIELD_AREA_LABEL,
} from "../i18n/scene-texts";
import { setShortcutGuideTouchControlsSuppressed } from "../input/mobile-touch-controls-visibility";
import { consumeVirtualGamepadPress } from "../input/virtual-gamepad";
import { scheduleRuntimeTask, type RuntimeAnimation } from "../runtime-animation";
import type { RuntimeKeyboard } from "../runtime-input";
import { type GameStateStore, type PlayerPokemon } from "../state/game-state-store";
import {
  hasPokeLoungeMobileFullscreenScene,
  usesPokeLoungeMobileShell,
} from "../ui/mobile-ui-capability";
import {
  createPokeLoungePartySlotSummaries,
  type MobileWorldUiAction,
  type MobileWorldUiScreen,
} from "../ui/mobile-world-ui";
import { createShortcutGuideTitle, type ShortcutGuideInputMode } from "../ui/shortcut-guide";
import {
  FIELD_MAP,
  NURSE_INTERACTION_DISTANCE,
  playerFeet,
  resolveFieldEncounterAreaId,
} from "../world/field-map";
import type { WorldUiStore } from "../world/world-ui-store";
import type { ObjectLayerLookup } from "./world-scene";
import { WorldSceneDeferredMove } from "./world-scene-deferred-move";
import type { PokemonStatusPanelSnapshot } from "./world-scene-hud";
import { WorldScenePcBox } from "./world-scene-pc-box";

const FIELD_AREA_LABELS: Record<string, string> = {
  "town-west-field": WEST_FIELD_AREA_LABEL,
  "town-plaza-field": PLAZA_FIELD_AREA_LABEL,
  "town-south-field": SOUTH_FIELD_AREA_LABEL,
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
  /** A bite starts a battle, so nothing may open over the field until the line is in. */
  isFishing(): boolean;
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
  private readonly deferredMove: WorldSceneDeferredMove;
  private readonly pcBox: WorldScenePcBox;
  private shortcutGuideOpen = false;
  private mobileWorldView: "explore" | "party" = "explore";
  private fieldHintText = "";
  private lastEncounterAreaId: string | null | undefined;
  private areaAnnouncementExpiresAt = 0;
  private explorationGuideShown = false;
  private explorationGuideEndsAtMs = 0;
  private mobileShellDetected = false;

  constructor(private readonly dependencies: WorldSceneInteractionsDependencies) {
    this.pcBox = new WorldScenePcBox({
      store: this.gameStateStore,
      keyboard: dependencies.keyboard,
      consumeKeyboardConfirm: () => this.isConfirmJustDown(),
      publish: () => this.publishMobileWorldUiState(),
      renderPartyHud: () => this.renderPartyHud(),
    });
    this.deferredMove = new WorldSceneDeferredMove({
      store: this.gameStateStore,
      keyboard: dependencies.keyboard,
      canOffer: () => dependencies.canOfferDeferredMoveLearning(),
      consumeKeyboardConfirm: () => this.isConfirmJustDown(),
      isNurseBusy: () => this.nurseHealing || Boolean(this.nurseMessage),
      leavePartyView: () => {
        this.mobileWorldView = "explore";
      },
      publish: () => this.publishMobileWorldUiState(),
      renderPartyHud: () => this.renderPartyHud(),
    });
  }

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
    if (action.type === "open-help") {
      if (!this.isMobileWorldSurfaceOpen() && !this.dependencies.isFishing()) {
        playBattleConfirmSound();
        this.openShortcutGuide();
      }
      return;
    }

    if (action.type === "open-party") {
      if (!this.isMobileWorldSurfaceOpen() && !this.dependencies.isFishing()) {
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
      if (this.deferredMove.isOpen) {
        this.deferredMove.skip();
        return;
      }

      this.closeMobileWorldSurface();
      return;
    }

    if (action.type === "select-deferred-move") {
      this.deferredMove.selectMove(action.index);
      return;
    }

    if (action.type === "confirm-deferred-move") {
      this.deferredMove.confirm();
      return;
    }

    if (action.type === "skip-deferred-move") {
      this.deferredMove.cancel();
      return;
    }

    if (action.type === "confirm-deferred-move-skip") {
      this.deferredMove.confirmSkip();
      return;
    }

    if (action.type === "select-pc-focus") {
      this.pcBox.selectFocus(action.focus);
      return;
    }

    if (action.type === "select-pc-party") {
      this.pcBox.selectPartySlot(action.slotIndex);
      return;
    }

    if (action.type === "select-pc-box") {
      this.pcBox.selectBoxSlot(action.boxIndex);
      return;
    }

    if (action.type === "confirm-pc-selection") {
      this.pcBox.confirm();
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
      this.deferredMove.isOpen ||
      this.pcBox.isOpen ||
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

    if (this.deferredMove.isOpen) {
      this.deferredMove.close();
      return;
    }

    if (this.pcBox.isOpen) {
      this.pcBox.close();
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

    this.pcBox.clampSelection();

    const party = createPokeLoungePartySlotSummaries(localPlayer);
    const moveReplacement = this.deferredMove.createMoveReplacement();
    const box = this.pcBox.createBoxOptions();
    let screen: MobileWorldUiScreen = "explore";
    let title = FIELD_CONTROLS_TITLE;
    let message = "";

    if (this.shortcutGuideOpen) {
      screen = "help";
      title = createShortcutGuideTitle("world", getShortcutGuideInputMode());
    } else if (this.deferredMove.isOpen) {
      screen = "inventory-move-replace";
      title = MOVE_REPLACEMENT_TITLE;
      message = DEFERRED_MOVE_MESSAGE;
    } else if (this.pcBox.isOpen) {
      screen = "pc";
      title = PC_BOX_LABEL;
      message = this.pcBox.message;
    } else if (this.mobileWorldView === "party") {
      screen = "party";
      title = PARTY_LABEL;
    }

    const state = {
      box,
      inputMode: getShortcutGuideInputMode(),
      message,
      moveReplacement,
      party,
      pcFocus: this.pcBox.focus,
      pcSwapPending: this.pcBox.swapPending,
      screen,
      selectedPartySlotIndex: this.deferredMove.isOpen
        ? this.deferredMove.partySlotIndex
        : this.pcBox.selectedPartySlotIndex,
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

    if (this.deferredMove.isOpen) {
      this.deferredMove.handleKeyboardInput();
      return true;
    }

    if (this.pcBox.isOpen) {
      this.pcBox.handleKeyboardInput();
      return true;
    }

    if (this.dependencies.isPokemonStatusPanelOpen()) {
      this.handlePokemonStatusPanelKeyboardInput();
      return true;
    }

    if (this.deferredMove.open()) return true;

    if (this.handleFieldInteractionInput()) return true;

    return this.deferredMove.isOpen || this.pcBox.isOpen || this.mobileWorldView === "party";
  }

  canOpenPokemonStatusPanel(): boolean {
    return (
      !this.usesMobileWorldDeck() &&
      !this.shortcutGuideOpen &&
      !this.deferredMove.isOpen &&
      !this.pcBox.isOpen &&
      !this.battleIntroPlaying &&
      !this.dependencies.isFishing()
    );
  }

  destroy(): void {
    // Tournament gathering reuses this controller. Never restore a stale party task.
    this.mobileWorldView = "explore";
    this.deferredMove.close();
    this.pcBox.close();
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
    // Gathering locks input, so the next field update cannot clear the old prompts.
    this.dependencies.worldUiStore.publishPresentation({
      interactionPrompt: null,
      areaAnnouncement: null,
    });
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
    if (this.dependencies.keyboard.consume("KeyI")) {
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

    const areaId = resolveFieldEncounterAreaId(playerFeet(playerPosition));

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
      this.renderAreaAnnouncement(EXPLORATION_GUIDE_MESSAGE, nowMs);
      this.areaAnnouncementExpiresAt = this.explorationGuideEndsAtMs;
    }

    this.renderFieldHint(this.getNearbyInteractionHint(playerPosition));
  }

  private getNearbyInteractionHint(playerPosition: WorldScenePlayerPosition): string {
    const interactionKey = formatFieldInteractionKey(this.usesMobileWorldDeck());

    const target = this.resolveNearbyInteraction(playerPosition);
    if (target === "storagePc") {
      return formatFieldInteractionHint(interactionKey, PC_BOX_LABEL);
    }

    if (target === "nurse") {
      return formatFieldInteractionHint(interactionKey, HEAL_PARTY_LABEL);
    }

    if (target === "soloChallenger") {
      return formatFieldInteractionHint(
        interactionKey,
        this.dependencies.getSoloChallengerHint?.() ?? SOLO_CHALLENGE_LABEL,
      );
    }

    if (this.dependencies.canFish()) {
      return formatFieldInteractionHint(interactionKey, FISHING_ACTION_LABEL);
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
    this.nurseMessage = PARTY_HEALED_MESSAGE;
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

  private openPcBox(): void {
    if (this.shortcutGuideOpen || this.deferredMove.isOpen || this.battleIntroPlaying) {
      return;
    }

    this.mobileWorldView = "explore";
    this.closePokemonStatusPanel({ rerenderPartyHud: false });
    this.pcBox.open();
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
