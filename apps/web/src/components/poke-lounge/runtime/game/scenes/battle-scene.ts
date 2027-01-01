import { getGen4TypeName } from "@poke-lounge/battle/adventure/battle/battle-rom-data";
import { withObjectParticle } from "@poke-lounge/battle/battle-message-text";
import { executeBattleChoice } from "@/features/poke-lounge/application/battle/execute-battle-choice";
import type { BattleEvolutionTransition } from "@/features/poke-lounge/application/battle/plan-battle-progression";
import { createOpponentPartySummary } from "@/features/poke-lounge/presentation/battle/opponent-party";
import {
  formatBattleResultMessage,
  type CaptureDestination,
} from "@/features/poke-lounge/presentation/battle/result-message";
import { moveBattlePadCommandSelection } from "@/features/poke-lounge/presentation/battle/command-pad-model";
import { PLAYER_PARTY_SLOT_COUNT } from "@poke-lounge/battle/adventure/player/player-types";
import {
  BATTLE_MESSAGE_ANIMATION_POLL_MS,
  getBattleMessageDisplayMs,
  getSentOutPokemonName,
  isSilentBattleMessage,
} from "@poke-lounge/battle/battle-presentation";
import { isBlackoutMessage } from "@poke-lounge/battle/adventure/battle/battle-texts";
import { isGen4ActionLegal } from "@poke-lounge/battle/gen4/request";
import {
  getExperienceMultiplier,
  getPartyExperienceRatio,
  sharesPartyExperience,
} from "@poke-lounge/battle/round-settings";
import { TOURNAMENT_PROGRESSION_DEADLINE_MS } from "@poke-lounge/battle/timing";
import { getTournamentGatherPosition } from "@poke-lounge/battle/tournament-gathering";
import { getPokeLoungeCopyForUrl, type PokeLoungeCopy } from "../../../poke-lounge-copy";
import type { PokeLoungeRuntimeAssets } from "../assets/poke-lounge-runtime-assets";
import {
  getAuthoritativeHpLossTargets,
  getPreviousCombatantPokemon,
} from "../battle/authoritative-hp-feedback";
import {
  createBattleCryTracker,
  playBattleCancelSound,
  playBattleConfirmSound,
  playWildBattleBgm,
  stopWildBattleBgm,
} from "../battle/battle-audio";
import { getBattleExperienceProgress } from "../battle/battle-experience";
import {
  getShownGrowth,
  holdPlayerGrowth,
  type HeldBattleGrowth,
} from "../battle/growth-presentation";
import { BATTLE_LAYOUT, type BattleRect, type BattleSpriteBox } from "../battle/battle-layout";
import {
  BATTLE_END_CONFIRM_MESSAGE,
  canPokemonBattle,
  chooseBattleCommand,
  isBattleMoveSelectable,
  isForcedPartySwitch,
  popBattleMessage,
} from "../battle/battle-logic";
import {
  createBattlePartySlotViews,
  getFirstSwitchableBattlePartySlotIndex,
  moveBattlePartySelection,
  type BattlePartySlotView,
} from "../battle/battle-party-select";
import {
  BATTLE_POKEMON_FRAME_SIZE,
  getBattlePokemonAlphaBounds,
} from "../battle/battle-pokemon-assets";
import { createSampleBattleState } from "../battle/battle-sample-state";
import type {
  BattleCommand,
  BattleMove,
  BattlePartySlot,
  BattlePokemon,
  BattleScreenState,
  BattleSpriteRef,
} from "../battle/battle-types";
import type {
  BattleEvolutionPresentation,
  BattlePresentationState,
  BattleSpritePresentation,
  BattleUiStore,
} from "../battle/battle-ui-store";
import {
  formatRomEvolutionStartMessage,
  resolveRomEvolutionAnimationFrame,
} from "../battle/evolution-presentation";
import { getBattleBlackoutAlpha } from "../battle/blackout-presentation";
import { getBattlerFormSprite } from "../battle/battler-form-presentation";
import { getHiddenTurnAlpha } from "../battle/hidden-turn-presentation";
import {
  getEffectActorMotion,
  isEffectMessageDue,
  type ActiveBattleEffect,
} from "../battle/move-animation-model";
import { createPvpBattleState } from "../battle/pvp-battle-factory";
import {
  createWildBattleState,
  type RomPersonalRecordCollection,
  type RomRefinedMoveCollection,
} from "../battle/wild-battle-factory";
import { getRuntimeMoveName } from "../data/game-data-json";
import {
  formatDamageMessage,
  formatOwnSendOutMessage,
  formatTrainerSendOutMessage,
  UNKNOWN_TRAINER_NAME,
} from "../i18n/runtime-game-localization";
import {
  BALL_WILD_ONLY_MESSAGE,
  EFFECT_UNSUPPORTED_LABEL,
  FIELD_EXPLORATION_STATUS,
  GROWTH_SAVE_FAILED_MESSAGE,
  PARTY_SAVE_FAILED_MESSAGE,
  SECONDARY_EFFECT_UNSUPPORTED_LABEL,
  SERVER_BATTLE_UNAVAILABLE_MESSAGE,
} from "../i18n/scene-texts";
import {
  consumeDirectionPresses,
  getBattleMoveSelection,
  moveGridSelection,
  type InputDirection,
} from "../input/direction-input";
import { setShortcutGuideTouchControlsSuppressed } from "../input/mobile-touch-controls-visibility";
import { consumeVirtualGamepadPress, resetVirtualGamepad } from "../input/virtual-gamepad";
import type {
  CompetitiveProjection,
  CompetitiveRoomProjectionEvent,
  MultiplayerRoom,
  RoomUnsubscribe,
} from "../network/local-preview-room";
import type { TournamentStateRoomPayload } from "../network/tournament-projection";
import {
  clampUnit,
  scheduleRuntimeFrameEnd,
  scheduleRuntimeTask,
  type RuntimeAnimation,
} from "../runtime-animation";
import type { RuntimeKeyboard } from "../runtime-input";
import { getDefaultGameStateStore } from "../state/default-game-state-store";
import {
  resolvePlayerDisplayName,
  type GameStateStore,
  type LocalPlayerState,
} from "../state/game-state-store";
import { setBattleSceneMarker } from "../ui/active-game-scene-marker";
import {
  isMobileBattleMoveDisabled,
  type MobileBattleUiAction,
  type MobileBattleUiState,
} from "../ui/mobile-battle-ui";
import {
  hasPokeLoungeMobileFullscreenScene,
  usesPokeLoungeMobileShell,
} from "../ui/mobile-ui-capability";
import { getMoveSkipChoice, type MoveLearningSummary } from "../ui/move-learning-model";
import { dispatchPokeLoungeAccessibleStatus } from "../ui/poke-lounge-ui-events";
import type { ShortcutGuideInputMode } from "../ui/shortcut-guide";
import { getTournamentGatheringContext } from "../world/tournament-gathering";
import type { WildEncounterCandidate } from "../world/wild-encounters";
import { BattleSceneAuthoritative } from "./battle-scene-authoritative";
import { BATTLE_HP_SIDES, BattleSceneEffects } from "./battle-scene-effects";
import { BattleSceneMoveLearning } from "./battle-scene-move-learning";
import { BattleSceneSettlement } from "./battle-scene-settlement";
import { BattleSceneStageAnimations } from "./battle-scene-stage-animations";
import type { CompetitiveBattleLaunchKey } from "./competitive-battle-launch";
import { isCompetitiveAssignmentForPlayer } from "./competitive-battle-launch";
export { isBattleParticipantDefeated } from "@/features/poke-lounge/domain/battle/party-defeat";

export const BATTLE_COMMAND_LABELS = ["싸운다", "몬스터볼", "포켓몬", "도망"] as const;
export const BATTLE_SPRITE_CROP = { x: 0, y: 0, ...BATTLE_POKEMON_FRAME_SIZE } as const;
export const BATTLE_SPRITE_SOURCE_SIZE = BATTLE_POKEMON_FRAME_SIZE;
export const BATTLE_CONFIRM_KEY_CODES = ["Enter", "Space", "KeyZ"] as const;
interface BattleWorldPositionPolicy {
  persistWorldPosition?: boolean;
}

export interface WildBattleSceneData extends BattleWorldPositionPolicy {
  battleKind: "wild";
  encounter: WildEncounterCandidate;
  returnToWorld: BattleScreenState["returnToWorld"];
}

export interface TrainerBattleSceneData extends BattleWorldPositionPolicy {
  battleKind: "trainer";
  soloChallenge?: boolean;
  matchId: string;
  roundIndex: number;
  matchIndex: number;
  player: LocalPlayerState;
  opponent: LocalPlayerState;
  returnToWorld: BattleScreenState["returnToWorld"];
}

export interface AuthoritativeBattleSceneData extends BattleWorldPositionPolicy {
  battleKind: "authoritative";
  ownPlayerId: string;
  spectating?: boolean;
  projection: CompetitiveProjection;
  returnToWorld: BattleScreenState["returnToWorld"];
}

export interface BattleSpriteVisibleBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function isWildBattleSceneData(data: unknown): data is WildBattleSceneData {
  return (
    isRecord(data) &&
    data.battleKind === "wild" &&
    isRecord(data.encounter) &&
    isRecord(data.returnToWorld)
  );
}

export function isTrainerBattleSceneData(data: unknown): data is TrainerBattleSceneData {
  return (
    isRecord(data) &&
    data.battleKind === "trainer" &&
    typeof data.matchId === "string" &&
    Number.isInteger(data.roundIndex) &&
    Number.isInteger(data.matchIndex) &&
    isRecord(data.player) &&
    isRecord(data.opponent) &&
    isRecord(data.returnToWorld)
  );
}

function isAuthoritativeBattleSceneData(data: unknown): data is AuthoritativeBattleSceneData {
  return (
    isRecord(data) &&
    data.battleKind === "authoritative" &&
    typeof data.ownPlayerId === "string" &&
    (data.spectating === undefined || typeof data.spectating === "boolean") &&
    isRecord(data.projection) &&
    isRecord(data.returnToWorld)
  );
}

export function getCroppedBattleSpriteDisplaySize(
  sprite: Pick<BattleSpriteBox, "width" | "height">,
): Pick<BattleSpriteBox, "width" | "height"> {
  return {
    width: Math.round(sprite.width * (BATTLE_SPRITE_SOURCE_SIZE.width / BATTLE_SPRITE_CROP.width)),
    height: Math.round(
      sprite.height * (BATTLE_SPRITE_SOURCE_SIZE.height / BATTLE_SPRITE_CROP.height),
    ),
  };
}

