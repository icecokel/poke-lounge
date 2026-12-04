import { withObjectParticle, withTopicParticle } from "@poke-lounge/battle/battle-message-text";
import { recordClientBreadcrumb } from "@/lib/client-diagnostics";
import { executeBattleChoice } from "@/features/poke-lounge/application/battle/execute-battle-choice";
import {
  planPostBattleProgression,
  type PostBattleProgression,
} from "@/features/poke-lounge/application/battle/plan-battle-progression";
import {
  settleBattleToWorld,
  settleLeagueWildBattle,
  resolveLeagueWildMoveLearning,
  persistTournamentRewardParty,
} from "@/features/poke-lounge/application/battle/settle-battle";
import { createCompetitivePartySnapshot } from "../network/competitive-party-snapshot";
import { getPokemonIdentityKey } from "@/features/poke-lounge/domain/player/player-helpers";
import { materializeResolvedWildBattleReward } from "@/features/poke-lounge/application/battle/settle-interrupted-battle";
import { createOpponentPartySummary } from "@/features/poke-lounge/presentation/battle/opponent-party";
import { formatBattleResultMessage } from "@/features/poke-lounge/presentation/battle/result-message";
import { moveBattlePadCommandSelection } from "@/features/poke-lounge/presentation/battle/command-pad-model";
import { PLAYER_PARTY_SLOT_COUNT } from "@poke-lounge/battle/adventure/player/player-types";
import { BATTLE_MESSAGE_AUTO_ADVANCE_MS } from "@poke-lounge/battle/battle-presentation";
import {
  COMPETITIVE_STRUGGLE_MOVE_ID,
  STRUGGLE_MOVE_ID,
} from "@poke-lounge/battle/competitive-ruleset-config";
import { canUseGen4ItemOnMember } from "@poke-lounge/battle/gen4/engine";
import {
  getExperienceMultiplier,
  getPartyExperienceRatio,
  sharesPartyExperience,
} from "@poke-lounge/battle/round-settings";
import {
  BATTLE_ENTRANCE_TWEEN_MS,
  BATTLE_HIT_TWEEN_MS,
  BATTLE_HP_DECREASE_TWEEN_MS,
  TOURNAMENT_PROGRESSION_DEADLINE_MS,
} from "@poke-lounge/battle/timing";
import { getTournamentGatherPosition } from "@poke-lounge/battle/tournament-gathering";
import type {
  CompetitivePartyInput,
  NormalizedCompetitiveParty,
} from "@poke-lounge/battle/competitive-party";
import { getPokeLoungeCopyForUrl, type PokeLoungeCopy } from "../../../poke-lounge-copy";
import type { PokeLoungeRuntimeAssets } from "../assets/poke-lounge-runtime-assets";
import {
  canUseAuthoritativeStruggle,
  isLegalAuthoritativeAction,
  isWaitingForOpponentReplacement,
  toAuthoritativeBattleState,
} from "../battle/authoritative-battle-adapter";
import {
  getAuthoritativeHpLossTargets,
  getPreviousCombatantPokemon,
} from "../battle/authoritative-hp-feedback";
import {
  createBattleCryTracker,
  playBattleCancelSound,
  playBattleConfirmSound,
  playBattleHitSound,
  playPokemonFaintSound,
  playWildBattleBgm,
  stopWildBattleBgm,
} from "../battle/battle-audio";
import {
  BATTLE_BACKGROUND_ASSET_KEY,
  BATTLE_WINDOW_FRAME_ASSET_KEY,
  ROM_BATTLE_WINDOW_STYLE,
} from "../battle/battle-design";
import {
  createAuthoritativeEffectSequence,
  createLocalEffectSequence,
  type EffectHpTargets,
  type QueuedBattleEffect,
} from "../battle/battle-effect-sequence";
import { getBattleExperienceProgress } from "../battle/battle-experience";
import {
  BATTLE_LAYOUT,
  getBattleOptionIndexAtPoint,
  type BattleRect,
  type BattleSpriteBox,
} from "../battle/battle-layout";
import {
  BATTLE_END_CONFIRM_MESSAGE,
  canPokemonBattle,
  chooseBattleCommand,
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
  BattleCaptureAttempt,
  BattleCommand,
  BattleMove,
  BattlePartySlot,
  BattlePokemon,
  BattlePokemonStatus,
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
  resolveRomCaptureAnimationFrame,
  ROM_CAPTURE_ANIMATION_DURATION_MS,
} from "../battle/capture-presentation";
import {
  formatRomEvolutionStartMessage,
  resolveRomEvolutionAnimationFrame,
  ROM_EVOLUTION_ANIMATION_DURATION_MS,
} from "../battle/evolution-presentation";
import { formatReplacedMoveMessage, formatSkippedMoveMessage } from "../battle/level-up-moves";
import {
  getBattleEffectTiming,
  getEffectActorMotion,
  type ActiveBattleEffect,
} from "../battle/move-animation-model";
import { normalizePokemonEvolutionTable } from "../battle/pokemon-evolution";
import { createPvpBattleState } from "../battle/pvp-battle-factory";
import { getRomHitFrame, ROM_HIT_DURATION_MS } from "../battle/rom-hit-animation";
import {
  createWildBattleState,
  type RomPersonalRecordCollection,
  type RomRefinedMoveCollection,
} from "../battle/wild-battle-factory";
import { getRuntimeMoveName } from "../data/game-data-json";
import { CAPTURE_FAILURE_MESSAGE } from "../i18n/runtime-game-localization";
import { setShortcutGuideTouchControlsSuppressed } from "../input/mobile-touch-controls-visibility";
import { consumeVirtualGamepadPress, resetVirtualGamepad } from "../input/virtual-gamepad";
import type { RuntimeItemId } from "../items/runtime-items";
import { RUNTIME_ITEM_ROM_IDS } from "../items/runtime-items";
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
import {
  animateRuntimeValue,
  clampUnit,
  lerp,
  scheduleRuntimeFrameEnd,
  scheduleRuntimeTask,
  type RuntimeAnimation,
} from "../runtime-animation";
import type { RuntimeKeyboard } from "../runtime-input";
import { getDefaultGameStateStore } from "../state/default-game-state-store";
import {
  getInventoryItemById,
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
import {
  createMoveReplacementConfirmation,
  isMoveReplacementConfirmationCurrent,
  type MoveLearningSummary,
  type MoveReplacementConfirmation,
} from "../ui/move-learning-model";
import {
  dispatchPokeLoungeAccessibleStatus,
  dispatchPokeLoungeNotice,
} from "../ui/poke-lounge-ui-events";
import type { ShortcutGuideInputMode } from "../ui/shortcut-guide";
import { FIELD_MAP } from "../world/field-map";
import { getTournamentGatheringContext } from "../world/tournament-gathering";
import type { WildEncounterCandidate } from "../world/wild-encounters";
import type { CompetitiveBattleLaunchKey } from "./competitive-battle-launch";
import { isCompetitiveAssignmentForPlayer } from "./competitive-battle-launch";
export { isBattleParticipantDefeated } from "@/features/poke-lounge/domain/battle/party-defeat";

export const BATTLE_COMMAND_LABELS = ["싸운다", "몬스터볼", "포켓몬", "도망"] as const;
export const BATTLE_SPRITE_CROP = { x: 0, y: 0, ...BATTLE_POKEMON_FRAME_SIZE } as const;
export const BATTLE_SPRITE_SOURCE_SIZE = BATTLE_POKEMON_FRAME_SIZE;
export const BATTLE_SPRITE_VISIBLE_ALPHA_THRESHOLD = 8;
export const BATTLE_SCENE_BACKGROUND_KEY = BATTLE_BACKGROUND_ASSET_KEY;
export const BATTLE_SCENE_WINDOW_FRAME_KEY = BATTLE_WINDOW_FRAME_ASSET_KEY;
export const BATTLE_SCENE_WINDOW_STYLE = ROM_BATTLE_WINDOW_STYLE;
export const BATTLE_HP_PANEL_WINDOW_OPTIONS = { radius: 4, includeFrameMarker: false } as const;
export const BATTLE_CONFIRM_KEY_CODES = ["Enter", "Space", "KeyZ"] as const;
interface TournamentProgressionSave {
  party: CompetitivePartyInput;
  saved: Promise<NormalizedCompetitiveParty>;
}
// Leaves room for the save request to reach the server before its progression deadline.
const TOURNAMENT_PROGRESSION_SUBMIT_MARGIN_MS = 2_000;
interface PendingMoveLearning {
  slotIndex: number;
  pokemonName: string;
  newMove: BattleMove;
}

interface BattleEvolutionTransition {
  fromPokemon: BattlePokemon;
  toPokemon: BattlePokemon;
}

type AuthoritativeTerminalTransition = {
  key: CompetitiveBattleLaunchKey;
  status: "visible" | "acknowledged" | "transitioned";
};

const TOURNAMENT_RESULT_MIN_VISIBLE_MS = 3_000;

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

type BattleHpSide = "player" | "opponent";
type BattleDisplayedHp = Record<BattleHpSide, number>;
type BattleDisplayedStatus = Record<BattleHpSide, BattlePokemonStatus>;
const BATTLE_HP_SIDES = ["player", "opponent"] as const satisfies readonly BattleHpSide[];

interface BattleHitEffectState {
  progress: number;
  startedCount: number;
  tween: RuntimeAnimation | null;
}

type BattleHitEffects = Record<BattleHpSide, BattleHitEffectState>;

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

export function getCroppedBattleSpriteRenderBox(
  sprite: Pick<BattleSpriteBox, "x" | "y" | "width" | "height">,
): BattleRect {
  const displaySize = getCroppedBattleSpriteDisplaySize(sprite);

  return {
    x: sprite.x + (displaySize.width - sprite.width) / 2,
    y: sprite.y + (displaySize.height - sprite.height) / 2,
    width: displaySize.width,
    height: displaySize.height,
  };
}

export function getSingleFrameBattleSpriteRenderBox(
  sprite: Pick<BattleSpriteBox, "x" | "y" | "width" | "height">,
): BattleRect {
  return {
    x: sprite.x,
    y: sprite.y,
    width: sprite.width,
    height: sprite.height,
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

/** Moves both battlers with the running move or status effect. */
export function applyBattleEffectMotion(
  presentation: Pick<BattlePresentationState, "player" | "opponent">,
  effect: ActiveBattleEffect | null,
  reducedMotion: boolean,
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
    presentation[side].sprite = {
      ...sprite,
      effectOriginX: sprite.x,
      effectOriginY: sprite.y,
      x: sprite.x + motion.x,
      y: sprite.y + motion.y,
      width: sprite.width * motion.scale,
      height: sprite.height * motion.scale,
      alpha: sprite.alpha * motion.alpha,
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

export function formatBattleMoveMeta(move: BattleMove): string {
  if (move.competitiveEffectSupport === "unsupported-primary") {
    return "효과 미지원";
  }
  if (move.competitiveEffectSupport === "unsupported-secondary") {
    return "부가 효과 미지원";
  }
  return `PP ${move.pp}/${move.maxPp} ${move.type}`;
}

export const getBattleCommandIndexAtPoint = getBattleOptionIndexAtPoint;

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
  private selectedMoveIndex = 0;
  private selectedPartySlotIndex = 0;
  private shortcutGuideOpen = false;
  private returningToWorld = false;
  private localResultSettled = false;
  private savedWildSettlement: ReturnType<typeof settleLeagueWildBattle> | null = null;
  private savedWildProgression: PostBattleProgression | null = null;
  private displayedHp: BattleDisplayedHp = { player: 0, opponent: 0 };
  private displayedStatus: BattleDisplayedStatus = { player: "normal", opponent: "normal" };
  private readonly cryTracker = createBattleCryTracker();
  private readonly hpTweens: Partial<Record<BattleHpSide, RuntimeAnimation>> = {};
  private readonly statusCommitTweens: Partial<Record<BattleHpSide, RuntimeAnimation>> = {};
  private hitEffects: BattleHitEffects = createBattleHitEffects();
  private battleEntrancePlaying = false;
  private battleEntranceProgress = 1;
  private battleEntrancePlayed = false;
  private battleEntranceTween: RuntimeAnimation | null = null;
  private captureAnimationPlaying = false;
  private captureAnimationProgress = 1;
  private captureAnimationTween: RuntimeAnimation | null = null;
  private captureAnimationStartedCount = 0;
  private captureAnimationAttempt: BattleCaptureAttempt | null = null;
  private evolutionAnimationPlaying = false;
  private evolutionAnimationProgress = 1;
  private evolutionAnimationTween: RuntimeAnimation | null = null;
  private evolutionAnimationStartedCount = 0;
  private evolutionTransition: BattleEvolutionTransition | null = null;
  private pendingEvolutionTransitions: BattleEvolutionTransition[] = [];
  private activeBattleEffect: ActiveBattleEffect | null = null;
  private battleEffectTween: RuntimeAnimation | null = null;
  private pendingBattleEffects: QueuedBattleEffect[] = [];
  private battleEffectSequence = 0;
  private seenAnimationTurn = 0;
  private effectHpTargets: EffectHpTargets | null = null;
  private authoritativeHitTargets = new Set<BattleHpSide>();
  private hpAnimationTargets: Partial<Record<BattleHpSide, number>> = {};
  private hpAnimationStartedCount = 0;
  private hitAnimationStartedCount = 0;
  private fullRenderCount = 0;
  private animationFrameUpdateCount = 0;
  private pendingMoveLearnings: PendingMoveLearning[] = [];
  private moveLearningEndsAtMs: number | null = null;
  private moveLearningRemainingSeconds: number | null = null;
  private moveReplacementConfirmation: MoveReplacementConfirmation | null = null;
  private learnedMovesByMessage = new Map<string, MoveLearningSummary>();
  private levelUpMoveLearningApplied = false;
  private tournamentPreviousLevels = new Map<number, number>();
  private pendingTournamentReturnKey: CompetitiveBattleLaunchKey | undefined;
  private tournamentProgressionEndsAtMs: number | null = null;
  private tournamentProgressionSave: TournamentProgressionSave | null = null;
  private persistWorldPositionOnReturn = true;
  private authoritativeProjection: CompetitiveProjection | null = null;
  private authoritativeOwnPlayerId: string | null = null;
  private authoritativeSpectating = false;
  private authoritativeInputPending = false;
  private authoritativePendingCommandId: string | null = null;
  // A validated projection may arrive before CONNECTION_STATUS=online.
  private authoritativeRecoveryState: BattleScreenState | null = null;
  private authoritativeTerminalTransition: AuthoritativeTerminalTransition | null = null;
  private tournamentResultVisibleAtMs: number | null = null;
  private pendingCompetitiveAssignment: CompetitiveRoomProjectionEvent | null = null;
  private pendingTournamentResultReturn = false;
  private authoritativeConnectionStatus: RoomEvent["CONNECTION_STATUS"]["connectionStatus"] =
    "offline";
  private soloChallenge = false;
  private authoritativeUnsubscribers: RoomUnsubscribe[] = [];
  private competitivePreemptionQueued = false;
  private lastAccessibleStatus = "";
  private messageAutoAdvanceTimer: RuntimeAnimation | null = null;
  private sceneLifecycleActive = false;
  private sceneGeneration = 0;
  // Animation ticks only mark the presentation dirty; it is published once per frame.
  private presentationDirty = false;
  private reducedMotionQuery: MediaQueryList | null = null;
  private mobileShellDetected = false;
  private battleStatusCopy: { pathname: string; copy: PokeLoungeCopy["mobile"] } | null = null;

  private readonly battleUiStore: BattleUiStore;
  private readonly gameStateStore: GameStateStore;
  private readonly keyboard: RuntimeKeyboard;
  private readonly multiplayerRoom?: MultiplayerRoom;
  private readonly ownerDocument: Document;
  private readonly runtimeAssets: PokeLoungeRuntimeAssets;

  constructor(private readonly options: BattleControllerOptions) {
    this.battleUiStore = options.battleUiStore;
    this.gameStateStore = options.gameStateStore ?? getDefaultGameStateStore();
    this.keyboard = options.keyboard;
    this.multiplayerRoom = options.multiplayerRoom;
    this.ownerDocument = options.parent.ownerDocument;
    this.runtimeAssets = options.runtimeAssets;
  }

  start(data: unknown = {}): void {
    this.cleanupSceneLifecycle();
    this.sceneLifecycleActive = true;
    this.sceneGeneration += 1;
    this.presentationDirty = false;
    // A retained MediaQueryList keeps `matches` current without re-parsing the query per frame.
    this.reducedMotionQuery =
      this.ownerDocument.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)") ?? null;
    this.mobileShellDetected = false;
    this.battleStatusCopy = null;
    this.competitivePreemptionQueued = false;
    this.tournamentResultVisibleAtMs = null;
    this.pendingCompetitiveAssignment = null;
    this.pendingTournamentResultReturn = false;
    this.localResultSettled = false;
    this.savedWildSettlement = null;
    this.savedWildProgression = null;
    this.selectedCommandIndex = 0;
    this.selectedMoveIndex = 0;
    this.selectedPartySlotIndex = 0;
    this.state = this.createInitialState(data);
    this.seenAnimationTurn = this.state.turn;
    this.battleEffectSequence = 0;
    this.soloChallenge = isTrainerBattleSceneData(data) && data.soloChallenge === true;
    this.persistWorldPositionOnReturn = !isRecord(data) || data.persistWorldPosition !== false;
    if (isAuthoritativeBattleSceneData(data)) {
      this.authoritativeProjection = data.projection;
      this.authoritativeOwnPlayerId = data.ownPlayerId;
      this.authoritativeSpectating = data.spectating === true;
      this.authoritativeInputPending =
        data.projection.status !== "completed" &&
        (this.authoritativeSpectating ||
          isWaitingForOpponentReplacement(data.projection, data.ownPlayerId) ||
          data.projection.submittedPlayerIds.includes(data.ownPlayerId));
      this.authoritativeTerminalTransition =
        data.projection.status === "completed"
          ? {
              key: {
                matchId: data.projection.matchId,
                assignmentRevision: data.projection.assignmentRevision,
              },
              status: "visible",
            }
          : null;
      this.authoritativeConnectionStatus = "offline";
      this.bindAuthoritativeRoom();
    } else {
      this.authoritativeProjection = null;
      this.authoritativeOwnPlayerId = null;
      this.authoritativeSpectating = false;
      this.authoritativeInputPending = false;
      this.authoritativeTerminalTransition = null;
      this.authoritativeConnectionStatus = "offline";
      this.bindCompetitiveAssignmentPreemption();
    }
    this.returningToWorld = false;
    this.battleEntrancePlayed = false;
    this.hpAnimationStartedCount = 0;
    this.hitAnimationStartedCount = 0;
    this.fullRenderCount = 0;
    this.animationFrameUpdateCount = 0;
    this.captureAnimationStartedCount = 0;
    this.captureAnimationProgress = 1;
    this.captureAnimationPlaying = false;
    this.captureAnimationAttempt = null;
    this.captureAnimationTween?.stop();
    this.captureAnimationTween = null;
    this.evolutionAnimationStartedCount = 0;
    this.evolutionAnimationProgress = 1;
    this.evolutionAnimationPlaying = false;
    this.evolutionAnimationTween?.stop();
    this.evolutionAnimationTween = null;
    this.evolutionTransition = null;
    this.pendingEvolutionTransitions = [];
    this.pendingMoveLearnings = [];
    this.moveReplacementConfirmation = null;
    this.learnedMovesByMessage.clear();
    this.levelUpMoveLearningApplied = false;
    this.tournamentPreviousLevels.clear();
    this.pendingTournamentReturnKey = undefined;
    this.tournamentProgressionEndsAtMs = null;
    this.tournamentProgressionSave = null;
    this.lastAccessibleStatus = "";
    this.cancelHpTweens();
    this.cancelStatusCommitTweens();
    this.resetHitEffects();
    this.syncDisplayedHpToState();
    this.syncDisplayedStatusToState();
    this.setBattleUiSceneMarker(true);
    this.battleUiStore.setActionHandler(
      function callback(this: BattleController, action: MobileBattleUiAction): void {
        return this.handleBattleUiAction(action);
      }.bind(this),
    );
    this.cryTracker.reset();
    this.render();
    playWildBattleBgm();
    if (this.authoritativeProjection?.status === "completed") {
      this.finishBattleEntranceAnimation();
      this.render();
    } else {
      this.playBattleEntranceAnimation();
    }
    this.scheduleBattleMessageAutoAdvance();
  }

  update(): void {
    if (this.updateMoveLearningDeadline()) return;
    if (this.preemptLocalBattleForTournament(Date.now())) return;
    if (this.usesMobileShell() && hasPokeLoungeMobileFullscreenScene(this.ownerDocument)) {
      this.keyboard.clearPresses();
      resetVirtualGamepad();
      return;
    }

    if (this.battleEntrancePlaying) {
      this.keyboard.clearPresses();
      resetVirtualGamepad();
      return;
    }

    if (this.captureAnimationPlaying || this.evolutionAnimationPlaying) {
      this.keyboard.clearPresses();
      resetVirtualGamepad();
      return;
    }

    if (
      this.activeBattleEffect ||
      this.isHpAnimationPlaying() ||
      this.isHitAnimationPlaying() ||
      this.isStatusCommitPlaying()
    ) {
      this.keyboard.clearPresses();
      resetVirtualGamepad();
      return;
    }

    if (this.authoritativeTerminalTransition?.status === "visible") {
      this.tournamentResultVisibleAtMs ??= Date.now();
      if (Date.now() - this.tournamentResultVisibleAtMs >= TOURNAMENT_RESULT_MIN_VISIBLE_MS) {
        if (this.pendingCompetitiveAssignment) {
          this.restartForCompetitiveAssignment(this.pendingCompetitiveAssignment);
          return;
        }
        if (this.pendingTournamentResultReturn) {
          this.confirmSelection();
          return;
        }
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
      !this.authoritativeInputPending &&
      !this.authoritativeSpectating &&
      this.state.phase === "command" &&
      this.state.messageQueue.length === 0 &&
      (forcedRequest?.recharge || forcedRequest?.forcedMoveId != null)
    ) {
      if (this.authoritativeProjection) {
        if (this.authoritativeConnectionStatus === "online")
          this.submitAuthoritativeAction({ kind: "continue" });
      } else this.setBattleState(chooseBattleCommand(this.state, "fight"));
      return;
    }
    if (
      (this.keyboard.consume("KeyI") || consumeVirtualGamepadPress("bag")) &&
      this.state.phase === "command" &&
      this.state.messageQueue.length === 0
    ) {
      playBattleConfirmSound();
      if (this.authoritativeProjection || this.state.battleKind !== "wild")
        this.setBattleState({
          ...this.state,
          messageQueue: ["야생 포켓몬에게만 몬스터볼을 던질 수 있습니다."],
        });
      else this.setBattleState(this.throwPokeball());
      return;
    }

    if (this.consumeKeyboardConfirm() || consumeVirtualGamepadPress("confirm")) {
      playBattleConfirmSound();
      this.confirmSelection();
    }

    if (consumeVirtualGamepadPress("back") || this.keyboard.consume("KeyX", "Backspace")) {
      playBattleCancelSound();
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

  private usesMobileBattleDeck(): boolean {
    return this.options.parent.closest("[data-poke-lounge-mobile-shell='true']") !== null;
  }

  public handleBattleUiAction(action: MobileBattleUiAction): void {
    if (this.preemptLocalBattleForTournament(Date.now())) return;
    if (
      this.battleEntrancePlaying ||
      this.captureAnimationPlaying ||
      this.evolutionAnimationPlaying ||
      this.activeBattleEffect ||
      this.isHpAnimationPlaying() ||
      this.isHitAnimationPlaying() ||
      this.isStatusCommitPlaying()
    ) {
      return;
    }

    if (action.type === "toggle-help") {
      playBattleConfirmSound();
      this.toggleShortcutGuide();
      return;
    }

    if (this.authoritativeInputPending || this.shortcutGuideOpen) {
      return;
    }

    if (action.type === "confirm-message") {
      if (this.state.messageQueue.length > 0) {
        playBattleConfirmSound();
        this.confirmSelection();
      }
      return;
    }

    if (action.type === "go-back") {
      if (this.state.messageQueue.length === 0) {
        playBattleCancelSound();
        this.goBack();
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

      this.selectedMoveIndex = action.index;
      playBattleConfirmSound();
      this.confirmSelection();
      return;
    }

    if (
      action.type === "select-move-replacement" &&
      this.state.phase === "move-replace-select" &&
      !this.moveReplacementConfirmation &&
      Number.isInteger(action.index) &&
      this.getMoveSelectionPokemon().moves[action.index]
    ) {
      this.selectedMoveIndex = action.index;
      playBattleConfirmSound();
      this.confirmSelection();
      return;
    }

    if (
      action.type === "confirm-move-replacement" &&
      this.state.phase === "move-replace-select" &&
      this.moveReplacementConfirmation
    ) {
      playBattleConfirmSound();
      this.confirmMoveReplacement();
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

    const phase = this.state.phase;
    if (
      phase !== "intro" &&
      phase !== "command" &&
      phase !== "move-select" &&
      phase !== "move-replace-select" &&
      phase !== "party-select" &&
      phase !== "bag-select" &&
      phase !== "resolving" &&
      phase !== "ended"
    ) {
      return;
    }

    const pendingMoveLearning = this.getCurrentPendingMoveLearning();
    const state: MobileBattleUiState = {
      selectionKey: [
        this.sceneGeneration,
        this.authoritativeProjection?.matchId ?? "local",
        this.authoritativeProjection?.currentTurn ?? this.state.turn,
        this.state.player.activePartySlotIndex,
        phase,
      ].join(":"),
      turnEndsAtMs:
        this.authoritativeProjection?.status !== "completed"
          ? (this.authoritativeProjection?.turnEndsAtMs ?? null)
          : null,
      canSubmitAction:
        !this.activeBattleEffect &&
        this.state.messageQueue.length === 0 &&
        !this.authoritativeInputPending &&
        (!this.authoritativeProjection || this.authoritativeConnectionStatus === "online"),
      phase,
      message: this.getVisibleBattleMessage(),
      isHelpOpen: this.shortcutGuideOpen,
      learnedMove: this.getVisibleLearnedMove(),
      requiresConfirmation:
        Boolean(this.getVisibleLearnedMove()) ||
        this.state.messageQueue[0] === BATTLE_END_CONFIRM_MESSAGE ||
        this.authoritativeProjection?.status === "completed",
      spectating: this.authoritativeSpectating,
      isAuthoritative: Boolean(this.authoritativeProjection),
      canCapture: this.state.battleKind === "wild" && !this.authoritativeProjection,
      isInputLocked:
        this.battleEntrancePlaying ||
        this.captureAnimationPlaying ||
        this.evolutionAnimationPlaying ||
        Boolean(this.activeBattleEffect) ||
        this.isHpAnimationPlaying() ||
        this.isHitAnimationPlaying() ||
        this.isStatusCommitPlaying() ||
        this.authoritativeInputPending ||
        this.shortcutGuideOpen,
      itemTargetName: this.state.pendingBattleItemId
        ? (getInventoryItemById(this.state.pendingBattleItemId)?.displayName ?? null)
        : null,
      canGoBack:
        this.state.messageQueue.length === 0 &&
        !isForcedPartySwitch(this.state) &&
        (phase === "move-select" ||
          phase === "move-replace-select" ||
          phase === "party-select" ||
          phase === "bag-select"),
      isForcedPartySwitch: isForcedPartySwitch(this.state),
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
            type: move.type,
            power: move.power,
            accuracy: move.accuracy,
            category: move.category,
            effectCode: move.effectCode,
            effectChance: move.effectChance ?? 0,
            effectNotice:
              move.competitiveEffectSupport === "unsupported-primary"
                ? "효과 미지원"
                : move.competitiveEffectSupport === "unsupported-secondary"
                  ? "부가 효과 미지원"
                  : null,
            selected: index === this.selectedMoveIndex,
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
      // The ball is thrown straight from the command menu; the bag list is never opened.
      items: [],
      moveReplacement: pendingMoveLearning
        ? {
            remainingSeconds: this.moveLearningRemainingSeconds ?? undefined,
            pokemonName: pendingMoveLearning.pokemonName,
            newMoveId: pendingMoveLearning.newMove.id,
            newMoveName: pendingMoveLearning.newMove.name,
            confirmationIndex: this.moveReplacementConfirmation?.index ?? null,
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
    const visiblePlayer = this.getVisibleBattlePokemon("player");
    const visibleOpponent = this.getVisibleBattlePokemon("opponent");
    const entranceProgress = clampUnit(this.battleEntranceProgress);
    const entranceOffset = Math.round((1 - entranceProgress) * 18);
    const entranceAlpha = 0.35 + entranceProgress * 0.65;
    const playerHit = this.getHitRenderEffect("player");
    const opponentHit = this.getHitRenderEffect("opponent");
    const captureOpponent = this.getCaptureOpponentRenderEffect();
    const playerBox = getVisibleBoundsAlignedBattleSpriteRenderBox(
      BATTLE_LAYOUT.playerSprite,
      getBattlePokemonAlphaBounds(visiblePlayer.backSprite),
    );
    const opponentBox = getVisibleBoundsAlignedBattleSpriteRenderBox(
      BATTLE_LAYOUT.opponentSprite,
      getBattlePokemonAlphaBounds(visibleOpponent.frontSprite),
    );
    const evolution = this.createBattleEvolutionPresentation();

    const presentation: BattlePresentationState = {
      opponentParty: createOpponentPartySummary({
        battleKind: this.state.battleKind,
        opponent: this.state.opponent,
        visibleSlotIndex: this.getVisibleBattleSlot("opponent"),
        displayedHp: this.displayedHp.opponent,
        displayedStatus: this.displayedStatus.opponent,
      }),
      effect: this.activeBattleEffect ? { ...this.activeBattleEffect } : null,
      effectStartedCount: this.battleEffectSequence,
      authoritative: {
        connectionStatus: this.authoritativeConnectionStatus,
        inputPending: this.authoritativeInputPending,
        spectating: this.authoritativeSpectating,
      },
      battleKind: this.state.battleKind,
      capture: this.createBattleCapturePresentation(opponentBox),
      entrance: { active: this.battleEntrancePlaying, progress: entranceProgress },
      evolution,
      help: { inputMode: this.getShortcutGuideInputMode(), open: this.shortcutGuideOpen },
      message: this.getVisibleBattleMessage(),
      opponent: {
        currentHp: visibleOpponent.currentHp,
        healing: this.getDisplayedHpTarget("opponent") > this.displayedHp.opponent,
        activeSlotIndex: this.getVisibleBattleSlot("opponent"),
        displayName:
          this.state.battleKind === "wild"
            ? this.state.opponent.displayName
            : resolvePlayerDisplayName(
                this.gameStateStore.getState(),
                this.state.opponent.playerId,
                this.state.opponent.displayName,
              ),
        displayedHp: this.displayedHp.opponent,
        level: visibleOpponent.level,
        maxHp: visibleOpponent.maxHp,
        name: visibleOpponent.name,
        sprite: this.createBattleSpritePresentation({
          alpha: entranceAlpha * opponentHit.alpha * captureOpponent.alpha,
          height: opponentBox.height * captureOpponent.scale,
          sprite: visibleOpponent.frontSprite,
          width: opponentBox.width * captureOpponent.scale,
          x: opponentBox.x + entranceOffset + opponentHit.offsetX,
          y: opponentBox.y,
        }),
        status: this.displayedStatus.opponent,
      },
      phase: this.state.phase,
      player: {
        experience: getBattleExperienceProgress(visiblePlayer),
        activeSlotIndex: this.getVisibleBattleSlot("player"),
        healing: this.getDisplayedHpTarget("player") > this.displayedHp.player,
        currentHp: visiblePlayer.currentHp,
        displayName: this.authoritativeProjection
          ? resolvePlayerDisplayName(
              this.gameStateStore.getState(),
              this.authoritativeSpectating
                ? this.state.player.playerId
                : (this.authoritativeOwnPlayerId ?? this.state.player.playerId),
              this.authoritativeSpectating
                ? this.state.player.displayName
                : this.gameStateStore.getCurrentLocalPlayer().displayName,
            )
          : this.gameStateStore.getCurrentLocalPlayer().displayName,
        displayedHp: this.displayedHp.player,
        level: visiblePlayer.level,
        maxHp: visiblePlayer.maxHp,
        name: visiblePlayer.name,
        sprite: this.createBattleSpritePresentation({
          alpha: entranceAlpha * playerHit.alpha,
          height: playerBox.height,
          sprite: visiblePlayer.backSprite,
          width: playerBox.width,
          x: playerBox.x - entranceOffset + playerHit.offsetX,
          y: playerBox.y,
        }),
        status: this.displayedStatus.player,
      },
    };
    applyBattleEffectMotion(presentation, this.activeBattleEffect, this.prefersReducedMotion());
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

  private createBattleCapturePresentation(
    targetBox: BattleRect,
  ): BattlePresentationState["capture"] {
    const attempt = this.captureAnimationAttempt;
    if (!attempt) {
      return null;
    }

    const progress = clampUnit(this.captureAnimationProgress);
    if (!attempt.caught && progress >= 1) {
      return null;
    }

    const frame = resolveRomCaptureAnimationFrame(progress, attempt.shakes, attempt.caught);
    const start = { x: 70, y: 126 };
    const impact = { x: targetBox.x, y: targetBox.y - 2 };
    const landed = { x: targetBox.x, y: targetBox.y + 34 };
    let ballX = landed.x;
    let ballY = landed.y;

    if (frame.stage === "throw") {
      const throwProgress = 1 - (1 - frame.stageProgress) ** 3;
      ballX = lerp(start.x, impact.x, throwProgress);
      ballY = lerp(start.y, impact.y, throwProgress) - Math.sin(frame.stageProgress * Math.PI) * 42;
    } else if (frame.stage === "absorb") {
      ballX = impact.x;
      ballY = impact.y;
    } else if (frame.stage === "fall") {
      const fallProgress = frame.stageProgress ** 2;
      ballX = lerp(impact.x, landed.x, fallProgress);
      ballY = lerp(impact.y, landed.y, fallProgress);
    } else {
      ballX += frame.shakeOffsetX;
      ballY += frame.bounceOffsetY + frame.shakeOffsetY;
    }

    return {
      ballItemId: attempt.ballItemId,
      ballRotation: frame.ballRotation,
      ballX,
      ballY,
      caught: attempt.caught,
      resultProgress: frame.stage === "result" ? frame.resultProgress : null,
      showBall: frame.showBall,
    };
  }

  private createBattleEvolutionPresentation(): BattlePresentationState["evolution"] {
    const transition = this.evolutionTransition;
    if (!this.evolutionAnimationPlaying || !transition) {
      return null;
    }

    return createEvolutionPresentation(
      transition.fromPokemon.frontSprite,
      transition.toPokemon.frontSprite,
      this.evolutionAnimationProgress,
    );
  }

  private getShortcutGuideInputMode(): ShortcutGuideInputMode {
    return this.usesMobileShell() ? "touch" : "keyboard";
  }

  private createInitialState(data: unknown): BattleScreenState {
    if (isAuthoritativeBattleSceneData(data)) {
      return this.toAuthoritativeSceneState(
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
      // League saves use the account ID. Win progression and loss recovery compare it to the result.
      return this.options.persistResolvedWildBattles
        ? { ...wildState, player: { ...wildState.player, playerId: localPlayer.playerId } }
        : wildState;
    }

    return createSampleBattleState();
  }

  private toAuthoritativeSceneState(
    projection: CompetitiveProjection,
    viewPlayerId: string,
    returnToWorld: BattleScreenState["returnToWorld"],
    previousState?: BattleScreenState,
    spectating = this.authoritativeSpectating,
  ): BattleScreenState {
    const state = toAuthoritativeBattleState(
      projection,
      viewPlayerId,
      returnToWorld,
      this.getBattleStatusCopy().waiting,
      previousState,
      this.getBattleStatusCopy().waitingForReplacement,
    );
    if (!spectating && state.result && (state.result.experienceGained ?? 0) > 0) {
      this.tournamentPreviousLevels = new Map(
        projection.currentState.playersById[viewPlayerId]!.team.map(member => [
          member.slotIndex,
          member.previousLevel ?? member.level,
        ]),
      );
    }
    if (!spectating) {
      return state;
    }

    return {
      ...state,
      phase: state.result ? "ended" : "resolving",
      messageQueue: [
        state.result
          ? this.getBattleStatusCopy().spectatingCompleted
          : this.getBattleStatusCopy().spectating,
      ],
    };
  }

  private confirmSelection(): void {
    if (this.battleEntrancePlaying) {
      return;
    }

    if (
      this.authoritativeProjection?.status === "completed" &&
      this.authoritativeOwnPlayerId &&
      this.state.phase === "ended" &&
      this.state.returnToWorld &&
      this.authoritativeTerminalTransition?.status === "visible"
    ) {
      const completedCompetitiveBattle = this.authoritativeTerminalTransition.key;
      if (this.state.messageQueue.length > 1) {
        this.advanceBattleMessage();
        return;
      }
      this.authoritativeTerminalTransition.status = "acknowledged";
      // The projection is cleared below, but the move choice must still meet the server deadline.
      this.tournamentProgressionEndsAtMs = this.authoritativeProjection.progressionEndsAtMs ?? null;
      this.clearAuthoritativeSubscriptions();
      this.authoritativeInputPending = false;
      this.authoritativeProjection = null;
      this.authoritativeOwnPlayerId = null;
      this.returnToWorld(this.authoritativeSpectating ? undefined : completedCompetitiveBattle);
      return;
    }

    if (this.authoritativeProjection && this.authoritativeOwnPlayerId) {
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
        if (this.state.battleKind === "wild" && !this.authoritativeProjection)
          this.setBattleState(this.throwPokeball());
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
      this.confirmMoveReplacement();
    }
  }

  private confirmAuthoritativeSelection(): void {
    const projection = this.authoritativeProjection;
    const ownPlayerId = this.authoritativeOwnPlayerId;

    if (
      !projection ||
      !ownPlayerId ||
      this.authoritativeInputPending ||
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
        const player = projection.currentState.playersById[ownPlayerId];
        const activePokemon = player?.team.find(function findItem(pokemon) {
          return pokemon.slotIndex === player.activeSlotIndex;
        });
        if (player?.actionRequest?.recharge || player?.actionRequest?.forcedMoveId != null) {
          this.submitAuthoritativeAction({ kind: "continue" });
          return;
        }
        if (
          player?.actionRequest?.moves.some(m => m.moveId === STRUGGLE_MOVE_ID) ||
          (activePokemon && canUseAuthoritativeStruggle(activePokemon.moves))
        ) {
          this.submitAuthoritativeAction({
            kind: "move",
            moveId: COMPETITIVE_STRUGGLE_MOVE_ID,
          });
          return;
        }

        this.state = { ...this.state, phase: "move-select" };
      } else if (command === "pokemon") {
        this.selectedPartySlotIndex = getFirstSwitchableBattlePartySlotIndex(
          this.state.player.party,
          this.state.player.activePartySlotIndex,
        );
        this.state = { ...this.state, phase: "party-select" };
      } else {
        this.setBattleState({
          ...this.state,
          messageQueue: ["서버 대전에서는 사용할 수 없습니다."],
        });
      }
      this.render();
      return;
    }

    if (this.state.phase === "move-select") {
      const player = projection.currentState.playersById[ownPlayerId];
      const activePokemon = player?.team.find(function findItem(pokemon) {
        return pokemon.slotIndex === player.activeSlotIndex;
      });
      const moveId =
        player?.actionRequest?.moves.some(m => m.moveId === STRUGGLE_MOVE_ID) ||
        canUseAuthoritativeStruggle(activePokemon?.moves ?? [])
          ? COMPETITIVE_STRUGGLE_MOVE_ID
          : activePokemon?.moves[this.selectedMoveIndex]?.moveId;
      if (
        moveId === COMPETITIVE_STRUGGLE_MOVE_ID ||
        (typeof moveId === "number" && Number.isSafeInteger(moveId))
      ) {
        this.submitAuthoritativeAction({ kind: "move", moveId });
      }
      return;
    }

    if (this.state.phase === "party-select") {
      this.submitAuthoritativeAction({ kind: "switch", slotIndex: this.selectedPartySlotIndex });
    }
  }

  private submitAuthoritativeAction(
    action: import("@poke-lounge/battle/actions").CanonicalCompetitiveAction,
  ): void {
    const projection = this.authoritativeProjection;
    const ownPlayerId = this.authoritativeOwnPlayerId;
    if (
      !projection ||
      !ownPlayerId ||
      !this.multiplayerRoom ||
      this.authoritativeSpectating ||
      this.authoritativeInputPending
    ) {
      return;
    }
    if (!isLegalAuthoritativeAction(projection, ownPlayerId, action)) {
      if (action.kind === "switch") {
        playBattleCancelSound();
        this.render();
        return;
      }

      this.setBattleState({
        ...this.state,
        phase: "command",
        messageQueue: ["선택한 행동을 사용할 수 없습니다."],
      });
      this.render();
      return;
    }
    if (typeof crypto === "undefined" || !("randomUUID" in crypto)) {
      throw new Error("crypto.randomUUID is required for competitive battle commands");
    }

    this.authoritativePendingCommandId = crypto.randomUUID();
    this.authoritativeInputPending = true;
    this.state = {
      ...this.state,
      phase: "resolving",
      messageQueue: [this.getBattleStatusCopy().actionSending],
    };
    this.render();
    this.multiplayerRoom.send("COMPETITIVE_ACTION", {
      matchId: projection.matchId,
      assignmentRevision: projection.assignmentRevision,
      turn: projection.currentTurn,
      clientCommandId: this.authoritativePendingCommandId,
      action,
    });
  }

  private restoreAuthoritativeState(): void {
    const projection = this.authoritativeProjection;
    const ownPlayerId = this.authoritativeOwnPlayerId;
    if (
      !projection ||
      !ownPlayerId ||
      this.authoritativeConnectionStatus !== "online" ||
      this.competitivePreemptionQueued ||
      this.returningToWorld
    ) {
      return;
    }

    const recoveredState =
      this.authoritativeRecoveryState ??
      this.toAuthoritativeSceneState(projection, ownPlayerId, this.state.returnToWorld, this.state);
    this.authoritativeRecoveryState = null;
    this.authoritativePendingCommandId = null;
    this.authoritativeInputPending =
      projection.status !== "completed" &&
      (this.authoritativeSpectating ||
        isWaitingForOpponentReplacement(projection, ownPlayerId) ||
        projection.submittedPlayerIds.includes(ownPlayerId));
    this.setBattleState(recoveredState);
  }

  private bindAuthoritativeRoom(): void {
    if (!this.multiplayerRoom) {
      return;
    }

    this.authoritativeUnsubscribers.push(
      this.multiplayerRoom.on(
        "CONNECTION_STATUS",
        function handleEvent(
          this: BattleController,
          { connectionStatus }: { connectionStatus: "offline" | "connecting" | "online" },
        ): void {
          this.authoritativeConnectionStatus = connectionStatus;
          this.gameStateStore.setSession({
            sessionId: this.multiplayerRoom?.sessionId ?? null,
            roomId: this.multiplayerRoom?.roomId ?? null,
            connectionStatus,
          });
          if (
            connectionStatus !== "online" &&
            this.authoritativeProjection?.status !== "completed"
          ) {
            this.authoritativeRecoveryState = null;
            this.authoritativeInputPending = true;
            this.state = {
              ...this.state,
              phase: "resolving",
              messageQueue: [this.getBattleStatusCopy().connectionRecovering],
            };
            this.render();
          } else if (
            connectionStatus === "online" &&
            (this.authoritativeRecoveryState || this.authoritativeInputPending)
          ) {
            this.restoreAuthoritativeState();
          }
        }.bind(this),
      ),
      this.multiplayerRoom.on(
        "TOURNAMENT_STATE",
        function handleEvent(this: BattleController, payload: TournamentStateRoomPayload): void {
          const sceneGeneration = this.sceneGeneration;
          const nowMs = Date.now();
          const destination = this.state.returnToWorld;
          const applied = this.gameStateStore.applyTournamentSnapshotFromRoom(payload, nowMs);
          const round = this.gameStateStore.getState().round;

          if (this.authoritativeInputPending) this.restoreAuthoritativeState();
          if (this.competitivePreemptionQueued || !destination) return;

          if (
            applied.ok &&
            this.authoritativeTerminalTransition?.status === "visible" &&
            ((this.authoritativeSpectating &&
              payload.tournament.bracket?.status === "completed" &&
              payload.tournament.bracket.gameRoundIndex === round.roundIndex &&
              (round.phase === "round-result" || round.phase === "game-result")) ||
              round.roundIndex > Number(this.authoritativeProjection?.bracketMatchId.split("-")[2]))
          ) {
            this.pendingTournamentResultReturn = true;
            return;
          }

          if (
            (this.authoritativeTerminalTransition !== null &&
              this.authoritativeTerminalTransition.status !== "transitioned") ||
            (payload.roomStatus !== "completed" &&
              !isRoundReadinessDue(payload.roomStatus, payload.roomRound, nowMs))
          ) {
            return;
          }

          this.competitivePreemptionQueued = true;
          this.settleResolvedWildBattleBeforePreemption();
          this.gameStateStore.healCurrentParty();
          this.state = {
            ...this.state,
            phase: "resolving",
            messageQueue: [this.getBattleStatusCopy().roundWaiting],
          };
          this.render();
          queueMicrotask(
            function runMicrotask(this: BattleController): void {
              if (!this.isSceneLifecycleCurrent(sceneGeneration)) return;

              this.options.onReturnToWorld({
                spawnPosition: {
                  x: destination.x,
                  y: destination.y,
                  facing: destination.facing,
                },
              });
            }.bind(this),
          );
        }.bind(this),
      ),
      this.multiplayerRoom.on(
        "COMPETITIVE_STATE",
        function handleEvent(this: BattleController, event: CompetitiveRoomProjectionEvent): void {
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
          const current = this.authoritativeProjection;
          if (
            !current ||
            projection.matchId !== current.matchId ||
            projection.assignmentRevision !== current.assignmentRevision ||
            projection.currentTurn < current.currentTurn
          ) {
            return;
          }

          this.authoritativeProjection = projection;
          this.authoritativePendingCommandId = null;
          const viewPlayerId = event.viewPlayerId ?? event.ownPlayerId;
          const spectating = event.spectating === true;
          this.authoritativeOwnPlayerId = viewPlayerId;
          this.authoritativeSpectating = spectating;
          this.authoritativeInputPending =
            projection.status !== "completed" &&
            (spectating ||
              isWaitingForOpponentReplacement(projection, viewPlayerId) ||
              projection.submittedPlayerIds.includes(viewPlayerId));
          if (projection.status === "completed") {
            const currentTerminal = this.authoritativeTerminalTransition;
            if (
              !currentTerminal ||
              currentTerminal.key.matchId !== projection.matchId ||
              currentTerminal.key.assignmentRevision !== projection.assignmentRevision
            ) {
              this.authoritativeTerminalTransition = {
                key: {
                  matchId: projection.matchId,
                  assignmentRevision: projection.assignmentRevision,
                },
                status: "visible",
              };
              this.tournamentResultVisibleAtMs = null;
            }
            this.finishBattleEntranceAnimation();
          }
          const nextState = this.toAuthoritativeSceneState(
            projection,
            viewPlayerId,
            this.state.returnToWorld,
            this.state,
            spectating,
          );
          this.authoritativeRecoveryState = null;
          if (
            this.authoritativeConnectionStatus !== "online" &&
            projection.status !== "completed"
          ) {
            this.authoritativeRecoveryState = nextState;
            this.authoritativeInputPending = true;
            this.setBattleState({
              ...nextState,
              phase: "resolving",
              messageQueue: [this.getBattleStatusCopy().connectionRecovering],
            });
            return;
          }
          this.setBattleState(nextState);
        }.bind(this),
      ),
      this.multiplayerRoom.on(
        "COMPETITIVE_ACTION_FAILED",
        function handleEvent(
          this: BattleController,
          {
            matchId,
            turn,
            assignmentRevision,
            clientCommandId,
            status,
            message,
          }: RoomEvent["COMPETITIVE_ACTION_FAILED"],
        ): void {
          const projection = this.authoritativeProjection;
          if (
            !projection ||
            matchId !== projection.matchId ||
            projection.status === "completed" ||
            this.authoritativeTerminalTransition !== null ||
            turn !== projection.currentTurn ||
            assignmentRevision !== projection.assignmentRevision ||
            clientCommandId !== this.authoritativePendingCommandId
          ) {
            return;
          }
          this.authoritativePendingCommandId = null;
          this.authoritativeRecoveryState = null;
          if (status === 400 && this.authoritativeOwnPlayerId) {
            this.authoritativeInputPending = false;
            this.setBattleState({
              ...this.toAuthoritativeSceneState(
                projection,
                this.authoritativeOwnPlayerId,
                this.state.returnToWorld,
                this.state,
              ),
              messageQueue: [message],
            });
            return;
          }
          this.authoritativeInputPending = true;
          this.state = { ...this.state, phase: "resolving", messageQueue: [message] };
          this.render();
        }.bind(this),
      ),
      this.multiplayerRoom.on(
        "COMPETITIVE_ASSIGNMENT",
        function handleEvent(this: BattleController, event: CompetitiveRoomProjectionEvent): void {
          const current = this.authoritativeProjection;
          const pending = this.pendingCompetitiveAssignment?.projection;
          if (
            !current ||
            (pending && event.projection.assignmentRevision < pending.assignmentRevision) ||
            (!this.authoritativeSpectating &&
              (current.status !== "completed" ||
                event.projection.assignmentRevision <= current.assignmentRevision)) ||
            event.projection.matchId === current.matchId ||
            Number(event.projection.bracketMatchId.split("-")[2]) <
              Number(current.bracketMatchId.split("-")[2]) ||
            !this.state.returnToWorld ||
            !isCompetitiveAssignmentForPlayer(event)
          ) {
            return;
          }

          // Keep the decided match visible even when the server has already assigned a spectator view.
          if (this.authoritativeTerminalTransition?.status === "visible") {
            this.pendingCompetitiveAssignment = event;
            return;
          }
          this.restartForCompetitiveAssignment(event);
        }.bind(this),
      ),
    );
  }

  private restartForCompetitiveAssignment(event: CompetitiveRoomProjectionEvent): void {
    if (!this.state.returnToWorld) return;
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
      this.authoritativeProjection ||
      this.state.tournamentMatchId ||
      !this.state.returnToWorld
    )
      return false;
    if (this.competitivePreemptionQueued) return true;
    const gathering = getTournamentGatheringContext(this.gameStateStore.getState(), nowMs);
    if (!gathering) return false;
    // Keep an already-decided capture; do not resolve new actions after the cutoff.
    this.settleResolvedWildBattleBeforePreemption();
    if (this.moveLearningEndsAtMs !== null) {
      const endsAt = this.gameStateStore.getState().tournament.serverProjection?.roomRound.endsAtMs;
      if (endsAt != null)
        this.moveLearningEndsAtMs = Math.min(
          this.moveLearningEndsAtMs,
          endsAt + TOURNAMENT_PROGRESSION_DEADLINE_MS,
        );
      if (this.pendingMoveLearnings.length > 0 && this.state.messageQueue.length > 0) {
        this.cancelBattleEffects();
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

  private bindCompetitiveAssignmentPreemption(): void {
    if (!this.multiplayerRoom) {
      return;
    }

    this.authoritativeUnsubscribers.push(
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
          this.settleResolvedWildBattleBeforePreemption();
          this.gameStateStore.healCurrentParty();
          const sceneGeneration = this.sceneGeneration;
          queueMicrotask(
            function runMicrotask(this: BattleController): void {
              if (!this.isSceneLifecycleCurrent(sceneGeneration)) return;

              this.options.onRestart({
                battleKind: "authoritative",
                ownPlayerId: event.viewPlayerId ?? event.ownPlayerId,
                spectating: event.spectating === true,
                persistWorldPosition: this.persistWorldPositionOnReturn,
                projection: event.projection,
                returnToWorld: this.state.returnToWorld,
              });
            }.bind(this),
          );
        }.bind(this),
      ),
    );
  }

  private clearAuthoritativeSubscriptions(): void {
    this.authoritativeRecoveryState = null;
    this.authoritativePendingCommandId = null;
    this.authoritativeUnsubscribers.forEach(function visitItem(unsubscribe) {
      return unsubscribe();
    });
    this.authoritativeUnsubscribers = [];
  }

  stop(): void {
    if (!this.sceneLifecycleActive) return;
    stopWildBattleBgm();
    this.cleanupSceneLifecycle();
    this.setBattleUiSceneMarker(false);
    dispatchPokeLoungeAccessibleStatus(this.ownerDocument, "필드 탐색");
  }

  isActive(): boolean {
    return this.sceneLifecycleActive;
  }

  private cleanupSceneLifecycle(): void {
    this.cryTracker.reset();
    this.moveLearningEndsAtMs = null;
    this.moveLearningRemainingSeconds = null;
    this.multiplayerRoom?.setMoveLearningPending?.(false);
    this.sceneLifecycleActive = false;
    this.presentationDirty = false;
    this.cancelBattleEffects();
    this.clearAuthoritativeSubscriptions();
    this.messageAutoAdvanceTimer?.stop();
    this.messageAutoAdvanceTimer = null;
    this.battleUiStore.clear();
    this.shortcutGuideOpen = false;
    setShortcutGuideTouchControlsSuppressed(false);
    this.cancelHpTweens();
    this.cancelStatusCommitTweens();
    this.cancelHitTweens();
    this.battleEntranceTween?.stop();
    this.battleEntranceTween = null;
    this.captureAnimationTween?.stop();
    this.captureAnimationTween = null;
    this.evolutionAnimationTween?.stop();
    this.evolutionAnimationTween = null;
  }

  private isSceneLifecycleCurrent(sceneGeneration: number): boolean {
    return this.sceneLifecycleActive && this.sceneGeneration === sceneGeneration;
  }

  private setBattleState(
    nextState: BattleScreenState,
    options: { animateHpDecrease?: boolean; render?: boolean } = {},
  ): void {
    if (!this.sceneLifecycleActive) {
      return;
    }

    const hasNewAuthoritativeTurn =
      this.authoritativeProjection &&
      this.authoritativeProjection.currentTurn > this.seenAnimationTurn;
    const queuedEffects = this.authoritativeProjection
      ? hasNewAuthoritativeTurn
        ? createAuthoritativeEffectSequence(this.authoritativeProjection, nextState)
        : []
      : createLocalEffectSequence(this.state, nextState, this.displayedStatus);
    if (hasNewAuthoritativeTurn) this.seenAnimationTurn = this.authoritativeProjection!.currentTurn;
    if (
      queuedEffects.length ||
      hasNewAuthoritativeTurn ||
      (!this.authoritativeProjection &&
        this.state.messageHpSnapshots?.[0] !== nextState.messageHpSnapshots?.[0])
    ) {
      this.cancelBattleEffects();
    }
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

    this.authoritativeHitTargets.clear();
    if (this.authoritativeProjection) {
      this.authoritativeHitTargets = new Set(getAuthoritativeHpLossTargets(this.state, nextState));
      for (const side of BATTLE_HP_SIDES) {
        if (
          this.state[side].activePartySlotIndex !== nextState[side].activePartySlotIndex ||
          this.state[side].pokemon.speciesId !== nextState[side].pokemon.speciesId
        ) {
          const previousPokemon = getPreviousCombatantPokemon(this.state, nextState, side);
          this.hpTweens[side]?.stop();
          delete this.hpTweens[side];
          this.displayedHp[side] = previousPokemon?.currentHp ?? nextState[side].pokemon.currentHp;
          this.displayedStatus[side] = nextState[side].pokemon.status;
        }
      }
    }
    if (!this.authoritativeProjection) {
      for (const side of BATTLE_HP_SIDES)
        if (this.getVisibleBattleSlot(side) !== this.getVisibleBattleSlot(side, nextState)) {
          this.hpTweens[side]?.stop();
          delete this.hpTweens[side];
          const snap = nextState.messageHpSnapshots?.[0];
          this.displayedHp[side] =
            (side === "player" ? snap?.playerCurrentHp : snap?.opponentCurrentHp) ??
            nextState[side].pokemon.currentHp;
          this.displayedStatus[side] =
            (side === "player" ? snap?.playerStatus : snap?.opponentStatus) ??
            nextState[side].pokemon.status;
        }
    }
    this.state = nextState;
    this.saveResolvedLeagueWildBattle();
    if (shouldPlayCaptureAnimation) {
      this.playCaptureAnimation(nextCaptureAttempt);
    }
    if (shouldPlayEvolutionAnimation && nextEvolution) {
      this.pendingEvolutionTransitions.shift();
      this.playEvolutionAnimation(nextEvolution.fromPokemon, nextEvolution.toPokemon);
    }
    if (
      queuedEffects.length &&
      !this.battleEntrancePlaying &&
      !this.captureAnimationPlaying &&
      !this.evolutionAnimationPlaying
    ) {
      this.pendingBattleEffects = queuedEffects;
      if (this.authoritativeProjection) {
        this.cancelHpTweens();
        this.effectHpTargets = {
          player: { hp: this.displayedHp.player, status: this.displayedStatus.player },
          opponent: { hp: this.displayedHp.opponent, status: this.displayedStatus.opponent },
        };
      }
      this.playNextBattleEffect();
    } else if (!this.activeBattleEffect) {
      this.syncDisplayedHpTargets({ animateHpDecrease: options.animateHpDecrease ?? true });
    }

    if (options.render ?? true) {
      this.render();
    }
    this.scheduleBattleMessageAutoAdvance();
  }

  private advanceBattleMessage(): void {
    const nextState = popBattleMessage(this.state);
    this.setBattleState(
      nextState.messageQueue[0] === BATTLE_END_CONFIRM_MESSAGE
        ? this.applyLevelUpMoveLearning(nextState)
        : nextState,
    );
  }

  private scheduleBattleMessageAutoAdvance(): void {
    this.messageAutoAdvanceTimer?.stop();
    this.messageAutoAdvanceTimer = null;

    if (
      (this.authoritativeProjection &&
        (this.authoritativeInputPending ||
          this.state.phase === "resolving" ||
          this.state.phase === "ended")) ||
      this.state.messageQueue.length === 0 ||
      this.state.messageQueue[0] === BATTLE_END_CONFIRM_MESSAGE ||
      this.getVisibleLearnedMove() !== null
    ) {
      return;
    }

    const sceneGeneration = this.sceneGeneration;
    // Give the player time to read the result of the throw before the opponent's turn.
    const delay =
      this.state.messageQueue[0] === CAPTURE_FAILURE_MESSAGE
        ? 1_200
        : BATTLE_MESSAGE_AUTO_ADVANCE_MS;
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
        if (
          this.battleEntrancePlaying ||
          this.captureAnimationPlaying ||
          this.evolutionAnimationPlaying ||
          this.activeBattleEffect ||
          this.isHpAnimationPlaying() ||
          this.isHitAnimationPlaying() ||
          this.isStatusCommitPlaying() ||
          (this.usesMobileShell() && hasPokeLoungeMobileFullscreenScene(this.ownerDocument)) ||
          this.shortcutGuideOpen
        ) {
          this.scheduleBattleMessageAutoAdvance();
          return;
        }

        if (this.authoritativeProjection) {
          this.setBattleState({ ...this.state, messageQueue: this.state.messageQueue.slice(1) });
        } else {
          this.advanceBattleMessage();
        }
      }.bind(this),
    );
    this.messageAutoAdvanceTimer = timer;
  }

  private syncDisplayedHpToState(): void {
    this.displayedHp = {
      player: this.getStateHp("player"),
      opponent: this.getStateHp("opponent"),
    };
  }

  private syncDisplayedStatusToState(): void {
    this.displayedStatus = {
      player: this.getStateStatus("player"),
      opponent: this.getStateStatus("opponent"),
    };
  }

  private syncDisplayedHpTargets({ animateHpDecrease }: { animateHpDecrease: boolean }): void {
    BATTLE_HP_SIDES.forEach(
      function visitItem(this: BattleController, side: "player" | "opponent"): void {
        const targetHp = this.getDisplayedHpTarget(side);
        const targetStatus = this.getDisplayedStatusTarget(side);
        const displayedHp = Number.isFinite(this.displayedHp[side])
          ? this.displayedHp[side]
          : targetHp;
        const existingTween = this.hpTweens[side];
        const existingStatusCommitTween = this.statusCommitTweens[side];
        // Duplicate server projections must not restart a running hit/HP animation.
        if (
          this.authoritativeProjection &&
          existingTween &&
          this.hpAnimationTargets[side] === targetHp
        )
          return;
        this.hpAnimationTargets[side] = targetHp;

        if (existingTween) {
          delete this.hpTweens[side];
          existingTween.stop();
        }
        if (existingStatusCommitTween) {
          delete this.statusCommitTweens[side];
          existingStatusCommitTween.stop();
        }

        if (animateHpDecrease && targetHp !== displayedHp) {
          this.hpAnimationStartedCount += 1;
          const attackHit = targetHp < displayedHp && this.shouldPlayAttackHitSound(side);
          const hitDelay = attackHit ? ROM_HIT_DURATION_MS : 0;
          if (attackHit) this.playHitAnimation(side);
          if (attackHit) {
            playBattleHitSound();
          }
          const tween = animateRuntimeValue({
            from: 0,
            to: 1,
            duration: BATTLE_HP_DECREASE_TWEEN_MS + hitDelay,
            ease: "linear",
            onUpdate: value => {
              if (this.hpTweens[side] !== tween) {
                return;
              }

              const hpProgress = clampUnit(
                (value * (BATTLE_HP_DECREASE_TWEEN_MS + hitDelay) - hitDelay) /
                  BATTLE_HP_DECREASE_TWEEN_MS,
              );
              this.displayedHp[side] =
                displayedHp + (targetHp - displayedHp) * (1 - (1 - hpProgress) ** 3);
              this.animationFrameUpdateCount += 1;
              this.markBattlePresentationDirty();
            },
            onComplete: () => {
              if (this.hpTweens[side] !== tween) {
                return;
              }

              this.displayedHp[side] = targetHp;
              this.displayedStatus[side] = targetStatus;
              if (targetHp <= 0) {
                playPokemonFaintSound();
              }
              delete this.hpTweens[side];
              this.render();
            },
          });
          this.hpTweens[side] = tween;
          return;
        }

        this.displayedHp[side] = targetHp;
        if (animateHpDecrease && targetStatus !== this.displayedStatus[side]) {
          this.deferDisplayedStatus(side, targetStatus);
          return;
        }
        this.displayedStatus[side] = targetStatus;
      }.bind(this),
    );
  }

  private cancelHpTweens(): void {
    BATTLE_HP_SIDES.forEach(
      function visitItem(this: BattleController, side: "player" | "opponent"): void {
        const tween = this.hpTweens[side];
        delete this.hpTweens[side];
        tween?.stop();
      }.bind(this),
    );
  }

  private cancelStatusCommitTweens(): void {
    BATTLE_HP_SIDES.forEach(
      function visitItem(this: BattleController, side: "player" | "opponent"): void {
        const tween = this.statusCommitTweens[side];
        delete this.statusCommitTweens[side];
        tween?.stop();
      }.bind(this),
    );
  }

  private deferDisplayedStatus(side: BattleHpSide, targetStatus: BattlePokemonStatus): void {
    const tween = animateRuntimeValue({
      duration: BATTLE_HIT_TWEEN_MS,
      onUpdate: () => {},
      onComplete: () => {
        if (this.statusCommitTweens[side] !== tween) {
          return;
        }

        this.displayedStatus[side] = targetStatus;
        delete this.statusCommitTweens[side];
        this.render();
      },
    });

    this.statusCommitTweens[side] = tween;
  }

  private cancelBattleEffects(): void {
    this.battleEffectTween?.stop();
    this.battleEffectTween = null;
    this.activeBattleEffect = null;
    this.pendingBattleEffects = [];
    this.effectHpTargets = null;
  }

  private playNextBattleEffect(): void {
    const entry = this.pendingBattleEffects.shift();
    if (!entry || !this.sceneLifecycleActive) {
      this.activeBattleEffect = null;
      this.battleEffectTween = null;
      this.effectHpTargets = null;
      this.authoritativeHitTargets.clear();
      if (this.sceneLifecycleActive) {
        this.syncDisplayedHpTargets({ animateHpDecrease: false });
        this.render();
        this.scheduleBattleMessageAutoAdvance();
      }
      return;
    }
    const source = entry.cue.source;
    const previousHp = this.effectHpTargets?.[source].hp;
    const nextHp = entry.targets?.[source]?.hp;
    const healed =
      entry.cue.kind === "status" && previousHp != null && nextHp != null && nextHp > previousHp;
    const cue = healed
      ? {
          ...entry.cue,
          status: "normal" as const,
          effectMessage: `${this.state[source].pokemon.name}의 HP가 회복되었다!`,
        }
      : entry.cue;
    const effect: ActiveBattleEffect = {
      key: ++this.battleEffectSequence,
      cue,
      progress: 0,
    };
    this.activeBattleEffect = effect;
    const timing = getBattleEffectTiming(cue);
    const generation = this.sceneGeneration;
    let impacted = false;
    let effectMessageShown = false;
    const tween = animateRuntimeValue({
      duration: timing.durationMs,
      onUpdate: progress => {
        if (this.battleEffectTween !== tween || !this.isSceneLifecycleCurrent(generation)) return;
        effect.progress = progress;
        if (!impacted && progress >= timing.impact) {
          impacted = true;
          if (this.effectHpTargets && entry.targets) {
            for (const side of BATTLE_HP_SIDES) {
              const target = entry.targets[side];
              if (target) this.effectHpTargets[side] = target;
            }
          }
          this.authoritativeHitTargets.clear();
          if (
            this.authoritativeProjection &&
            entry.cue.kind === "move" &&
            entry.cue.hit &&
            entry.cue.damage > 0
          )
            this.authoritativeHitTargets.add(entry.cue.target);
          this.syncDisplayedHpTargets({ animateHpDecrease: true });
        }
        if (!effectMessageShown && entry.cue.effectMessage && progress >= 0.3) {
          effectMessageShown = true;
          this.render();
        }
        this.animationFrameUpdateCount += 1;
        this.markBattlePresentationDirty();
      },
      onComplete: () => {
        if (this.battleEffectTween !== tween || !this.isSceneLifecycleCurrent(generation)) return;
        this.activeBattleEffect = null;
        this.battleEffectTween = null;
        this.playNextBattleEffect();
      },
    });
    this.battleEffectTween = tween;
    this.render();
  }

  private resetHitEffects(): void {
    this.cancelHitTweens();
    this.hitEffects = createBattleHitEffects();
  }

  private cancelHitTweens(): void {
    BATTLE_HP_SIDES.forEach(
      function visitItem(this: BattleController, side: "player" | "opponent"): void {
        const hitEffect = this.hitEffects[side];
        const tween = hitEffect?.tween;

        if (hitEffect) {
          hitEffect.tween = null;
        }
        tween?.stop();
      }.bind(this),
    );
  }

  private getStateHp(side: BattleHpSide): number {
    return side === "player"
      ? this.state.player.pokemon.currentHp
      : this.state.opponent.pokemon.currentHp;
  }

  private getStateStatus(side: BattleHpSide): BattlePokemonStatus {
    return side === "player"
      ? this.state.player.pokemon.status
      : this.state.opponent.pokemon.status;
  }

  private getDisplayedHpTarget(side: BattleHpSide): number {
    if (this.effectHpTargets)
      return Math.max(0, Math.min(this.state[side].pokemon.maxHp, this.effectHpTargets[side].hp));
    const messageHpSnapshot = this.state.messageHpSnapshots?.[0];

    if (!messageHpSnapshot) {
      return this.getStateHp(side);
    }

    return side === "player"
      ? messageHpSnapshot.playerCurrentHp
      : messageHpSnapshot.opponentCurrentHp;
  }

  private getDisplayedStatusTarget(side: BattleHpSide): BattlePokemonStatus {
    if (this.effectHpTargets) return this.effectHpTargets[side].status;
    const messageHpSnapshot = this.state.messageHpSnapshots?.[0];

    if (!messageHpSnapshot) {
      return this.getStateStatus(side);
    }

    return side === "player" ? messageHpSnapshot.playerStatus : messageHpSnapshot.opponentStatus;
  }

  private shouldPlayAttackHitSound(side: BattleHpSide): boolean {
    const attackHitTarget = this.state.messageHpSnapshots?.[0]?.attackHitTarget;

    return attackHitTarget === side || this.authoritativeHitTargets.has(side);
  }

  private isHpAnimationPlaying(): boolean {
    return BATTLE_HP_SIDES.some(
      function testItem(this: BattleController, side: "player" | "opponent"): boolean {
        return Boolean(this.hpTweens[side]);
      }.bind(this),
    );
  }

  private isStatusCommitPlaying(): boolean {
    return BATTLE_HP_SIDES.some(
      function testItem(this: BattleController, side: "player" | "opponent"): boolean {
        return Boolean(this.statusCommitTweens[side]);
      }.bind(this),
    );
  }

  private isHitAnimationPlaying(): boolean {
    if (this.activeBattleEffect) return true;
    return BATTLE_HP_SIDES.some(
      function testItem(this: BattleController, side: "player" | "opponent"): boolean {
        return Boolean(this.hitEffects[side].tween);
      }.bind(this),
    );
  }

  private playHitAnimation(side: BattleHpSide): void {
    const hitEffect = this.hitEffects[side];

    hitEffect.tween?.stop();
    hitEffect.progress = 0;
    hitEffect.startedCount += 1;
    this.hitAnimationStartedCount += 1;

    const tween = animateRuntimeValue({
      duration: ROM_HIT_DURATION_MS,
      ease: "linear",
      onUpdate: progress => {
        if (hitEffect.tween !== tween) {
          return;
        }

        hitEffect.progress = progress;
        this.animationFrameUpdateCount += 1;
        this.markBattlePresentationDirty();
      },
      onComplete: () => {
        if (hitEffect.tween !== tween) {
          return;
        }

        hitEffect.progress = 0;
        hitEffect.tween = null;
        this.publishBattlePresentationState();
      },
    });

    hitEffect.tween = tween;
  }

  private playBattleEntranceAnimation(): void {
    this.battleEntranceTween?.stop();
    this.battleEntranceProgress = 0;
    this.battleEntrancePlaying = true;
    this.battleEntrancePlayed = true;

    const tween = animateRuntimeValue({
      duration: BATTLE_ENTRANCE_TWEEN_MS,
      ease: "cubic-out",
      onUpdate: progress => {
        if (this.battleEntranceTween !== tween) {
          return;
        }

        this.battleEntranceProgress = progress;
        this.animationFrameUpdateCount += 1;
        this.markBattlePresentationDirty();
      },
      onComplete: () => {
        if (this.battleEntranceTween !== tween) {
          return;
        }

        this.battleEntranceProgress = 1;
        this.battleEntrancePlaying = false;
        this.battleEntranceTween = null;
        this.render();
      },
    });
    this.battleEntranceTween = tween;
    this.render();
  }

  private finishBattleEntranceAnimation(): void {
    this.battleEntranceTween?.stop();
    this.battleEntranceTween = null;
    this.battleEntranceProgress = 1;
    this.battleEntrancePlaying = false;
  }

  private playCaptureAnimation(attempt: BattleCaptureAttempt): void {
    this.captureAnimationTween?.stop();
    this.captureAnimationAttempt = attempt;
    this.captureAnimationProgress = 0;
    this.captureAnimationPlaying = true;
    this.captureAnimationStartedCount += 1;

    const tween = animateRuntimeValue({
      duration: ROM_CAPTURE_ANIMATION_DURATION_MS,
      onUpdate: progress => {
        if (this.captureAnimationTween !== tween) {
          return;
        }

        this.captureAnimationProgress = progress;
        this.animationFrameUpdateCount += 1;
        this.markBattlePresentationDirty();
      },
      onComplete: () => {
        if (this.captureAnimationTween !== tween) {
          return;
        }

        this.captureAnimationProgress = 1;
        this.captureAnimationPlaying = false;
        this.captureAnimationTween = null;
        this.render();
      },
    });

    this.captureAnimationTween = tween;
    this.render();
  }

  private playEvolutionAnimation(fromPokemon: BattlePokemon, toPokemon: BattlePokemon): void {
    this.evolutionAnimationTween?.stop();
    this.evolutionTransition = { fromPokemon, toPokemon };
    this.evolutionAnimationProgress = 0;
    this.evolutionAnimationPlaying = true;
    this.evolutionAnimationStartedCount += 1;

    const tween = animateRuntimeValue({
      duration: ROM_EVOLUTION_ANIMATION_DURATION_MS,
      onUpdate: progress => {
        if (this.evolutionAnimationTween !== tween) {
          return;
        }

        this.evolutionAnimationProgress = progress;
        this.animationFrameUpdateCount += 1;
        this.markBattlePresentationDirty();
      },
      onComplete: () => {
        if (this.evolutionAnimationTween !== tween) {
          return;
        }

        this.evolutionAnimationProgress = 1;
        this.evolutionAnimationPlaying = false;
        this.evolutionAnimationTween = null;
        this.render();
      },
    });

    this.evolutionAnimationTween = tween;
    this.render();
  }

  private returnToWorld(completedCompetitiveBattle?: CompetitiveBattleLaunchKey): void {
    completedCompetitiveBattle ??= this.pendingTournamentReturnKey;
    if (completedCompetitiveBattle) this.pendingTournamentReturnKey = completedCompetitiveBattle;
    if (!this.state.returnToWorld || this.returningToWorld || this.competitivePreemptionQueued) {
      return;
    }

    this.returningToWorld = true;
    if (
      completedCompetitiveBattle &&
      this.authoritativeTerminalTransition?.key.matchId === completedCompetitiveBattle.matchId &&
      this.authoritativeTerminalTransition.key.assignmentRevision ===
        completedCompetitiveBattle.assignmentRevision
    ) {
      this.authoritativeTerminalTransition.status = "transitioned";
    }
    this.setBattleState(this.applyLevelUpMoveLearning(this.state), {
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

    if (this.authoritativeSpectating) {
      this.clearAuthoritativeSubscriptions();
      this.options.onReturnToWorld({
        spawnPosition: {
          x: returnToWorld.x,
          y: returnToWorld.y,
          facing: returnToWorld.facing,
        },
      });
      return;
    }

    if (this.savedWildSettlement) {
      const { destination, boxedPokemon } = this.savedWildSettlement;
      if (boxedPokemon)
        dispatchPokeLoungeNotice(this.ownerDocument, {
          message: `포획한 ${boxedPokemon.name}, 파티가 가득 차 PC 박스로 전송했습니다.`,
          tone: "info",
        });
      this.options.onReturnToWorld({ spawnPosition: destination });
      return;
    }

    const settlement = settleBattleToWorld({
      state: this.state,
      store: this.gameStateStore,
      completedCompetitiveBattle: Boolean(completedCompetitiveBattle),
      authoritative: Boolean(this.authoritativeProjection),
      persistPosition: this.persistWorldPositionOnReturn,
      soloChallenge: this.soloChallenge,
      recoveryPosition: { mapKey: FIELD_MAP.key, ...FIELD_MAP.recoverySpawn },
      nowMs: Date.now(),
    });
    this.state = settlement.state;
    this.localResultSettled = true;
    const { x, y, facing } = settlement.destination;
    if (settlement.boxedPokemon)
      dispatchPokeLoungeNotice(this.ownerDocument, {
        message: `포획한 ${settlement.boxedPokemon.name}, 파티가 가득 차 PC 박스로 전송했습니다.`,
        tone: "info",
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
      const { party, saved: save } = this.saveTournamentProgression(completedCompetitiveBattle);
      const generation = this.sceneGeneration;
      void save
        .then(saved => {
          if (!this.isSceneLifecycleCurrent(generation)) return;
          if (
            party.members.some(
              member =>
                saved.members
                  .find(slot => slot.slotIndex === member.slotIndex)
                  ?.moves.map(move => move.moveId)
                  .join(",") !== member.moves.map(move => move.moveId).join(","),
            )
          ) {
            dispatchPokeLoungeNotice(this.ownerDocument, {
              message: "다음 경기가 배정되어 선택한 기술을 반영하지 못했습니다.",
              tone: "info",
            });
          }
          persistTournamentRewardParty(this.gameStateStore, saved);
          finish();
        })
        .catch(() => {
          if (!this.isSceneLifecycleCurrent(generation)) return;
          this.returningToWorld = false;
          this.setBattleState({
            ...this.state,
            messageQueue: [
              "성장 결과를 저장하지 못했습니다. 다시 확인해 주세요.",
              BATTLE_END_CONFIRM_MESSAGE,
            ],
          });
        });
      return;
    }
    if (
      !completedCompetitiveBattle &&
      this.moveLearningRemainingSeconds !== null &&
      this.multiplayerRoom?.synchronizePartyForTournament
    ) {
      const player = this.gameStateStore.getCurrentLocalPlayer();
      const generation = this.sceneGeneration;
      void this.multiplayerRoom
        .synchronizePartyForTournament({
          sessionId: this.multiplayerRoom.sessionId,
          playerId: player.playerId,
          displayName: player.displayName,
          map: player.position.mapKey,
          ...player.position,
          activePartySlotIndex: player.activePartySlotIndex,
          party: player.party,
        })
        .then(() => {
          if (!this.isSceneLifecycleCurrent(generation)) return;
          this.moveLearningEndsAtMs = null;
          this.multiplayerRoom?.setMoveLearningPending?.(false);
          finish();
        })
        .catch(() => {
          if (!this.isSceneLifecycleCurrent(generation)) return;
          this.returningToWorld = false;
          this.setBattleState({
            ...this.state,
            messageQueue: [
              "파티를 저장하지 못했습니다. 다시 확인해 주세요.",
              BATTLE_END_CONFIRM_MESSAGE,
            ],
          });
        });
      return;
    }
    finish();
  }

  private createTournamentProgressionParty(sessionId: string): CompetitivePartyInput {
    const player = this.gameStateStore.getCurrentLocalPlayer();
    const party = createCompetitivePartySnapshot({
      sessionId,
      playerId: player.playerId,
      map: player.position.mapKey,
      ...player.position,
      activePartySlotIndex: player.activePartySlotIndex,
      // A capture at the cutoff can settle locally after this match's party was locked.
      party: player.party.filter(slot =>
        this.state.player.party.some(
          battleSlot => battleSlot.slotIndex === slot.slotIndex && battleSlot.pokemon,
        ),
      ),
    });
    party.members = party.members.map(member => {
      const pokemon = this.state.player.party.find(
        slot => slot.slotIndex === member.slotIndex,
      )?.pokemon;
      if (!pokemon) throw new Error("Tournament reward slot is missing");
      return {
        ...member,
        level: pokemon.level,
        experience: pokemon.experience,
        moves: pokemon.moves.map(move => ({ moveId: move.id, pp: move.maxPp })),
      };
    });
    return party;
  }

  /** Saves the move choices once, as soon as the last one is made, so slow message reading cannot miss the deadline. */
  private saveTournamentProgression(
    completedCompetitiveBattle: CompetitiveBattleLaunchKey,
  ): TournamentProgressionSave {
    if (this.tournamentProgressionSave) return this.tournamentProgressionSave;
    const room = this.multiplayerRoom;
    if (!room?.completeTournamentProgression)
      throw new Error("Tournament progression transport is missing");
    const party = this.createTournamentProgressionParty(room.sessionId);
    const progression = {
      party,
      saved: room.completeTournamentProgression(completedCompetitiveBattle.matchId, party),
    };
    // The battle-end confirmation reports a failure and retries with a fresh request.
    progression.saved.catch(() => {
      if (this.tournamentProgressionSave === progression) this.tournamentProgressionSave = null;
    });
    this.tournamentProgressionSave = progression;
    return progression;
  }

  private saveTournamentProgressionAfterChoices(): void {
    const key = this.pendingTournamentReturnKey;
    if (!key || this.pendingMoveLearnings.length > 0 || this.authoritativeSpectating) return;
    // Every choice is made, so reading the result messages must not run out the selection timer.
    this.moveLearningEndsAtMs = null;
    this.moveLearningRemainingSeconds = null;
    try {
      this.saveTournamentProgression(key);
    } catch {
      // The battle-end confirmation retries and reports the failure.
    }
  }

  private settleResolvedWildBattleBeforePreemption(): void {
    if (
      this.localResultSettled ||
      this.authoritativeProjection ||
      this.state.battleKind !== "wild" ||
      !this.state.result ||
      !this.state.returnToWorld
    )
      return;
    // This guard is set before store notifications can re-enter the scene.
    this.localResultSettled = true;
    this.state = materializeResolvedWildBattleReward(this.state);
    this.state = this.applyLevelUpMoveLearning(this.state);
    const settlement = settleBattleToWorld({
      state: this.state,
      store: this.gameStateStore,
      completedCompetitiveBattle: false,
      authoritative: false,
      persistPosition: false,
      soloChallenge: false,
      recoveryPosition: this.state.returnToWorld!,
      nowMs: Date.now(),
    });
    this.state = settlement.state;
    if (this.moveLearningEndsAtMs !== null) this.synchronizeWildMoveChoices();
    if (settlement.boxedPokemon)
      dispatchPokeLoungeNotice(this.ownerDocument, {
        message: `포획한 ${settlement.boxedPokemon.name}, 파티가 가득 차 PC 박스로 전송했습니다.`,
        tone: "info",
      });
  }

  private saveResolvedLeagueWildBattle(): void {
    const { state } = this;
    if (
      !this.options.persistResolvedWildBattles ||
      this.localResultSettled ||
      state.battleKind !== "wild" ||
      !state.result ||
      !state.returnToWorld
    )
      return;

    // Plan from the pre-battle party, while the visible battle continues through its messages.
    const reward = materializeResolvedWildBattleReward(state);
    const progression = this.planLevelUpMoveLearning({
      ...reward,
      messageQueue: [BATTLE_END_CONFIRM_MESSAGE],
    });
    this.savedWildProgression = progression;
    this.localResultSettled = true;
    this.savedWildSettlement = settleLeagueWildBattle({
      state: progression?.state ?? reward,
      store: this.gameStateStore,
      returnToWorld: state.returnToWorld,
      recoveryPosition: { mapKey: FIELD_MAP.key, ...FIELD_MAP.recoverySpawn },
      pendingMoveLearnings: progression?.pendingMoveLearnings ?? [],
    });
    if (this.savedWildSettlement) recordClientBreadcrumb("league.wild.result.saved");
  }

  private planLevelUpMoveLearning(state: BattleScreenState): PostBattleProgression | null {
    const tournamentReward = Boolean(state.tournamentMatchId && state.battleKind === "trainer");
    if (
      (!tournamentReward && state.battleKind !== "wild") ||
      (!tournamentReward && state.result?.reason !== "faint") ||
      (state.result?.experienceGained ?? 0) <= 0
    ) {
      return null;
    }

    const localPlayer = this.gameStateStore.getCurrentLocalPlayer();

    if (!tournamentReward && state.result!.winnerPlayerId !== localPlayer.playerId) {
      return null;
    }

    const moveRecords = this.runtimeAssets.json.get("romRefinedBattleRecords");
    const personalRecords = this.runtimeAssets.json.get("romPersonalData");
    const evolutionTable = normalizePokemonEvolutionTable(
      this.runtimeAssets.json.get("pokemonData"),
    );

    if (
      !isRomRefinedMoveCollection(moveRecords) ||
      !isRomPersonalRecordCollection(personalRecords)
    ) {
      return null;
    }

    return planPostBattleProgression({
      state,
      localPlayer: tournamentReward
        ? {
            ...localPlayer,
            party: localPlayer.party.map(slot => ({
              ...slot,
              pokemon: slot.pokemon
                ? {
                    ...slot.pokemon,
                    level: this.tournamentPreviousLevels.get(slot.slotIndex) ?? slot.pokemon.level,
                  }
                : null,
            })),
          }
        : localPlayer,
      moveRecords,
      personalRecords,
      evolutionTable: tournamentReward ? {} : evolutionTable,
    });
  }

  private applyLevelUpMoveLearning(state: BattleScreenState): BattleScreenState {
    if (
      this.authoritativeSpectating ||
      this.levelUpMoveLearningApplied ||
      this.pendingMoveLearnings.length > 0
    ) {
      return state;
    }
    const saved = this.savedWildProgression;
    const result = saved ?? this.planLevelUpMoveLearning(state);
    if (!result) return state;

    this.levelUpMoveLearningApplied = true;
    const tournamentReward = Boolean(state.tournamentMatchId && state.battleKind === "trainer");
    this.pendingMoveLearnings.push(...result.pendingMoveLearnings);
    if (result.pendingMoveLearnings.length > 0) {
      const now = this.multiplayerRoom?.getServerNowMs?.() ?? Date.now();
      // Result messages can plan this before the projection is cleared on the final confirm.
      const progressionEndsAtMs =
        this.tournamentProgressionEndsAtMs ?? this.authoritativeProjection?.progressionEndsAtMs;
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
      this.multiplayerRoom?.setMoveLearningPending?.(true);
    }
    this.pendingEvolutionTransitions.push(...result.evolutionTransitions);
    for (const learned of result.learnedMoves)
      this.learnedMovesByMessage.set(learned.message, this.toMoveLearningSummary(learned));
    if (result.pendingMoveLearnings.length > 0) this.selectedMoveIndex = 0;
    return saved
      ? {
          ...state,
          phase: saved.state.phase,
          player: saved.state.player,
          messageQueue: saved.state.messageQueue,
        }
      : result.state;
  }

  private confirmMoveReplacement(): void {
    if (this.updateMoveLearningDeadline()) return;
    const pending = this.getCurrentPendingMoveLearning();

    if (!pending) {
      this.setBattleState({ ...this.state, phase: "ended" });
      return;
    }

    const targetSlot = this.state.player.party.find(function findItem(slot) {
      return slot.slotIndex === pending.slotIndex;
    });
    const targetPokemon = targetSlot?.pokemon ?? this.state.player.pokemon;
    if (!this.moveReplacementConfirmation) {
      this.moveReplacementConfirmation = createMoveReplacementConfirmation(
        targetPokemon.moves,
        pending.newMove,
        this.selectedMoveIndex,
      );
      this.keyboard.clearPresses();
      resetVirtualGamepad();
      this.render();
      return;
    }
    if (
      !isMoveReplacementConfirmationCurrent(
        this.moveReplacementConfirmation,
        targetPokemon.moves,
        pending.newMove,
      )
    ) {
      this.moveReplacementConfirmation = null;
      this.render();
      return;
    }
    this.selectedMoveIndex = this.moveReplacementConfirmation.index;
    const replacedMove = targetPokemon.moves[this.selectedMoveIndex]!;
    this.moveReplacementConfirmation = null;
    this.pendingMoveLearnings.shift();

    const nextPokemon = {
      ...targetPokemon,
      moves: targetPokemon.moves.map(
        function mapItem(this: BattleController, move: BattleMove, index: number): BattleMove {
          return index === this.selectedMoveIndex ? pending.newMove : move;
        }.bind(this),
      ),
    };
    const nextParty = this.state.player.party.map(function mapItem(slot) {
      return slot.slotIndex === pending.slotIndex ? { ...slot, pokemon: nextPokemon } : slot;
    });
    const nextActivePokemon =
      pending.slotIndex === this.state.player.activePartySlotIndex
        ? nextPokemon
        : this.state.player.pokemon;
    const message = formatReplacedMoveMessage(
      pending.pokemonName,
      replacedMove.name,
      pending.newMove.name,
    );

    this.learnedMovesByMessage.set(message, this.toMoveLearningSummary(pending));
    if (this.savedWildSettlement)
      resolveLeagueWildMoveLearning(this.gameStateStore, pending, this.selectedMoveIndex);
    this.selectedMoveIndex = 0;
    this.setBattleState({
      ...this.state,
      phase: this.pendingMoveLearnings.length > 0 ? "move-replace-select" : "ended",
      player: {
        ...this.state.player,
        pokemon: nextActivePokemon,
        party: nextParty,
      },
      messageQueue:
        this.pendingMoveLearnings.length > 0 ? [message] : appendBattleEndConfirmMessage([message]),
    });
    this.synchronizeWildMoveChoices();
    this.saveTournamentProgressionAfterChoices();
  }

  private skipMoveReplacement(pending = this.pendingMoveLearnings.shift()): void {
    if (!pending) {
      this.setBattleState({ ...this.state, phase: "ended" });
      return;
    }

    if (this.savedWildSettlement) resolveLeagueWildMoveLearning(this.gameStateStore, pending, null);
    this.selectedMoveIndex = 0;
    this.setBattleState({
      ...this.state,
      phase: this.pendingMoveLearnings.length > 0 ? "move-replace-select" : "ended",
      messageQueue:
        this.pendingMoveLearnings.length > 0
          ? [formatSkippedMoveMessage(pending.pokemonName, pending.newMove.name)]
          : appendBattleEndConfirmMessage([
              formatSkippedMoveMessage(pending.pokemonName, pending.newMove.name),
            ]),
    });
    this.saveTournamentProgressionAfterChoices();
  }

  private toMoveLearningSummary(learning: {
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
  private getVisibleLearnedMove(): MoveLearningSummary | null {
    return this.learnedMovesByMessage.get(this.state.messageQueue[0] ?? "") ?? null;
  }
  private getMoveSelectionPokemon(): BattlePokemon {
    const pending =
      this.state.phase === "move-replace-select" ? this.getCurrentPendingMoveLearning() : null;
    return (
      (pending
        ? this.state.player.party.find(function targetSlot(slot) {
            return slot.slotIndex === pending.slotIndex;
          })?.pokemon
        : null) ?? this.state.player.pokemon
    );
  }
  private getCurrentPendingMoveLearning(): PendingMoveLearning | null {
    return this.pendingMoveLearnings[0] ?? null;
  }

  private synchronizeWildMoveChoices(): void {
    if (
      this.state.battleKind !== "wild" ||
      !this.state.returnToWorld ||
      !this.multiplayerRoom?.synchronizePartyForTournament
    )
      return;
    this.state = settleBattleToWorld({
      state: this.state,
      store: this.gameStateStore,
      completedCompetitiveBattle: false,
      authoritative: false,
      persistPosition: false,
      soloChallenge: false,
      recoveryPosition: this.state.returnToWorld,
      nowMs: Date.now(),
    }).state;
    const player = this.gameStateStore.getCurrentLocalPlayer();
    void this.multiplayerRoom
      .synchronizePartyForTournament({
        sessionId: this.multiplayerRoom.sessionId,
        playerId: player.playerId,
        displayName: player.displayName,
        map: player.position.mapKey,
        ...player.position,
        activePartySlotIndex: player.activePartySlotIndex,
        party: player.party,
      })
      .catch(() => {
        /* The room retains and retries the latest publication. */
      });
  }

  private updateMoveLearningDeadline(): boolean {
    if (this.moveLearningEndsAtMs === null || this.returningToWorld) return false;
    const now = this.multiplayerRoom?.getServerNowMs?.() ?? Date.now();
    const seconds = Math.max(0, Math.ceil((this.moveLearningEndsAtMs - now) / 1000));
    if (seconds === 0) {
      const deferred = this.savedWildSettlement
        ? this.pendingMoveLearnings.length > 0
        : this.deferUnchosenTournamentMoves();
      this.pendingMoveLearnings = [];
      this.pendingEvolutionTransitions = [];
      this.moveReplacementConfirmation = null;
      this.moveLearningEndsAtMs = null;
      this.setBattleState({ ...this.state, phase: "ended", messageQueue: [] });
      dispatchPokeLoungeNotice(this.ownerDocument, {
        message: deferred
          ? "기술 선택 시간이 끝났습니다. 고르지 못한 기술은 필드로 돌아가면 다시 고를 수 있습니다."
          : "기술 선택 시간이 끝났습니다. 선택하지 않은 기술은 배우지 않습니다.",
        tone: "info",
      });
      this.returnToWorld();
      return true;
    }
    if (seconds !== this.moveLearningRemainingSeconds) {
      this.moveLearningRemainingSeconds = seconds;
      this.render();
    }
    return false;
  }

  /** Tournament moves left unchosen at the deadline are offered again once the field reopens. */
  private deferUnchosenTournamentMoves(): boolean {
    if (!this.pendingTournamentReturnKey || this.authoritativeSpectating) return false;
    const party = this.gameStateStore.getCurrentLocalPlayer().party;
    const learnings = this.pendingMoveLearnings.flatMap(pending => {
      const pokemon = party.find(slot => slot.slotIndex === pending.slotIndex)?.pokemon;
      const pokemonKey = pokemon ? getPokemonIdentityKey(pokemon) : null;
      const { id, name, pp, maxPp } = pending.newMove;
      return pokemonKey ? [{ pokemonKey, move: { id, name, pp, maxPp } }] : [];
    });
    if (learnings.length === 0) return false;
    this.gameStateStore.deferMoveLearnings(learnings);
    return true;
  }

  private goBack(): void {
    if (this.moveReplacementConfirmation) {
      this.moveReplacementConfirmation = null;
      this.render();
      return;
    }
    if (isForcedPartySwitch(this.state)) {
      return;
    }

    if (
      this.state.phase === "move-select" ||
      this.state.phase === "move-replace-select" ||
      this.state.phase === "party-select" ||
      this.state.phase === "bag-select"
    ) {
      if (this.state.phase === "move-replace-select") {
        this.skipMoveReplacement();
        return;
      }

      this.setBattleState({
        ...this.state,
        phase: this.state.pendingBattleItemId ? "bag-select" : "command",
        pendingBattleItemId: null,
      });
    }
  }

  private updateCommandSelection(): void {
    if (this.usesMobileBattleDeck()) {
      const directions = [
        ["left", "ArrowLeft", "KeyA"],
        ["right", "ArrowRight", "KeyD"],
        ["up", "ArrowUp", "KeyW"],
        ["down", "ArrowDown", "KeyS"],
      ] as const;
      for (const [direction, arrow, letter] of directions) {
        if (!consumeVirtualGamepadPress(direction) && !this.keyboard.consume(arrow, letter))
          continue;
        this.selectedCommandIndex = moveBattlePadCommandSelection(
          COMMANDS.map(command => command.command),
          this.selectedCommandIndex,
          direction,
        );
        this.render();
      }
      return;
    }
    if (consumeVirtualGamepadPress("left") || this.keyboard.consume("ArrowLeft", "KeyA")) {
      this.selectedCommandIndex =
        this.selectedCommandIndex % 2 === 1
          ? this.selectedCommandIndex - 1
          : this.selectedCommandIndex;
      this.render();
    }
    if (consumeVirtualGamepadPress("right") || this.keyboard.consume("ArrowRight", "KeyD")) {
      this.selectedCommandIndex =
        this.selectedCommandIndex % 2 === 0
          ? Math.min(COMMANDS.length - 1, this.selectedCommandIndex + 1)
          : this.selectedCommandIndex;
      this.render();
    }
    if (consumeVirtualGamepadPress("up") || this.keyboard.consume("ArrowUp", "KeyW")) {
      this.selectedCommandIndex =
        this.selectedCommandIndex >= 2 ? this.selectedCommandIndex - 2 : this.selectedCommandIndex;
      this.render();
    }
    if (consumeVirtualGamepadPress("down") || this.keyboard.consume("ArrowDown", "KeyS")) {
      this.selectedCommandIndex =
        this.selectedCommandIndex < 2
          ? Math.min(COMMANDS.length - 1, this.selectedCommandIndex + 2)
          : this.selectedCommandIndex;
      this.render();
    }
  }

  private updateMoveSelection(): void {
    if (this.moveReplacementConfirmation || this.state.messageQueue.length > 0) return;
    const maxMoveIndex = Math.max(0, this.getMoveSelectionPokemon().moves.length - 1);

    if (consumeVirtualGamepadPress("left") || this.keyboard.consume("ArrowLeft", "KeyA")) {
      this.selectedMoveIndex =
        this.selectedMoveIndex % 2 === 1 ? this.selectedMoveIndex - 1 : this.selectedMoveIndex;
      this.render();
    }
    if (consumeVirtualGamepadPress("right") || this.keyboard.consume("ArrowRight", "KeyD")) {
      this.selectedMoveIndex =
        this.selectedMoveIndex % 2 === 0
          ? Math.min(maxMoveIndex, this.selectedMoveIndex + 1)
          : this.selectedMoveIndex;
      this.render();
    }
    if (consumeVirtualGamepadPress("up") || this.keyboard.consume("ArrowUp", "KeyW")) {
      this.selectedMoveIndex =
        this.selectedMoveIndex >= 2 ? this.selectedMoveIndex - 2 : this.selectedMoveIndex;
      this.render();
    }
    if (consumeVirtualGamepadPress("down") || this.keyboard.consume("ArrowDown", "KeyS")) {
      this.selectedMoveIndex =
        this.selectedMoveIndex < 2
          ? Math.min(maxMoveIndex, this.selectedMoveIndex + 2)
          : this.selectedMoveIndex;
      this.render();
    }
  }

  private updatePartySelection(): void {
    if (consumeVirtualGamepadPress("left") || this.keyboard.consume("ArrowLeft", "KeyA")) {
      this.movePartySelection("left");
    }
    if (consumeVirtualGamepadPress("right") || this.keyboard.consume("ArrowRight", "KeyD")) {
      this.movePartySelection("right");
    }
    if (consumeVirtualGamepadPress("up") || this.keyboard.consume("ArrowUp", "KeyW")) {
      this.movePartySelection("up");
    }
    if (consumeVirtualGamepadPress("down") || this.keyboard.consume("ArrowDown", "KeyS")) {
      this.movePartySelection("down");
    }
  }

  private movePartySelection(direction: "up" | "down" | "left" | "right"): void {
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

    this.fullRenderCount += 1;
    for (const side of ["opponent", "player"] as const) {
      const pokemon = this.state[side].pokemon;
      this.cryTracker.update(
        side,
        `${this.state[side].activePartySlotIndex}:${pokemon.speciesId}`,
        canPokemonBattle(pokemon) ? pokemon.speciesId : null,
      );
    }
    this.publishBattleUiState();
    this.publishAccessibleStatus();
  }

  private publishAccessibleStatus(): void {
    const playerPokemon = this.state.player.pokemon;
    const opponentPokemon = this.state.opponent.pokemon;
    const gameState = this.gameStateStore.getState();
    const healthSummary = this.authoritativeSpectating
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
      const pending = this.getCurrentPendingMoveLearning();
      const move = this.getMoveSelectionPokemon().moves[this.selectedMoveIndex];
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
        ? `선두 포켓몬이 쓰러져 반드시 교체해야 합니다. ${selectionSummary}`
        : selectionSummary;
    }

    const nextStatus = `${healthSummary} ${interactionSummary}`.trim();

    if (nextStatus === this.lastAccessibleStatus) {
      return;
    }

    this.lastAccessibleStatus = nextStatus;
    dispatchPokeLoungeAccessibleStatus(this.ownerDocument, nextStatus);
  }

  private getVisibleBattleMessage(): string | null {
    if (this.authoritativeProjection && this.battleEntrancePlaying) {
      return this.getBattleStatusCopy().preparing;
    }

    if (this.authoritativeProjection && this.activeBattleEffect) {
      const cue = this.activeBattleEffect.cue;
      const name = this.state[cue.source].pokemon.name;
      if (cue.kind === "move") {
        return cue.effectMessage && this.activeBattleEffect.progress >= 0.3
          ? cue.effectMessage
          : `${name}의 ${getRuntimeMoveName(cue.moveId)}!`;
      }
      if (cue.effectMessage) return cue.effectMessage;
      const subject = withTopicParticle(name);
      if (cue.status === "poisoned" || cue.status === "badlyPoisoned")
        return cue.damage > 0 ? `${subject} 독에 의한 데미지를 입었다!` : `${subject} 독에 걸렸다!`;
      if (cue.status === "burned")
        return cue.damage > 0
          ? `${subject} 화상에 의한 데미지를 입었다!`
          : `${subject} 화상을 입었다!`;
      if (cue.status === "paralyzed" && cue.damage === 0) return `${subject} 마비 상태다!`;
      if (cue.damage > 0) return `${name}에게 추가 데미지!`;
    }
    const party = this.gameStateStore.getCurrentLocalPlayer().party;
    return formatBattleResultMessage(
      this.state,
      // A saved result already counts the capture in the party, so use where it actually went.
      this.savedWildSettlement
        ? !this.savedWildSettlement.boxedPokemon
        : party.filter(slot => slot.pokemon).length < PLAYER_PARTY_SLOT_COUNT,
    );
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

  private getHitRenderEffect(side: BattleHpSide): { alpha: number; offsetX: number } {
    const effect = this.hitEffects[side];
    if (!effect.tween) return { alpha: 1, offsetX: 0 };
    return getRomHitFrame(effect.progress * ROM_HIT_DURATION_MS, this.prefersReducedMotion());
  }

  private getCaptureOpponentRenderEffect(): { alpha: number; scale: number } {
    const attempt = this.captureAnimationAttempt;
    if (!attempt) return { alpha: 1, scale: 1 };
    const frame = resolveRomCaptureAnimationFrame(
      clampUnit(this.captureAnimationProgress),
      attempt.shakes,
      attempt.caught,
    );
    return { alpha: frame.opponentAlpha, scale: frame.opponentScale };
  }

  private getBattlePartySlotViews(): BattlePartySlotView[] {
    const views = createBattlePartySlotViews({
      activePartySlotIndex: this.state.player.activePartySlotIndex,
      panel: BATTLE_LAYOUT.partyWindow,
      party: this.state.player.party,
      selectedPartySlotIndex: this.selectedPartySlotIndex,
    });
    const itemId = this.state.pendingBattleItemId;
    const request = this.getCurrentActionRequest();
    return views.map(view => ({
      ...view,
      canSwitch: itemId
        ? Boolean(
            view.pokemon &&
            canUseGen4ItemOnMember(RUNTIME_ITEM_ROM_IDS[itemId as RuntimeItemId], view.pokemon),
          )
        : request
          ? request.switchSlots.includes(view.slotIndex)
          : view.canSwitch,
    }));
  }

  private getVisibleBattleSlot(side: "player" | "opponent", state = this.state): number {
    const snapshot = state.messageHpSnapshots?.[0];
    return (
      (side === "player" ? snapshot?.playerPartySlotIndex : snapshot?.opponentPartySlotIndex) ??
      state[side].activePartySlotIndex
    );
  }
  private getVisibleBattlePokemon(side: "player" | "opponent", state = this.state): BattlePokemon {
    return (
      state[side].party.find(slot => slot.slotIndex === this.getVisibleBattleSlot(side, state))
        ?.pokemon ?? state[side].pokemon
    );
  }
  private getCurrentActionRequest() {
    return this.authoritativeProjection && this.authoritativeOwnPlayerId
      ? this.authoritativeProjection.currentState.playersById[this.authoritativeOwnPlayerId]
          ?.actionRequest
      : this.state.gen4Requests?.[0];
  }
  private isMoveUnavailable(move: BattleMove): boolean {
    const request = this.getCurrentActionRequest();
    return request
      ? !request.moves.some(m => m.moveId === move.id && !m.disabled && m.pp > 0)
      : move.pp <= 0 || move.competitiveEffectSupport === "unsupported-primary";
  }
  private throwPokeball(): BattleScreenState {
    const bagState = chooseBattleCommand(this.state, "bag");
    const thrown = executeBattleChoice(
      bagState,
      { kind: "item", itemId: "pokeball" },
      this.gameStateStore,
    ).state;
    // A throw the rules refuse answers with a message only; without this the battle would
    // stay on the bag list, which no longer has anything to pick.
    return thrown.phase === "bag-select" ? { ...thrown, phase: "command" } : thrown;
  }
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

function createBattleHitEffects(): BattleHitEffects {
  return {
    opponent: {
      progress: 0,
      startedCount: 0,
      tween: null,
    },
    player: {
      progress: 0,
      startedCount: 0,
      tween: null,
    },
  };
}