export function getVisibleBoundsAlignedBattleSpriteRenderBox(
  sprite: Pick<BattleSpriteBox, "x" | "y" | "width" | "height">,
  visibleBounds: BattleSpriteVisibleBounds,
  crop: BattleSpriteVisibleBounds = BATTLE_SPRITE_CROP,
): BattleRect {
  const displaySize = getCroppedBattleSpriteDisplaySize(sprite);
  const scaleX = sprite.width / crop.width;
  const scaleY = sprite.height / crop.height;
  const visibleCenterX = visibleBounds.x + visibleBounds.width / 2;
  const visibleBottomY = visibleBounds.y + visibleBounds.height;
  const slotBottomY = sprite.y + sprite.height / 2;

  return {
    x: Math.round(sprite.x + displaySize.width / 2 - visibleCenterX * scaleX),
    y: Math.round(slotBottomY + displaySize.height / 2 - visibleBottomY * scaleY),
    width: displaySize.width,
    height: displaySize.height,
  };
}

export function getVisibleBoundsContainedBattleSpriteRenderBox(
  container: BattleRect,
  visibleBounds: BattleSpriteVisibleBounds,
): BattleRect {
  const visibleWidth = Math.max(1, visibleBounds.width);
  const visibleHeight = Math.max(1, visibleBounds.height);
  const scale = Math.min(container.width / visibleWidth, container.height / visibleHeight);
  const sourceCenterX = BATTLE_SPRITE_SOURCE_SIZE.width / 2;
  const sourceCenterY = BATTLE_SPRITE_SOURCE_SIZE.height / 2;
  const visibleCenterX = visibleBounds.x + visibleBounds.width / 2;
  const visibleBottomY = visibleBounds.y + visibleBounds.height;

  return {
    x: Math.round(container.x + container.width / 2 + (sourceCenterX - visibleCenterX) * scale),
    y: Math.round(container.y + container.height + (sourceCenterY - visibleBottomY) * scale),
    width: Math.max(1, Math.round(BATTLE_SPRITE_SOURCE_SIZE.width * scale)),
    height: Math.max(1, Math.round(BATTLE_SPRITE_SOURCE_SIZE.height * scale)),
  };
}

/** Moves both battlers with the running move or status effect, and leaves out a hidden one. */
export function applyBattleEffectMotion(
  presentation: Pick<BattlePresentationState, "player" | "opponent">,
  effect: ActiveBattleEffect | null,
  reducedMotion: boolean,
  hiddenSides: Readonly<Record<"player" | "opponent", boolean>>,
): void {
  const neutral = { player: presentation.player.sprite, opponent: presentation.opponent.sprite };
  for (const side of BATTLE_HP_SIDES) {
    const sprite = neutral[side];
    const motion = getEffectActorMotion(
      effect,
      side,
      sprite,
      neutral[side === "player" ? "opponent" : "player"],
      reducedMotion,
    );
    // A Pokémon knocked out while hidden is seen fainting.
    const hiddenAlpha = presentation[side].faint
      ? 1
      : getHiddenTurnAlpha(effect, side, hiddenSides[side]);
    presentation[side].sprite = {
      ...sprite,
      effectOriginX: sprite.x,
      effectOriginY: sprite.y,
      x: sprite.x + motion.x,
      // Squash and stretch keep the battler's feet in place.
      y: sprite.y + motion.y + (sprite.height * motion.scale * (1 - motion.scaleY)) / 2,
      width: sprite.width * motion.scale * motion.scaleX,
      height: sprite.height * motion.scale * motion.scaleY,
      alpha: sprite.alpha * motion.alpha * hiddenAlpha,
      effectRotation: motion.rotation,
      effectTint: motion.tint,
    };
  }
}

export function createEvolutionPresentation(
  from: BattleSpriteRef,
  to: BattleSpriteRef,
  animationProgress: number,
): BattleEvolutionPresentation {
  const progress = clampUnit(animationProgress);
  const frame = resolveRomEvolutionAnimationFrame(progress);
  const sprite = frame.pokemon === "from" ? from : to;
  const renderBox = getVisibleBoundsContainedBattleSpriteRenderBox(
    { x: 88, y: 40, width: 80, height: 80 },
    getBattlePokemonAlphaBounds(sprite),
  );

  return {
    flashAlpha: frame.flashAlpha,
    progress,
    silhouetteAlpha: frame.silhouetteAlpha,
    sprite: {
      alpha: 1,
      height: renderBox.height * frame.scale,
      sprite,
      tint: null,
      width: renderBox.width * frame.scale,
      x: renderBox.x,
      y: renderBox.y,
    },
  };
}

const COMMANDS: Array<{ label: (typeof BATTLE_COMMAND_LABELS)[number]; command: BattleCommand }> = [
  { label: "싸운다", command: "fight" },
  { label: "몬스터볼", command: "bag" },
  { label: "포켓몬", command: "pokemon" },
  { label: "도망", command: "run" },
];

export interface BattleControllerOptions {
  persistResolvedWildBattles?: boolean;
  experiencePolicy?: {
    experienceMultiplier: number;
    sharePartyExperience: boolean;
    partyExperienceRatio: number;
  };
  battleUiStore: BattleUiStore;
  gameStateStore?: GameStateStore;
  keyboard: RuntimeKeyboard;
  multiplayerRoom?: MultiplayerRoom;
  parent: HTMLElement;
  runtimeAssets: PokeLoungeRuntimeAssets;
  onRestart(data: unknown): void;
  onReturnToWorld(data: unknown): void;
}

export class BattleController {
  private state: BattleScreenState = createSampleBattleState();
  private selectedCommandIndex = 0;
  private runRequestCount = 0;
  private readonly selectedMoveBySlot = new Map<number, number>();
  private selectedReplacementIndex = 0;
  private selectedPartySlotIndex = 0;
  private shortcutGuideOpen = false;
  private returningToWorld = false;
  private readonly cryTracker = createBattleCryTracker();
  private pendingEvolutionTransitions: BattleEvolutionTransition[] = [];
  private persistWorldPositionOnReturn = true;
  private soloChallenge = false;
  private competitivePreemptionQueued = false;
  private lastAccessibleStatus = "";
  /** The message shown before the current state; it stays until a faint or the last HP drain ends. */
  private previousMessage: string | null = null;
  private heldGrowth: Partial<Record<"player" | "opponent", HeldBattleGrowth>> = {};
  /** The newest server state that arrived while the shown turn could not be cut off. */
  private deferredState: BattleScreenState | null = null;
  private messageAutoAdvanceTimer: RuntimeAnimation | null = null;
  private sceneLifecycleActive = false;
  private sceneGeneration = 0;
  // Animation ticks only mark the presentation dirty; it is published once per frame.
  private presentationDirty = false;
  private reducedMotionQuery: MediaQueryList | null = null;
  private mobileShellDetected = false;
  private battleStatusCopy: { pathname: string; copy: PokeLoungeCopy["mobile"] } | null = null;

  private readonly authoritative: BattleSceneAuthoritative;
  private readonly battleUiStore: BattleUiStore;
  private readonly effects: BattleSceneEffects;
  private readonly gameStateStore: GameStateStore;
  private readonly keyboard: RuntimeKeyboard;
  private readonly moveLearning: BattleSceneMoveLearning;
  private readonly multiplayerRoom?: MultiplayerRoom;
  private readonly ownerDocument: Document;
  private readonly runtimeAssets: PokeLoungeRuntimeAssets;
  private readonly settlement: BattleSceneSettlement;
  private readonly stage: BattleSceneStageAnimations;

  constructor(private readonly options: BattleControllerOptions) {
    this.battleUiStore = options.battleUiStore;
    this.gameStateStore = options.gameStateStore ?? getDefaultGameStateStore();
    this.keyboard = options.keyboard;
    this.multiplayerRoom = options.multiplayerRoom;
    this.ownerDocument = options.parent.ownerDocument;
    this.runtimeAssets = options.runtimeAssets;
    this.stage = new BattleSceneStageAnimations({
      markPresentationDirty: () => this.markBattlePresentationDirty(),
      render: () => this.render(),
    });
    this.authoritative = new BattleSceneAuthoritative({
      gameStateStore: this.gameStateStore,
      multiplayerRoom: this.multiplayerRoom,
      finishEntranceAnimation: () => this.stage.finishEntrance(),
      getSceneGeneration: () => this.sceneGeneration,
      getState: () => this.state,
      getStatusCopy: () => this.getBattleStatusCopy(),
      isPreemptionQueued: () => this.competitivePreemptionQueued,
      isReturningToWorld: () => this.returningToWorld,
      leaveForNextRound: (destination, sceneGeneration) =>
        this.leaveForNextRound(destination, sceneGeneration),
      recordPreviousLevels: levels => this.moveLearning.recordPreviousLevels(levels),
      render: () => this.render(),
      replaceState: nextState => {
        // While a state is held, input is locked and no command is pending, so only a lost
        // connection gets here. Once online, restoreState() rebuilds the newest state.
        this.deferredState = null;
        this.state = nextState;
        this.render();
      },
      restartForAssignment: event => this.restartForCompetitiveAssignment(event),
      setBattleState: nextState => this.showAuthoritativeState(nextState),
    });
    this.effects = new BattleSceneEffects({
      getState: () => this.state,
      getAuthoritativeProjection: () => this.authoritative.projection,
      getSceneGeneration: () => this.sceneGeneration,
      getVisiblePokemon: side => this.getVisibleBattlePokemon(side),
      getStateHp: side => this.getShownPokemon(side).currentHp,
      getSendOutMessage: side => this.getSendOutMessage(side),
      isSceneActive: () => this.sceneLifecycleActive,
      isSceneLifecycleCurrent: sceneGeneration => this.isSceneLifecycleCurrent(sceneGeneration),
      markPresentationDirty: () => this.markBattlePresentationDirty(),
      onEffectsSettled: () => {
        if (this.deferredState) this.setBattleState(this.deferredState);
      },
      prefersReducedMotion: () => this.prefersReducedMotion(),
      publishPresentation: () => this.publishBattlePresentationState(),
      render: () => this.render(),
      scheduleMessageAutoAdvance: () => this.scheduleBattleMessageAutoAdvance(),
    });
    this.settlement = new BattleSceneSettlement({
      gameStateStore: this.gameStateStore,
      multiplayerRoom: this.multiplayerRoom,
      ownerDocument: this.ownerDocument,
      applyMoveLearning: state => this.moveLearning.applyLevelUpMoveLearning(state),
      assignState: nextState => {
        this.state = nextState;
      },
      getState: () => this.state,
      isAuthoritative: () => Boolean(this.authoritative.projection),
      needsWildPartySync: () => this.moveLearning.needsWildPartySync,
      planMoveLearning: state => this.moveLearning.planLevelUpMoveLearning(state),
      savesResolvedWildBattles: () => Boolean(this.options.persistResolvedWildBattles),
    });
    this.moveLearning = new BattleSceneMoveLearning({
      gameStateStore: this.gameStateStore,
      keyboard: this.keyboard,
      multiplayerRoom: this.multiplayerRoom,
      ownerDocument: this.ownerDocument,
      runtimeAssets: this.runtimeAssets,
      settlement: this.settlement,
      clearQueuedEvolutions: () => {
        this.pendingEvolutionTransitions = [];
      },
      getProjectedProgressionEndsAtMs: () => this.authoritative.projection?.progressionEndsAtMs,
      getSelectedMoveIndex: () => this.selectedReplacementIndex,
      getState: () => this.state,
      isReturningToWorld: () => this.returningToWorld,
      isSpectating: () => this.authoritative.spectating,
      queueEvolutions: transitions => {
        this.pendingEvolutionTransitions.push(...transitions);
      },
      render: () => this.render(),
      returnToWorld: () => this.returnToWorld(),
      selectMove: moveIndex => {
        this.selectedReplacementIndex = moveIndex;
      },
      setBattleState: nextState => this.setBattleState(nextState),
    });
  }

  start(data: unknown = {}): void {
    this.cleanupSceneLifecycle();
    this.sceneLifecycleActive = true;
    this.sceneGeneration += 1;
    const sceneGeneration = this.sceneGeneration;
    this.resetBattleRuntime();
    this.state = this.createInitialState(data);
    this.effects.markAnimationTurnSeen(this.state.turn);
    this.soloChallenge = isTrainerBattleSceneData(data) && data.soloChallenge === true;
    this.persistWorldPositionOnReturn = !isRecord(data) || data.persistWorldPosition !== false;
    this.authoritative.begin(isAuthoritativeBattleSceneData(data) ? data : null);
    this.effects.showStateWithoutAnimation();

    const unsubscribers = this.authoritative.projection
      ? this.authoritative.bindRoom()
      : this.bindCompetitiveAssignmentPreemption();
    // Subscribing replays recent room events, which can already restart or leave this battle.
    if (!this.isSceneLifecycleCurrent(sceneGeneration)) {
      unsubscribers.forEach(unsubscribe => unsubscribe());
      return;
    }
    this.authoritative.holdSubscriptions(unsubscribers);
    if (this.deferredState) this.setBattleState(this.deferredState);
    // The entrance opens on the latest replayed state; only later turns are animated.
    this.effects.showStateWithoutAnimation();

    this.setBattleUiSceneMarker(true);
    this.battleUiStore.setActionHandler(
      function callback(this: BattleController, action: MobileBattleUiAction): void {
        return this.handleBattleUiAction(action);
      }.bind(this),
    );
    this.render();
    playWildBattleBgm();
    if (this.authoritative.projection?.status === "completed") {
      this.stage.finishEntrance();
      this.previousMessage = this.getBattleStatusCopy().preparing;
      this.effects.playEntryThrow();
      this.render();
    } else {
      this.stage.playEntrance();
    }
    this.scheduleBattleMessageAutoAdvance();
  }

  /** Runs before the new state exists, so it must not read `state` or `authoritative.projection`. */
  private resetBattleRuntime(): void {
    this.presentationDirty = false;
    // A retained MediaQueryList keeps `matches` current without re-parsing the query per frame.
    this.reducedMotionQuery =
      this.ownerDocument.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)") ?? null;
    this.mobileShellDetected = false;
    this.battleStatusCopy = null;
    this.competitivePreemptionQueued = false;
    this.authoritative.reset();
    this.settlement.reset();
    this.selectedCommandIndex = 0;
    this.selectedMoveBySlot.clear();
    this.selectedReplacementIndex = 0;
    this.selectedPartySlotIndex = 0;
    this.returningToWorld = false;
    this.stage.reset();
    this.effects.resetEffectSequence();
    this.previousMessage = null;
    this.deferredState = null;
    this.heldGrowth = {};
    this.pendingEvolutionTransitions = [];
    this.moveLearning.reset();
    this.lastAccessibleStatus = "";
    this.cryTracker.reset();
  }

  update(): void {
    if (this.moveLearning.updateDeadline()) return;
    if (this.preemptLocalBattleForTournament(Date.now())) return;
    if (this.usesMobileShell() && hasPokeLoungeMobileFullscreenScene(this.ownerDocument)) {
      this.keyboard.clearPresses();
      resetVirtualGamepad();
      return;
    }

    if (this.isAnimationPlaying()) {
      this.keyboard.clearPresses();
      resetVirtualGamepad();
      return;
    }

    if (this.authoritative.hasShownResultLongEnough()) {
      if (
        this.authoritative.leavesResultForSpectating &&
        this.state.phase === "ended" &&
        this.state.messageQueue.length > 1
      ) {
        this.advanceBattleMessage();
        return;
      }
      if (this.authoritative.restartForPendingAssignment()) return;
      if (this.authoritative.resultReturnPending) {
        this.confirmSelection();
        return;
      }
    }

    if (consumeVirtualGamepadPress("help") || this.keyboard.consume("KeyH")) {
      playBattleConfirmSound();
      this.toggleShortcutGuide();
      return;
    }

    if (this.shortcutGuideOpen) {
      if (
        this.consumeKeyboardConfirm() ||
        consumeVirtualGamepadPress("confirm") ||
        consumeVirtualGamepadPress("back") ||
        this.keyboard.consume("KeyX", "Backspace")
      ) {
        playBattleCancelSound();
        this.closeShortcutGuide();
      }

      return;
    }

    const forcedRequest = this.getCurrentActionRequest();
    if (
      !this.shortcutGuideOpen &&
      !this.authoritative.inputPending &&
      !this.authoritative.spectating &&
      this.state.phase === "command" &&
      this.state.messageQueue.length === 0 &&
      forcedRequest &&
      isGen4ActionLegal(forcedRequest, { kind: "continue" })
    ) {
      if (this.authoritative.projection) {
        if (this.authoritative.connectionStatus === "online")
          this.authoritative.submitAction({ kind: "continue" });
      } else this.setBattleState(chooseBattleCommand(this.state, "fight"));
      return;
    }
    if (
      this.keyboard.consume("KeyI") &&
      this.state.phase === "command" &&
      this.state.messageQueue.length === 0
    ) {
      playBattleConfirmSound();
      if (this.authoritative.projection)
        this.setBattleState({
          ...this.state,
          messageQueue: [BALL_WILD_ONLY_MESSAGE],
        });
      else this.setBattleState(this.throwPokeball());
      return;
    }

    if (this.consumeKeyboardConfirm() || consumeVirtualGamepadPress("confirm")) {
      playBattleConfirmSound();
      if (this.asksBeforeRunning()) {
        this.runRequestCount += 1;
        this.render();
        return;
      }
      this.confirmSelection();
    }

    if (consumeVirtualGamepadPress("back") || this.keyboard.consume("KeyX", "Backspace")) {
      this.goBack();
    }

    if (this.state.phase === "command") {
      this.updateCommandSelection();
    }

    if (this.state.phase === "move-select") {
      this.updateMoveSelection();
    }

    if (this.state.phase === "move-replace-select") {
      this.updateMoveSelection();
    }

    if (this.state.phase === "party-select") {
      this.updatePartySelection();
    }
  }

  private consumeKeyboardConfirm(): boolean {
    return this.keyboard.consume(...BATTLE_CONFIRM_KEY_CODES);
  }

  private setBattleUiSceneMarker(active: boolean): void {
    setBattleSceneMarker(this.options.parent, active);
  }

  /** The shell wraps the game for its whole life, so a positive lookup is kept for the scene. */
  private usesMobileShell(): boolean {
    if (!this.mobileShellDetected)
      this.mobileShellDetected = usesPokeLoungeMobileShell(this.ownerDocument);
    return this.mobileShellDetected;
  }

  private prefersReducedMotion(): boolean {
    return this.reducedMotionQuery?.matches ?? false;
  }

  /** A tap on "run" is confirmed by the on-screen deck, so a key must not skip that question. */
  private asksBeforeRunning(): boolean {
    if (
      this.state.phase !== "command" ||
      this.state.messageQueue.length > 0 ||
      this.authoritative.projection ||
      COMMANDS[this.selectedCommandIndex]?.command !== "run"
    )
      return false;
    const deck = this.ownerDocument.querySelector("[data-poke-lounge-battle-dock]");
    return Boolean(deck?.getClientRects().length);
  }

  private usesMobileBattleDeck(): boolean {
    return this.options.parent.closest("[data-poke-lounge-mobile-shell='true']") !== null;
  }

  public handleBattleUiAction(action: MobileBattleUiAction): void {
    if (this.preemptLocalBattleForTournament(Date.now())) return;
    if (this.isAnimationPlaying()) {
      return;
    }

    if (action.type === "toggle-help") {
      playBattleConfirmSound();
      this.toggleShortcutGuide();
      return;
    }

    if (this.shortcutGuideOpen) return;
    if (action.type === "go-back") {
      this.goBack();
      return;
    }
    if (this.authoritative.inputPending) return;

    if (action.type === "confirm-message") {
      if (this.state.messageQueue.length > 0) {
        playBattleConfirmSound();
        this.confirmSelection();
      }
      return;
    }

    if (this.state.messageQueue.length > 0) {
      return;
    }

    if (action.type === "select-command" && this.state.phase === "command") {
      if (!COMMANDS[action.index]) {
        return;
      }

      if (COMMANDS[action.index].command === "bag" && this.state.battleKind !== "wild") return;
      this.selectedCommandIndex = action.index;
      playBattleConfirmSound();
      this.confirmSelection();
      return;
    }

    if (action.type === "select-move" && this.state.phase === "move-select") {
      const move = this.state.player.pokemon.moves[action.index];
      if (!move || this.isMoveUnavailable(move)) {
        return;
      }

      this.selectedMoveBySlot.set(this.state.player.activePartySlotIndex, action.index);
      playBattleConfirmSound();
      this.confirmSelection();
      return;
    }

    if (
      action.type === "select-move-replacement" &&
      this.state.phase === "move-replace-select" &&
      !this.moveLearning.isConfirming &&
      Number.isInteger(action.index) &&
      this.getMoveSelectionPokemon().moves[action.index]
    ) {
      this.selectedReplacementIndex = action.index;
      playBattleConfirmSound();
      this.confirmSelection();
      return;
    }

    if (
      action.type === "confirm-move-replacement" &&
      this.state.phase === "move-replace-select" &&
      this.moveLearning.confirmation
    ) {
      playBattleConfirmSound();
      this.moveLearning.confirmMoveReplacement();
      return;
    }

    if (action.type === "confirm-move-skip" && this.moveLearning.skipChoice) {
      playBattleConfirmSound();
      this.moveLearning.skipMoveReplacement();
      return;
    }
    if (action.type === "select-party" && this.state.phase === "party-select") {
      const slot = this.getBattlePartySlotViews()[action.index];
      if (!slot || !slot.canSwitch) {
        playBattleCancelSound();
        this.render();
        return;
      }

      this.selectedPartySlotIndex = action.index;
      playBattleConfirmSound();
      this.confirmSelection();
      return;
    }
  }

  private publishBattleUiState(): void {
    if (!this.battleUiStore) {
      return;
    }

    // "bag-select"는 여기 오지 않는다. 이 단계에 들어가는 곳은 throwPokeball뿐이고, 상태를 넘기기
    // 전에 명령 선택으로 되돌린다.
    const phase = this.state.phase;
    if (
      phase !== "intro" &&
      phase !== "command" &&
      phase !== "move-select" &&
      phase !== "move-replace-select" &&
      phase !== "party-select" &&
      phase !== "resolving" &&
      phase !== "ended"
    ) {
      return;
    }

    const pendingMoveLearning = this.moveLearning.currentPending;
    const selectedMoveIndex =
      phase === "move-replace-select" ? this.selectedReplacementIndex : this.selectedMoveIndex;
    const state: MobileBattleUiState = {
      selectionKey: [
        this.sceneGeneration,
        this.authoritative.projection?.matchId ?? "local",
        this.authoritative.projection?.currentTurn ?? this.state.turn,
        this.state.player.activePartySlotIndex,
        phase,
      ].join(":"),
      turnEndsAtMs:
        this.authoritative.projection?.status !== "completed"
          ? (this.authoritative.projection?.turnEndsAtMs ?? null)
          : null,
      // Effects, faints, send-outs and HP drains all end with a render, which publishes this again;
      // a hit ends before its HP drain.
      canSubmitAction:
        !this.effects.isPlaying() &&
        this.state.messageQueue.length === 0 &&
        !this.authoritative.inputPending &&
        (!this.authoritative.projection || this.authoritative.connectionStatus === "online"),
      phase,
      message: this.getVisibleBattleMessage(),
      isHelpOpen: this.shortcutGuideOpen,
      learnedMove: this.getVisibleLearnedMove(),
      requiresConfirmation:
        Boolean(this.getVisibleLearnedMove()) ||
        this.state.messageQueue[0] === BATTLE_END_CONFIRM_MESSAGE ||
        // The turn that decides the match is still playing; its messages cannot be confirmed yet.
        (this.authoritative.projection?.status === "completed" && !this.effects.isPlaying()),
      unseenResultRound:
        this.effects.isPlaying() || this.deferredState !== null
          ? this.authoritative.unseenResultRound
          : null,
      spectating: this.authoritative.spectating,
      isAuthoritative: Boolean(this.authoritative.projection),
      canCapture: this.state.battleKind === "wild" && !this.authoritative.projection,
      isInputLocked:
        this.isAnimationPlaying() || this.authoritative.inputPending || this.shortcutGuideOpen,
      canGoBack: this.canGoBack(),
      isForcedPartySwitch: isForcedPartySwitch(this.state),
      runRequestCount: this.runRequestCount,
      commands: COMMANDS.map(
        function mapItem(
          this: BattleController,
          command: { label: (typeof BATTLE_COMMAND_LABELS)[number]; command: BattleCommand },
          index: number,
        ): { id: BattleCommand; selected: boolean } {
          return {
            id: command.command,
            selected: index === this.selectedCommandIndex,
          };
        }.bind(this),
      ),
      moves: this.getMoveSelectionPokemon().moves.map(
        function mapItem(
          this: BattleController,
          move: BattleMove,
          index: number,
        ): {
          id: number;
          index: number;
          name: string;
          pp: number;
          maxPp: number;
          type: string;
          power: number;
          accuracy: number;
          category: BattleMove["category"];
          effectCode: number;
          effectChance: number;
          effectNotice: string | null;
          selected: boolean;
          disabled: boolean;
        } {
          return {
            id: move.id,
            index,
            name: move.name,
            pp: move.pp,
            maxPp: move.maxPp,
            // The locked engine names no type for a move copied in battle, only its number.
            type: move.type || getGen4TypeName(move.typeId ?? 0),
            power: move.power,
            accuracy: move.accuracy,
            category: move.category,
            effectCode: move.effectCode,
            effectChance: move.effectChance ?? 0,
            effectNotice:
              move.competitiveEffectSupport === "unsupported-primary"
                ? EFFECT_UNSUPPORTED_LABEL
                : move.competitiveEffectSupport === "unsupported-secondary"
                  ? SECONDARY_EFFECT_UNSUPPORTED_LABEL
                  : null,
            selected: index === selectedMoveIndex,
            disabled:
              phase === "move-select"
                ? this.isMoveUnavailable(move)
                : isMobileBattleMoveDisabled(phase, move.pp),
          };
        }.bind(this),
      ),
      party: this.getBattlePartySlotViews().map(function mapItem(slot) {
        return {
          slotIndex: slot.slotIndex,
          gender: slot.pokemon?.gender,
          name: slot.pokemon?.name ?? "-",
          level: slot.pokemon?.level ?? 0,
          currentHp: slot.pokemon?.currentHp ?? 0,
          maxHp: slot.pokemon?.maxHp ?? 0,
          status: slot.pokemon?.status ?? null,
          selected: slot.isSelected,
          isCurrent: slot.isCurrent,
          isFainted: slot.isFainted,
          isEmpty: slot.isEmpty,
          canSwitch: slot.canSwitch,
          sprite: slot.pokemon?.frontSprite ?? null,
        };
      }),
      moveReplacement: pendingMoveLearning
        ? {
            remainingSeconds: this.moveLearning.remainingSeconds ?? undefined,
            pokemonName: pendingMoveLearning.pokemonName,
            newMoveId: pendingMoveLearning.newMove.id,
            newMoveName: pendingMoveLearning.newMove.name,
            confirmationIndex: this.moveLearning.confirmation?.index ?? null,
            skipChoice: this.moveLearning.skipChoice,
            newMovePp: pendingMoveLearning.newMove.pp,
            newMoveMaxPp: pendingMoveLearning.newMove.maxPp,
            newMoveType: pendingMoveLearning.newMove.type,
          }
        : null,
    };

    this.presentationDirty = false;
    this.battleUiStore.publish({
      controls: state,
      presentation: this.createBattlePresentationState(),
    });
  }

  private publishBattlePresentationState(): void {
    this.presentationDirty = false;
    this.battleUiStore.publishPresentation(this.createBattlePresentationState());
  }

  /**
   * Called from animation ticks. Several tweens step in one frame (effect, HP, hit), so the
   * presentation is rebuilt once after all of them instead of once per tween. State
   * transitions keep publishing synchronously through render().
   */
  private markBattlePresentationDirty(): void {
    if (this.presentationDirty) return;
    this.presentationDirty = true;
    const generation = this.sceneGeneration;
    scheduleRuntimeFrameEnd(() => {
      if (!this.presentationDirty || !this.isSceneLifecycleCurrent(generation)) return;
      this.publishBattlePresentationState();
    });
  }

  private createBattlePresentationState(): BattlePresentationState {
    const visiblePlayer = this.getPresentedPokemon("player");
    const visibleOpponent = this.getPresentedPokemon("opponent");
    const entranceProgress = clampUnit(this.stage.entranceProgress);
    const entranceOffset = Math.round((1 - entranceProgress) * 18);
    const entranceAlpha = 0.35 + entranceProgress * 0.65;
    const playerHit = this.effects.getHitRenderEffect("player");
    const opponentHit = this.effects.getHitRenderEffect("opponent");
    const captureOpponent = this.stage.getCaptureOpponentRenderEffect();
    const playerForm = getBattlerFormSprite(
      "player",
      visiblePlayer.backSprite,
      this.effects.getShownForm("player"),
    );
    const opponentForm = getBattlerFormSprite(
      "opponent",
      visibleOpponent.frontSprite,
      this.effects.getShownForm("opponent"),
    );
    const playerBox = getVisibleBoundsAlignedBattleSpriteRenderBox(
      BATTLE_LAYOUT.playerSprite,
      playerForm.bounds,
    );
    const opponentBox = getVisibleBoundsAlignedBattleSpriteRenderBox(
      BATTLE_LAYOUT.opponentSprite,
      opponentForm.bounds,
    );
    const evolution = this.createBattleEvolutionPresentation();
    const activeEffect = this.effects.getActiveEffect();

    const presentation: BattlePresentationState = {
      opponentParty: createOpponentPartySummary({
        battleKind: this.state.battleKind,
        opponent: this.state.opponent,
        visibleSlotIndex: this.getVisibleBattleSlot("opponent"),
        displayedHp: this.effects.getDisplayedHp("opponent"),
        displayedStatus: this.effects.getDisplayedStatus("opponent"),
      }),
      effect: activeEffect ? { ...activeEffect } : null,
      effectStartedCount: this.effects.getEffectStartedCount(),
      authoritative: {
        connectionStatus: this.authoritative.connectionStatus,
        inputPending: this.authoritative.inputPending,
        spectating: this.authoritative.spectating,
      },
      battleKind: this.state.battleKind,
      blackout: getBattleBlackoutAlpha(this.stage.blackoutProgress, this.prefersReducedMotion()),
      capture: this.stage.createCapturePresentation(opponentBox),
      entrance: { active: this.stage.entrancePlaying, progress: entranceProgress },
      evolution,
      help: { inputMode: this.getShortcutGuideInputMode(), open: this.shortcutGuideOpen },
      message: this.getVisibleBattleMessage(),
      opponent: {
        currentHp: visibleOpponent.currentHp,
        faint: this.effects.getFaintFrame("opponent"),
        healing: this.effects.isHealing("opponent"),
        activeSlotIndex: this.getVisibleBattleSlot("opponent"),
        displayName:
          this.state.battleKind === "wild"
            ? this.state.opponent.displayName
            : resolvePlayerDisplayName(
                this.gameStateStore.getState(),
                this.state.opponent.playerId,
                this.state.opponent.displayName,
              ),
        displayedHp: this.effects.getDisplayedHp("opponent"),
        level: visibleOpponent.level,
        maxHp: visibleOpponent.maxHp,
        gender: visibleOpponent.gender,
        name: visibleOpponent.name,
        sprite: this.createBattleSpritePresentation({
          alpha: entranceAlpha * opponentHit.alpha * captureOpponent.alpha,
          height: opponentBox.height * captureOpponent.scale,
          sprite: opponentForm.sprite,
          width: opponentBox.width * captureOpponent.scale,
          x: opponentBox.x + entranceOffset + opponentHit.offsetX,
          y: opponentBox.y,
        }),
        ownSprite: visibleOpponent.frontSprite,
        status: this.effects.getDisplayedStatus("opponent"),
      },
      phase: this.state.phase,
      player: {
        experience: getBattleExperienceProgress(visiblePlayer),
        faint: this.effects.getFaintFrame("player"),
        activeSlotIndex: this.getVisibleBattleSlot("player"),
        healing: this.effects.isHealing("player"),
        currentHp: visiblePlayer.currentHp,
        displayName: this.authoritative.projection
          ? resolvePlayerDisplayName(
              this.gameStateStore.getState(),
              this.authoritative.spectating
                ? this.state.player.playerId
                : (this.authoritative.ownPlayerId ?? this.state.player.playerId),
              this.authoritative.spectating
                ? this.state.player.displayName
                : this.gameStateStore.getCurrentLocalPlayer().displayName,
            )
          : this.gameStateStore.getCurrentLocalPlayer().displayName,
        displayedHp: this.effects.getDisplayedHp("player"),
        level: visiblePlayer.level,
        maxHp: visiblePlayer.maxHp,
        gender: visiblePlayer.gender,
        name: visiblePlayer.name,
        sprite: this.createBattleSpritePresentation({
          alpha: entranceAlpha * playerHit.alpha,
          height: playerBox.height,
          sprite: playerForm.sprite,
          width: playerBox.width,
          x: playerBox.x - entranceOffset + playerHit.offsetX,
          y: playerBox.y,
        }),
        ownSprite: visiblePlayer.backSprite,
        status: this.effects.getDisplayedStatus("player"),
      },
    };
    applyBattleEffectMotion(
      presentation,
      activeEffect,
      this.prefersReducedMotion(),
      this.effects.getHiddenSides(),
    );
    return presentation;
  }

  private createBattleSpritePresentation({
    alpha,
    height,
    sprite,
    width,
    x,
    y,
    tint = null,
  }: Omit<BattleSpritePresentation, "tint"> & {
    tint?: BattleSpritePresentation["tint"];
  }): BattleSpritePresentation {
    return { alpha, height, sprite, tint, width, x, y };
  }

  private createBattleEvolutionPresentation(): BattlePresentationState["evolution"] {
    const evolution = this.stage.activeEvolution;
    if (!evolution) {
      return null;
    }

    return createEvolutionPresentation(
      evolution.fromPokemon.frontSprite,
      evolution.toPokemon.frontSprite,
      evolution.progress,
    );
  }

  private getShortcutGuideInputMode(): ShortcutGuideInputMode {
    return this.usesMobileShell() ? "touch" : "keyboard";
  }

  private createInitialState(data: unknown): BattleScreenState {
    if (isAuthoritativeBattleSceneData(data)) {
      return this.authoritative.createSceneState(
        data.projection,
        data.ownPlayerId,
        data.returnToWorld,
        undefined,
        data.spectating === true,
      );
    }

    if (isTrainerBattleSceneData(data)) {
      return {
        ...createPvpBattleState({
          roundIndex: data.roundIndex,
          matchIndex: data.matchIndex,
          matchId: data.matchId,
          player: data.player,
          opponent: data.opponent,
          personalRecords: this.runtimeAssets.json.get(
            "romPersonalData",
          ) as RomPersonalRecordCollection,
          moveRecords: this.runtimeAssets.json.get(
            "romRefinedBattleRecords",
          ) as RomRefinedMoveCollection,
        }),
        returnToWorld: data.returnToWorld,
      };
    }

    if (isWildBattleSceneData(data)) {
      const localPlayer = this.gameStateStore.getCurrentLocalPlayer();

      // The factory type lists room presets; its runtime accepts numeric league policies.
      const wildState = createWildBattleState({
        encounter: data.encounter,
        experienceMultiplier:
          (this.options.experiencePolicy?.experienceMultiplier as Parameters<
            typeof createWildBattleState
          >[0]["experienceMultiplier"]) ??
          getExperienceMultiplier(this.gameStateStore.getState().round.preparationDurationMs),
        sharePartyExperience:
          this.options.experiencePolicy?.sharePartyExperience ??
          sharesPartyExperience(this.gameStateStore.getState().round.preparationDurationMs),
        partyExperienceRatio:
          (this.options.experiencePolicy?.partyExperienceRatio as Parameters<
            typeof createWildBattleState
          >[0]["partyExperienceRatio"]) ??
          getPartyExperienceRatio(this.gameStateStore.getState().round.preparationDurationMs),
        playerPokemon:
          localPlayer.party.find(function findItem(slot) {
            return slot.slotIndex === localPlayer.activePartySlotIndex;
          })?.pokemon ?? undefined,
        playerParty: localPlayer.party,
        activePartySlotIndex: localPlayer.activePartySlotIndex,
        returnToWorld: data.returnToWorld,
        personalRecords: this.runtimeAssets.json.get(
          "romPersonalData",
        ) as RomPersonalRecordCollection,
        moveRecords: this.runtimeAssets.json.get(
          "romRefinedBattleRecords",
        ) as RomRefinedMoveCollection,
      });
      return {
        ...wildState,
        player: {
          ...wildState.player,
          // Battle messages name the trainer.
          displayName: localPlayer.displayName,
          // League saves use the account ID. Win progression and loss recovery compare it to the result.
          ...(this.options.persistResolvedWildBattles ? { playerId: localPlayer.playerId } : {}),
        },
      };
    }

    return createSampleBattleState();
  }

  private confirmSelection(): void {
    if (this.stage.entrancePlaying) {
      return;
    }

    const completedCompetitiveBattle = this.authoritative.visibleResultKey;
    if (completedCompetitiveBattle && this.state.phase === "ended" && this.state.returnToWorld) {
      if (this.state.messageQueue.length > 1) {
        this.advanceBattleMessage();
        return;
      }
      this.moveLearning.holdProgressionDeadline();
      this.authoritative.acknowledgeResult();
      this.returnToWorld(this.authoritative.spectating ? undefined : completedCompetitiveBattle);
      return;
    }

    if (this.authoritative.projection && this.authoritative.ownPlayerId) {
      this.confirmAuthoritativeSelection();
      return;
    }

    if (
      this.state.phase === "ended" &&
      this.state.returnToWorld &&
      this.state.messageQueue[0] === BATTLE_END_CONFIRM_MESSAGE
    ) {
      this.returnToWorld();
      return;
    }

    if (this.state.messageQueue.length > 0) {
      this.advanceBattleMessage();
      return;
    }

    if (this.state.phase === "ended" && this.state.returnToWorld) {
      this.returnToWorld();
      return;
    }

    if (this.state.phase === "command") {
      const command = COMMANDS[this.selectedCommandIndex]?.command ?? "fight";
      if (command === "bag") {
        // In a trainer battle the on-screen command is disabled (canCapture), so only keys and the
        // virtual gamepad get here: the ball is refused and throwPokeball returns to the commands.
        if (!this.authoritative.projection) this.setBattleState(this.throwPokeball());
        return;
      }
      const nextState = executeBattleChoice(
        this.state,
        { kind: "command", command },
        this.gameStateStore,
      ).state;

      if (command === "pokemon") {
        this.selectedPartySlotIndex = getFirstSwitchableBattlePartySlotIndex(
          this.state.player.party,
          this.state.player.activePartySlotIndex,
        );
      }

      this.setBattleState(nextState);
      return;
    }

    if (this.state.phase === "party-select") {
      const nextState = executeBattleChoice(
        this.state,
        { kind: "party", slotIndex: this.selectedPartySlotIndex },
        this.gameStateStore,
      ).state;
      this.setBattleState(nextState);
      return;
    }

    if (this.state.phase === "move-select") {
      this.setBattleState(
        executeBattleChoice(
          this.state,
          { kind: "move", moveIndex: this.selectedMoveIndex },
          this.gameStateStore,
        ).state,
      );
      return;
    }

    if (this.state.phase === "move-replace-select") {
      const { skipChoice } = this.moveLearning;
      if (skipChoice === "give-up") this.moveLearning.skipMoveReplacement();
      else if (skipChoice === "keep") this.moveLearning.cancelConfirmation();
      else this.moveLearning.confirmMoveReplacement();
    }
  }

  private confirmAuthoritativeSelection(): void {
    if (
      !this.authoritative.projection ||
      !this.authoritative.ownPlayerId ||
      this.authoritative.inputPending ||
      this.state.phase === "ended"
    ) {
      return;
    }

    if (this.state.messageQueue.length > 0) {
      this.state = { ...this.state, phase: "command", messageQueue: [] };
      this.render();
      return;
    }

    if (this.state.phase === "command") {
      const command = COMMANDS[this.selectedCommandIndex]?.command ?? "fight";
      if (command === "fight") {
        if (this.authoritative.submitAutomaticFight()) return;

        this.state = { ...this.state, phase: "move-select" };
        this.selectAvailableMove();
      } else if (command === "pokemon") {
        this.selectedPartySlotIndex = getFirstSwitchableBattlePartySlotIndex(
          this.state.player.party,
          this.state.player.activePartySlotIndex,
        );
        this.state = { ...this.state, phase: "party-select" };
      } else {
        this.setBattleState({
          ...this.state,
          messageQueue: [SERVER_BATTLE_UNAVAILABLE_MESSAGE],
        });
      }
      this.render();
      return;
    }

    if (this.state.phase === "move-select") {
      this.authoritative.submitMove(this.selectedMoveIndex);
      return;
    }

    if (this.state.phase === "party-select") {
      this.authoritative.submitAction({ kind: "switch", slotIndex: this.selectedPartySlotIndex });
    }
  }

  private leaveForNextRound(
    destination: NonNullable<BattleScreenState["returnToWorld"]>,
    sceneGeneration: number,
  ): void {
    this.competitivePreemptionQueued = true;
    this.settlement.settleResolvedWildBattleBeforePreemption();
    this.gameStateStore.healCurrentParty();
    this.state = {
      ...this.state,
      phase: "resolving",
      messageQueue: [this.getBattleStatusCopy().roundWaiting],
    };
    this.render();
    queueMicrotask(() => {
      if (!this.isSceneLifecycleCurrent(sceneGeneration)) return;

      this.options.onReturnToWorld({
        spawnPosition: {
          x: destination.x,
          y: destination.y,
          facing: destination.facing,
        },
      });
    });
  }

  private restartForCompetitiveAssignment(event: CompetitiveRoomProjectionEvent): void {
    if (!this.state.returnToWorld) return;
    this.restartWithAssignment(event);
  }

  private restartWithAssignment(event: CompetitiveRoomProjectionEvent): void {
    this.options.onRestart({
      battleKind: "authoritative",
      ownPlayerId: event.viewPlayerId ?? event.ownPlayerId,
      spectating: event.spectating === true,
      persistWorldPosition: this.persistWorldPositionOnReturn,
      projection: event.projection,
      returnToWorld: this.state.returnToWorld,
    });
  }

  private preemptLocalBattleForTournament(nowMs: number): boolean {
    if (
      !this.sceneLifecycleActive ||
      this.authoritative.projection ||
      this.state.tournamentMatchId ||
      !this.state.returnToWorld
    )
      return false;
    if (this.competitivePreemptionQueued) return true;
    const projection = this.gameStateStore.getState().tournament.serverProjection;
    // The store can still hold a finished room, so only this room's own end counts.
    if (
      projection?.roomStatus === "completed" &&
      projection.roomCode === this.multiplayerRoom?.roomId
    ) {
      // The game can end during exploration; the final standings are shown in the field.
      // Leaving first saves a wild battle that is already decided, such as a successful capture.
      // An open move choice is given up: no round is left to use the move in.
      this.messageAutoAdvanceTimer?.stop();
      this.messageAutoAdvanceTimer = null;
      this.leaveForNextRound(this.state.returnToWorld, this.sceneGeneration);
      return true;
    }
    const gathering = getTournamentGatheringContext(this.gameStateStore.getState(), nowMs);
    if (!gathering) return false;
    // Keep an already-decided capture; do not resolve new actions after the cutoff.
    this.settlement.settleResolvedWildBattleBeforePreemption();
    if (this.moveLearning.isTimed()) {
      const endsAt = this.gameStateStore.getState().tournament.serverProjection?.roomRound.endsAtMs;
      if (endsAt != null) this.moveLearning.limitTimer(endsAt + TOURNAMENT_PROGRESSION_DEADLINE_MS);
      if (this.moveLearning.currentPending && this.state.messageQueue.length > 0) {
        this.effects.cancelBattleEffects();
        this.pendingEvolutionTransitions = [];
        this.setBattleState({ ...this.state, phase: "move-replace-select", messageQueue: [] });
      }
      return false;
    }
    this.competitivePreemptionQueued = true;
    this.messageAutoAdvanceTimer?.stop();
    this.messageAutoAdvanceTimer = null;
    this.gameStateStore.healCurrentParty();
    const destination = getTournamentGatherPosition(gathering.ownPlayerId, gathering.playerIds);
    const generation = this.sceneGeneration;
    queueMicrotask(() => {
      if (!this.isSceneLifecycleCurrent(generation)) return;
      this.options.onReturnToWorld({ spawnPosition: destination });
    });
    return true;
  }

  private bindCompetitiveAssignmentPreemption(): RoomUnsubscribe[] {
    if (!this.multiplayerRoom) {
      return [];
    }

    return [
      this.multiplayerRoom.on(
        "TOURNAMENT_STATE",
        function handleEvent(this: BattleController, payload: TournamentStateRoomPayload): void {
          const result = this.gameStateStore.applyTournamentSnapshotFromRoom(payload, Date.now());
          if (result.ok) this.preemptLocalBattleForTournament(Date.now());
        }.bind(this),
      ),
      this.multiplayerRoom.on(
        "COMPETITIVE_ASSIGNMENT",
        function handleEvent(this: BattleController, event: CompetitiveRoomProjectionEvent): void {
          if (
            this.competitivePreemptionQueued ||
            !this.state.returnToWorld ||
            !isCompetitiveAssignmentForPlayer(event)
          ) {
            return;
          }

          this.competitivePreemptionQueued = true;
          this.settlement.settleResolvedWildBattleBeforePreemption();
          this.gameStateStore.healCurrentParty();
          const sceneGeneration = this.sceneGeneration;
          queueMicrotask(
            function runMicrotask(this: BattleController): void {
              if (!this.isSceneLifecycleCurrent(sceneGeneration)) return;

              this.restartWithAssignment(event);
            }.bind(this),
          );
        }.bind(this),
      ),
    ];
  }

  stop(): void {
    if (!this.sceneLifecycleActive) return;
    stopWildBattleBgm();
    this.cleanupSceneLifecycle();
    this.setBattleUiSceneMarker(false);
    dispatchPokeLoungeAccessibleStatus(this.ownerDocument, FIELD_EXPLORATION_STATUS);
  }

  isActive(): boolean {
    return this.sceneLifecycleActive;
  }

  private cleanupSceneLifecycle(): void {
    this.cryTracker.reset();
    this.moveLearning.cleanup();
    this.sceneLifecycleActive = false;
    this.presentationDirty = false;
    this.effects.cancelBattleEffects();
    this.authoritative.clearSubscriptions();
    this.messageAutoAdvanceTimer?.stop();
    this.messageAutoAdvanceTimer = null;
    this.battleUiStore.clear();
    this.shortcutGuideOpen = false;
    setShortcutGuideTouchControlsSuppressed(false);
    this.effects.cancelDisplayTweens();
    this.stage.stop();
    this.deferredState = null;
  }

  private isSceneLifecycleCurrent(sceneGeneration: number): boolean {
    return this.sceneLifecycleActive && this.sceneGeneration === sceneGeneration;
  }

  /**
   * An AI trainer sends out its next Pokémon about a second after a knockout or U-turn, before the
   * faint or the attack has been shown, and two of them choose again before a send-out has. Only
   * the newest state is kept, so watching a match cannot fall behind. Input stays locked until
   * it is applied.
   */
  private showAuthoritativeState(nextState: BattleScreenState): void {
    // An effect, a faint and a send-out all end in onEffectsSettled, which applies the deferred
    // state. A lone HP or hit animation does so only when a faint follows it, the one case where
    // hasUnshownFaint() is true for it.
    const replacesDuringEffect =
      this.effects.getActiveEffect() !== null &&
      BATTLE_HP_SIDES.some(
        side => nextState[side].activePartySlotIndex !== this.getVisibleBattleSlot(side),
      );
    if (
      this.sceneLifecycleActive &&
      (replacesDuringEffect || this.effects.hasUnshownFaint() || this.effects.hasUnshownSendOut())
    ) {
      this.deferredState = nextState;
      // The room can announce the result next; the controls must already tell it is not shown yet.
      this.publishBattleUiState();
      return;
    }
    this.setBattleState(nextState);
  }

  private setBattleState(
    nextState: BattleScreenState,
    options: { animateHpDecrease?: boolean; render?: boolean } = {},
  ): void {
    if (!this.sceneLifecycleActive) {
      return;
    }

    this.deferredState = null;
    const currentMessage = this.state.messageQueue[0];
    if (!currentMessage || !isSilentBattleMessage(currentMessage))
      this.previousMessage = currentMessage ?? null;
    const queuedEffects = this.effects.prepareStateChange(nextState);
    const nextCaptureAttempt = nextState.captureAttempt ?? null;
    const shouldPlayCaptureAnimation =
      nextCaptureAttempt !== null && nextCaptureAttempt !== this.state.captureAttempt;
    const nextEvolution = this.pendingEvolutionTransitions[0];
    const shouldPlayEvolutionAnimation =
      Boolean(nextEvolution) &&
      nextState.messageQueue[0] === formatRomEvolutionStartMessage(nextEvolution!.fromPokemon.name);
    const isEnteringForcedPartySwitch =
      isForcedPartySwitch(nextState) && !isForcedPartySwitch(this.state);

    if (isEnteringForcedPartySwitch) {
      this.selectedPartySlotIndex = getFirstSwitchableBattlePartySlotIndex(
        nextState.player.party,
        nextState.player.activePartySlotIndex,
      );
    }

    this.effects.setAuthoritativeHitTargets([]);
    if (this.authoritative.projection) {
      this.effects.setAuthoritativeHitTargets(getAuthoritativeHpLossTargets(this.state, nextState));
      for (const side of BATTLE_HP_SIDES) {
        const shownSlotIndex = this.getVisibleBattleSlot(side);
        // Server battles have no capture or evolution, so only the entrance can skip the queue.
        if (
          !this.stage.entrancePlaying &&
          queuedEffects.some(step => "sendOut" in step && step.sendOut.side === side)
        ) {
          this.effects.holdCombatant(side, {
            slotIndex: shownSlotIndex,
            pokemon: this.getVisibleBattlePokemon(side),
          });
        } else if (
          shownSlotIndex !== nextState[side].activePartySlotIndex ||
          this.state[side].activePartySlotIndex !== nextState[side].activePartySlotIndex ||
          this.state[side].pokemon.speciesId !== nextState[side].pokemon.speciesId
        ) {
          const previousPokemon = getPreviousCombatantPokemon(this.state, nextState, side);
          this.effects.showSwitchedCombatant(
            side,
            previousPokemon?.currentHp ?? nextState[side].pokemon.currentHp,
            // A status caught or a faint later in the turn shows with the attack that caused it.
            previousPokemon?.status ?? nextState[side].pokemon.status,
          );
        }
      }
    }
    if (!this.authoritative.projection) {
      for (const side of BATTLE_HP_SIDES)
        if (this.getVisibleBattleSlot(side) !== this.getVisibleBattleSlot(side, nextState)) {
          const snap = nextState.messageHpSnapshots?.[0];
          this.effects.showSwitchedCombatant(
            side,
            (side === "player" ? snap?.playerCurrentHp : snap?.opponentCurrentHp) ??
              nextState[side].pokemon.currentHp,
            (side === "player" ? snap?.playerStatus : snap?.opponentStatus) ??
              nextState[side].pokemon.status,
          );
        }
    }
    const previousSlotIndex = this.state.player.activePartySlotIndex;
    const previousPlayer = this.getShownPokemon("player");
    const applyingWildReward =
      Boolean(this.state.pendingExperienceReward) && !nextState.pendingExperienceReward;
    this.holdGrowth(nextState);
    this.state = nextState;
    // Only a settled switch counts; a sent, refused or cancelled one keeps the command. Roar can
    // bring the first Pokémon back in the same turn, which only the turn's own record shows: the
    // slots of its messages in a local battle, the send-outs in a server battle.
    const playerSlotIndex = nextState.player.activePartySlotIndex;
    if (
      playerSlotIndex !== previousSlotIndex ||
      queuedEffects.some(step => "sendOut" in step && step.sendOut.side === "player") ||
      nextState.messageHpSnapshots?.some(
        snapshot => (snapshot.playerPartySlotIndex ?? playerSlotIndex) !== playerSlotIndex,
      )
    )
      this.selectedCommandIndex = 0;
    if (nextState.phase === "move-select") this.selectAvailableMove();
    // A wild reward can increase HP without a level gain. Redraw both HP values together.
    const shownPlayer = this.getShownPokemon("player");
    const growthRevealed =
      playerSlotIndex === previousSlotIndex &&
      (shownPlayer.level > previousPlayer.level ||
        (applyingWildReward && shownPlayer.maxHp > previousPlayer.maxHp));
    this.settlement.saveResolvedLeagueWildBattle();
    if (shouldPlayCaptureAnimation) {
      this.stage.playCapture(nextCaptureAttempt);
    } else if (nextState.messageQueue[0] === BATTLE_END_CONFIRM_MESSAGE) {
      this.stage.fadeCapturedBall();
    }
    if (shouldPlayEvolutionAnimation && nextEvolution) {
      this.pendingEvolutionTransitions.shift();
      this.stage.playEvolution(nextEvolution.fromPokemon, nextEvolution.toPokemon);
      this.effects.clearForms();
    }
    if (isBlackoutMessage(nextState.messageQueue[0])) this.stage.playBlackout();
    // Not isAnimationPlaying(): a blackout and effects already playing do not hold these back.
    if (
      queuedEffects.length &&
      !this.stage.entrancePlaying &&
      !this.stage.capturePlaying &&
      !this.stage.evolutionPlaying
    ) {
      this.effects.playBattleEffects(queuedEffects);
    } else if (!this.effects.getActiveEffect()) {
      this.effects.syncDisplayedHpTargets({
        animateHpDecrease: options.animateHpDecrease ?? !growthRevealed,
      });
      this.effects.syncFieldPresence();
    }

    if (options.render ?? true) {
      this.render();
    }
    this.scheduleBattleMessageAutoAdvance();
  }

  /**
   * A finished battle's state already contains its rewards. In a server battle that is the state
   * the last attack is played on, and the opponent's growth is never shown.
   */
  private holdGrowth(nextState: BattleScreenState): void {
    if (!nextState.result) return;
    for (const side of BATTLE_HP_SIDES) {
      const { activePartySlotIndex: slotIndex, pokemon } = nextState[side];
      if (this.heldGrowth[side]?.slotIndex === slotIndex) continue;
      const before = getPreviousCombatantPokemon(this.state, nextState, side);
      if (!before) continue;
      if (
        before.level !== pokemon.level ||
        before.experience !== pokemon.experience ||
        (side === "player" && nextState.pendingExperienceReward && before.maxHp !== pokemon.maxHp)
      )
        this.heldGrowth[side] =
          side === "player"
            ? holdPlayerGrowth(this.state, nextState, before)
            : { slotIndex, before, laterNamesakes: { experience: 0, level: 0 } };
    }
  }

  private withHeldGrowth(
    side: "player" | "opponent",
    pokemon: BattlePokemon,
    slotIndex = this.state[side].activePartySlotIndex,
  ): BattlePokemon {
    const held = this.heldGrowth[side];
    if (!held || held.slotIndex !== slotIndex) return pokemon;
    const reported =
      side === "player" && !this.authoritative.spectating && !this.state.pendingExperienceReward;
    return getShownGrowth(held, pokemon, reported ? this.state.messageQueue : null);
  }

  private getPresentedPokemon(side: "player" | "opponent"): BattlePokemon {
    // Growth belongs to the Pokémon of the final state, not to the one it is about to replace.
    return (
      this.effects.getHeldCombatant(side)?.pokemon ??
      this.withHeldGrowth(side, this.getVisibleBattlePokemon(side), this.getVisibleBattleSlot(side))
    );
  }

  private getShownPokemon(side: "player" | "opponent"): BattlePokemon {
    return this.withHeldGrowth(side, this.state[side].pokemon);
  }

  private advanceBattleMessage(): void {
    const nextState = popBattleMessage(this.state);
    this.setBattleState(
      nextState.messageQueue[0] === BATTLE_END_CONFIRM_MESSAGE
        ? this.moveLearning.applyLevelUpMoveLearning(nextState)
        : nextState,
    );
  }

  private scheduleBattleMessageAutoAdvance(): void {
    this.messageAutoAdvanceTimer?.stop();
    this.messageAutoAdvanceTimer = null;

    if (
      (this.authoritative.projection &&
        (this.authoritative.inputPending ||
          this.state.phase === "resolving" ||
          this.state.phase === "ended")) ||
      this.state.messageQueue.length === 0 ||
      this.state.messageQueue[0] === BATTLE_END_CONFIRM_MESSAGE ||
      this.getVisibleLearnedMove() !== null
    ) {
      return;
    }

    const sceneGeneration = this.sceneGeneration;
    // The display time starts when the message's animation ends, not when the message appears.
    const held = this.isBattleMessageHeld();
    const delay = held
      ? BATTLE_MESSAGE_ANIMATION_POLL_MS
      : getBattleMessageDisplayMs(
          this.state.messageQueue[0],
          this.state.messageHpSnapshots?.[0]?.animation,
        );
    const timer = scheduleRuntimeTask(
      delay,
      function callback(this: BattleController): void {
        if (
          !this.isSceneLifecycleCurrent(sceneGeneration) ||
          this.messageAutoAdvanceTimer !== timer
        ) {
          return;
        }

        this.messageAutoAdvanceTimer = null;
        if (this.preemptLocalBattleForTournament(Date.now())) return;
        if (held || this.isBattleMessageHeld()) {
          this.scheduleBattleMessageAutoAdvance();
          return;
        }

        if (this.authoritative.projection) {
          this.setBattleState({ ...this.state, messageQueue: this.state.messageQueue.slice(1) });
        } else {
          this.advanceBattleMessage();
        }
      }.bind(this),
    );
    this.messageAutoAdvanceTimer = timer;
  }

  private isAnimationPlaying(): boolean {
    return this.stage.isPlaying() || this.effects.isPlaying();
  }

  private isBattleMessageHeld(): boolean {
    return (
      this.isAnimationPlaying() ||
      (this.usesMobileShell() && hasPokeLoungeMobileFullscreenScene(this.ownerDocument)) ||
      this.shortcutGuideOpen
    );
  }

  private returnToWorld(completedBattleKey?: CompetitiveBattleLaunchKey): void {
    const completedCompetitiveBattle = this.settlement.holdTournamentReturnKey(completedBattleKey);
    if (!this.state.returnToWorld || this.returningToWorld || this.competitivePreemptionQueued) {
      return;
    }

    this.returningToWorld = true;
    if (completedCompetitiveBattle) {
      this.authoritative.markResultTransitioned(completedCompetitiveBattle);
    }
    this.setBattleState(this.moveLearning.applyLevelUpMoveLearning(this.state), {
      animateHpDecrease: false,
      render: false,
    });

    if (this.state.phase === "move-replace-select") {
      this.returningToWorld = false;
      this.render();
      return;
    }

    const returnToWorld = this.state.returnToWorld;

    if (!returnToWorld) {
      return;
    }

    if (this.authoritative.spectating) {
      this.authoritative.clearSubscriptions();
      this.options.onReturnToWorld({
        spawnPosition: {
          x: returnToWorld.x,
          y: returnToWorld.y,
          facing: returnToWorld.facing,
        },
      });
      return;
    }

    const savedDestination = this.settlement.leaveSavedWildBattle();
    if (savedDestination) {
      this.options.onReturnToWorld({ spawnPosition: savedDestination });
      return;
    }

    const { x, y, facing } = this.settlement.settleOnReturn({
      completedCompetitiveBattle: Boolean(completedCompetitiveBattle),
      persistPosition: this.persistWorldPositionOnReturn,
      soloChallenge: this.soloChallenge,
    });
    const finish = () =>
      this.options.onReturnToWorld({
        spawnPosition: {
          x,
          y,
          facing,
        },
        ...(!this.soloChallenge &&
        this.state.battleKind === "trainer" &&
        this.state.tournamentMatchId &&
        this.state.result
          ? {
              tournamentResult: {
                matchId: this.state.tournamentMatchId,
                winnerPlayerId: this.state.result.winnerPlayerId,
                loserPlayerId: this.state.result.loserPlayerId,
                reason: this.state.result.reason,
              },
            }
          : {}),
        ...(completedCompetitiveBattle ? { completedCompetitiveBattle } : {}),
      });
    if (completedCompetitiveBattle && (this.state.result?.experienceGained ?? 0) > 0) {
      const { party, saved: save } = this.settlement.saveTournamentProgression(
        completedCompetitiveBattle,
      );
      const generation = this.sceneGeneration;
      void save
        .then(saved => {
          if (!this.isSceneLifecycleCurrent(generation)) return;
          this.settlement.persistTournamentReward(party, saved);
          finish();
        })
        .catch(() => {
          if (!this.isSceneLifecycleCurrent(generation)) return;
          this.returningToWorld = false;
          this.setBattleState({
            ...this.state,
            messageQueue: [GROWTH_SAVE_FAILED_MESSAGE, BATTLE_END_CONFIRM_MESSAGE],
          });
        });
      return;
    }
    const generation = this.sceneGeneration;
    const partySync =
      !completedCompetitiveBattle && this.moveLearning.needsWildPartySync
        ? this.settlement.synchronizeParty()
        : null;
    if (partySync) {
      void partySync
        .then(() => {
          if (!this.isSceneLifecycleCurrent(generation)) return;
          this.moveLearning.cleanup();
          finish();
        })
        .catch(() => {
          if (!this.isSceneLifecycleCurrent(generation)) return;
          this.returningToWorld = false;
          this.setBattleState({
            ...this.state,
            messageQueue: [PARTY_SAVE_FAILED_MESSAGE, BATTLE_END_CONFIRM_MESSAGE],
          });
        });
      return;
    }
    finish();
  }

  private getVisibleLearnedMove(): MoveLearningSummary | null {
    return this.moveLearning.getLearnedMove(this.state.messageQueue[0]);
  }
  private getMoveSelectionPokemon(): BattlePokemon {
    const pending =
      this.state.phase === "move-replace-select" ? this.moveLearning.currentPending : null;
    return (
      (pending
        ? this.state.player.party.find(function targetSlot(slot) {
            return slot.slotIndex === pending.slotIndex;
          })?.pokemon
        : null) ?? this.state.player.pokemon
    );
  }
  private canGoBack(): boolean {
    // Closing the local confirmation never skips a move or submits an action.
    if (this.moveLearning.isConfirming) return true;
    const { phase, messageQueue } = this.state;
    return (
      messageQueue.length === 0 &&
      !this.authoritative.inputPending &&
      !isForcedPartySwitch(this.state) &&
      (phase === "move-select" || phase === "move-replace-select" || phase === "party-select")
    );
  }

  private goBack(): void {
    if (!this.canGoBack()) return;
    playBattleCancelSound();
    if (this.moveLearning.isConfirming) {
      this.moveLearning.cancelConfirmation();
      return;
    }
    if (this.state.phase === "move-replace-select") {
      this.moveLearning.askMoveSkip();
      return;
    }
    this.setBattleState({ ...this.state, phase: "command" });
  }

  private updateCommandSelection(): void {
    const usesCommandPad = this.usesMobileBattleDeck();
    consumeDirectionPresses(this.keyboard, direction => {
      this.selectedCommandIndex = usesCommandPad
        ? moveBattlePadCommandSelection(
            COMMANDS.map(command => command.command),
            this.selectedCommandIndex,
            direction,
          )
        : moveGridSelection(this.selectedCommandIndex, COMMANDS.length - 1, direction);
      this.render();
    });
  }

  private get selectedMoveIndex(): number {
    return this.selectedMoveBySlot.get(this.state.player.activePartySlotIndex) ?? 0;
  }

  private selectAvailableMove(direction?: InputDirection): void {
    const index = getBattleMoveSelection(
      this.selectedMoveIndex,
      this.state.player.pokemon.moves.map(move => !this.isMoveUnavailable(move)),
      direction,
    );
    this.selectedMoveBySlot.set(this.state.player.activePartySlotIndex, index);
  }

  private updateMoveSelection(): void {
    if (this.moveLearning.confirmation || this.state.messageQueue.length > 0) return;
    if (this.moveLearning.skipChoice) {
      consumeDirectionPresses(this.keyboard, direction =>
        this.moveLearning.selectSkipChoice(getMoveSkipChoice(direction)),
      );
      return;
    }

    consumeDirectionPresses(this.keyboard, direction => {
      if (this.state.phase === "move-select") this.selectAvailableMove(direction);
      else {
        const maxMoveIndex = Math.max(0, this.getMoveSelectionPokemon().moves.length - 1);
        this.selectedReplacementIndex = moveGridSelection(
          this.selectedReplacementIndex,
          maxMoveIndex,
          direction,
        );
      }
      this.render();
    });
  }

  private updatePartySelection(): void {
    consumeDirectionPresses(this.keyboard, direction => this.movePartySelection(direction));
  }

  private movePartySelection(direction: InputDirection): void {
    const nextIndex = moveBattlePartySelection(this.selectedPartySlotIndex, direction);

    if (nextIndex === this.selectedPartySlotIndex) {
      return;
    }

    this.selectedPartySlotIndex = nextIndex;
    this.render();
  }

  private toggleShortcutGuide(): void {
    if (this.shortcutGuideOpen) {
      this.closeShortcutGuide();
      return;
    }

    this.openShortcutGuide();
  }

  private openShortcutGuide(): void {
    this.shortcutGuideOpen = true;
    if (!this.usesMobileBattleDeck()) {
      setShortcutGuideTouchControlsSuppressed(true);
    }
    this.render();
  }

  private closeShortcutGuide(): void {
    this.shortcutGuideOpen = false;
    setShortcutGuideTouchControlsSuppressed(false);
    this.render();
  }

  private render(): void {
    if (!this.sceneLifecycleActive) {
      return;
    }

    for (const side of ["opponent", "player"] as const) {
      const { slotIndex, pokemon } = this.effects.getHeldCombatant(side) ?? {
        slotIndex: this.state[side].activePartySlotIndex,
        pokemon: this.state[side].pokemon,
      };
      // A server battle's state can already hold the knockout that follows the send-out.
      const cries =
        canPokemonBattle(pokemon) ||
        (this.authoritative.projection !== null && this.effects.getDisplayedHp(side) > 0);
      this.cryTracker.update(
        side,
        `${slotIndex}:${pokemon.speciesId}`,
        cries ? pokemon.speciesId : null,
      );
    }
    this.publishBattleUiState();
    this.publishAccessibleStatus();
  }

  private publishAccessibleStatus(): void {
    const playerPokemon =
      this.effects.getHeldCombatant("player")?.pokemon ?? this.getShownPokemon("player");
    const opponentPokemon =
      this.effects.getHeldCombatant("opponent")?.pokemon ?? this.getShownPokemon("opponent");
    const gameState = this.gameStateStore.getState();
    const healthSummary = this.authoritative.spectating
      ? `관전 중. ${resolvePlayerDisplayName(gameState, this.state.player.playerId, this.state.player.displayName)}의 ${playerPokemon.name} HP ${playerPokemon.currentHp}/${playerPokemon.maxHp}. ${resolvePlayerDisplayName(gameState, this.state.opponent.playerId, this.state.opponent.displayName)}의 ${opponentPokemon.name} HP ${opponentPokemon.currentHp}/${opponentPokemon.maxHp}.`
      : `내 ${playerPokemon.name} HP ${playerPokemon.currentHp}/${playerPokemon.maxHp}. 상대 ${opponentPokemon.name} HP ${opponentPokemon.currentHp}/${opponentPokemon.maxHp}.`;
    const queuedMessage = this.getVisibleBattleMessage();
    let interactionSummary = queuedMessage ?? "";

    if (!queuedMessage && this.state.phase === "command") {
      interactionSummary = `전투 명령 ${COMMANDS[this.selectedCommandIndex]?.label ?? "싸운다"} 선택.`;
    } else if (!queuedMessage && this.state.phase === "move-select") {
      const move = playerPokemon.moves[this.selectedMoveIndex];
      interactionSummary = move
        ? `기술 ${move.name} 선택. PP ${move.pp}/${move.maxPp}.`
        : "사용할 기술을 선택하세요.";
    } else if (!queuedMessage && this.state.phase === "move-replace-select") {
      const pending = this.moveLearning.currentPending;
      const move = this.getMoveSelectionPokemon().moves[this.selectedReplacementIndex];
      interactionSummary = pending
        ? `${withObjectParticle(pending.newMove.name)} 배우기 위해 ${withObjectParticle(move?.name ?? "기존 기술")} 잊도록 선택했습니다.`
        : "기술 교체를 확인하는 중입니다.";
    } else if (!queuedMessage && this.state.phase === "party-select") {
      const pokemon = this.state.player.party.find(
        function findItem(this: BattleController, slot: BattlePartySlot): boolean {
          return slot.slotIndex === this.selectedPartySlotIndex;
        }.bind(this),
      )?.pokemon;
      const selectionSummary = pokemon
        ? `교체 대상 ${pokemon.name}, HP ${pokemon.currentHp}/${pokemon.maxHp}.`
        : "교체할 포켓몬을 선택하세요.";
      interactionSummary = isForcedPartySwitch(this.state)
        ? `싸우던 포켓몬이 쓰러져 반드시 교체해야 합니다. ${selectionSummary}`
        : selectionSummary;
    }

    const nextStatus = `${healthSummary} ${interactionSummary}`.trim();

    if (nextStatus === this.lastAccessibleStatus) {
      return;
    }

    this.lastAccessibleStatus = nextStatus;
    dispatchPokeLoungeAccessibleStatus(this.ownerDocument, nextStatus);
  }

  /**
   * Only the player switches in a wild battle. The name would not tell the sides apart when both
   * have the same species out.
   */
  private getVisibleBattleMessage(): string | null {
    const message = this.getUnwordedBattleMessage();
    const sentOutName =
      message !== null && this.state.battleKind === "wild" ? getSentOutPokemonName(message) : null;
    return sentOutName === null ? message : formatOwnSendOutMessage(sentOutName);
  }

  private getUnwordedBattleMessage(): string | null {
    if (this.authoritative.projection && this.stage.entrancePlaying) {
      return this.getBattleStatusCopy().preparing;
    }
    const faintMessage = this.effects.getFaintMessage();
    if (faintMessage) return faintMessage;
    const sendOutMessage = this.effects.getSendOutMessage();
    if (sendOutMessage) return sendOutMessage;
    const queuedMessage = this.state.messageQueue[0];
    if (
      this.effects.isFaintMessageWaiting() ||
      this.stage.blackoutPlaying ||
      (queuedMessage && isSilentBattleMessage(queuedMessage))
    )
      return this.previousMessage;

    const activeEffect = this.effects.getActiveEffect();
    if (this.authoritative.projection && activeEffect) {
      if (activeEffect.resultMessage) return activeEffect.resultMessage;
      const cue = activeEffect.cue;
      const { name } = this.getVisibleBattlePokemon(cue.source);
      if (cue.kind === "move") {
        return cue.effectMessage && isEffectMessageDue(activeEffect)
          ? cue.effectMessage
          : `${name}의 ${getRuntimeMoveName(cue.moveId)}!`;
      }
      if (cue.effectMessage) return cue.effectMessage;
      // BattleSceneEffects has already worded healing and lost turns, so only damage is left here.
      // A room does not send its cause; poison or a burn is the best guess, as it was before.
      if (cue.damage > 0) return formatDamageMessage(name, cue.status);
    }
    // A turn without a trace has no cue to wait for, but its HP still drains before the result.
    // Null is fine here: input is locked meanwhile, and each tween redraws when it ends.
    if (this.authoritative.projection && this.state.result && this.effects.isPlaying())
      return this.previousMessage;
    return formatBattleResultMessage(this.state, this.getCaptureDestination());
  }

  private getSendOutMessage(side: "player" | "opponent"): string {
    const { name } = this.getVisibleBattlePokemon(side);
    if (side === "player" && !this.authoritative.spectating) return formatOwnSendOutMessage(name);
    const trainerName = resolvePlayerDisplayName(
      this.gameStateStore.getState(),
      this.state[side].playerId,
      UNKNOWN_TRAINER_NAME,
    );
    return formatTrainerSendOutMessage(trainerName, name);
  }

  private getCaptureDestination(): CaptureDestination {
    // A saved result already counts the capture in the party, so use where it actually went.
    const saved = this.settlement.savedWildResult;
    if (saved) return saved.boxedPokemon ? "box" : "party";
    const { party } = this.gameStateStore.getCurrentLocalPlayer();
    return party.filter(slot => slot.pokemon).length < PLAYER_PARTY_SLOT_COUNT
      ? "party"
      : "box-on-confirm";
  }

  private getBattleStatusCopy() {
    // The locale comes from the route path, so the copy is only resolved again when it changes.
    const pathname = this.ownerDocument.location.pathname;
    if (this.battleStatusCopy?.pathname !== pathname) {
      this.battleStatusCopy = {
        pathname,
        copy: getPokeLoungeCopyForUrl(new URL(this.ownerDocument.location.href)).mobile,
      };
    }
    return this.battleStatusCopy.copy;
  }

  private getBattlePartySlotViews(): BattlePartySlotView[] {
    const views = createBattlePartySlotViews({
      activePartySlotIndex: this.state.player.activePartySlotIndex,
      party: this.state.player.party,
      selectedPartySlotIndex: this.selectedPartySlotIndex,
    });
    const request = this.getCurrentActionRequest();
    return views.map(view => ({
      ...view,
      canSwitch: request ? request.switchSlots.includes(view.slotIndex) : view.canSwitch,
    }));
  }

  private getVisibleBattleSlot(side: "player" | "opponent", state = this.state): number {
    const held = state === this.state ? this.effects.getHeldCombatant(side) : null;
    const snapshot = state.messageHpSnapshots?.[0];
    return (
      held?.slotIndex ??
      (side === "player" ? snapshot?.playerPartySlotIndex : snapshot?.opponentPartySlotIndex) ??
      state[side].activePartySlotIndex
    );
  }
  private getVisibleBattlePokemon(side: "player" | "opponent"): BattlePokemon {
    const { party, pokemon } = this.state[side];
    return (
      this.effects.getHeldCombatant(side)?.pokemon ??
      party.find(slot => slot.slotIndex === this.getVisibleBattleSlot(side))?.pokemon ??
      pokemon
    );
  }
  private getCurrentActionRequest() {
    return this.authoritative.projection && this.authoritative.ownPlayerId
      ? this.authoritative.projection.currentState.playersById[this.authoritative.ownPlayerId]
          ?.actionRequest
      : this.state.gen4Requests?.[0];
  }
  private isMoveUnavailable(move: BattleMove): boolean {
    return !isBattleMoveSelectable(move, this.getCurrentActionRequest());
  }
  private throwPokeball(): BattleScreenState {
    const bagState = chooseBattleCommand(this.state, "bag");
    const thrown = executeBattleChoice(
      bagState,
      { kind: "item", itemId: "pokeball" },
      this.gameStateStore,
    ).state;
    // 규칙이 거절한 투구는 메시지만 돌려준다. 가방 화면이 없으므로 "bag-select"를 화면에
    // 넘기지 않고 명령 선택으로 되돌린다.
    return thrown.phase === "bag-select" ? { ...thrown, phase: "command" } : thrown;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
