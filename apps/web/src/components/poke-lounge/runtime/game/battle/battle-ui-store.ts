import type { PokemonGender } from "@poke-lounge/battle/adventure/battle/pokemon-gender";
import type { ShortcutGuideInputMode } from "../ui/shortcut-guide";
import type { MobileBattleUiAction, MobileBattleUiState } from "../ui/mobile-battle-ui";
import type { BattleKind, BattlePhase, BattlePokemonStatus, BattleSpriteRef } from "./battle-types";

export interface BattleSpritePresentation {
  effectOriginX?: number;
  effectOriginY?: number;
  effectRotation?: number;
  effectTint?: string | null;
  alpha: number;
  height: number;
  sprite: BattleSpriteRef;
  tint: "white" | null;
  width: number;
  x: number;
  y: number;
}

export interface BattleCombatantPresentation {
  gender?: PokemonGender;
  experience?: import("./battle-experience").BattleExperienceProgress;
  /** Set once the Pokémon starts to faint; it stays set until another one takes the field. */
  faint?: import("./faint-presentation").BattleFaintFrame | null;
  activeSlotIndex?: number;
  healing?: boolean;
  currentHp: number;
  displayName: string;
  displayedHp: number;
  level: number;
  maxHp: number;
  name: string;
  sprite: BattleSpritePresentation;
  /** Its own picture while Substitute or Transform shows another one in `sprite`. */
  ownSprite?: BattleSpriteRef;
  status: BattlePokemonStatus;
}

export interface BattleCapturePresentation {
  ballAlpha: number;
  ballItemId: string;
  ballRotation: number;
  ballX: number;
  ballY: number;
  caught: boolean;
  resultProgress: number | null;
  showBall: boolean;
}

export interface BattleEvolutionPresentation {
  flashAlpha: number;
  progress: number;
  silhouetteAlpha: number;
  sprite: BattleSpritePresentation;
}

export interface BattlePresentationState {
  /** How white the stage has turned after the player's last Pokémon fainted, from 0 to 1. */
  blackout: number;
  opponentParty:
    import("@/features/poke-lounge/presentation/battle/opponent-party").OpponentPartySummary | null;
  effect?: import("./move-animation-model").ActiveBattleEffect | null;
  effectStartedCount?: number;
  authoritative: {
    connectionStatus: string;
    inputPending: boolean;
    spectating: boolean;
  };
  battleKind: BattleKind;
  capture: BattleCapturePresentation | null;
  entrance: { active: boolean; progress: number };
  evolution: BattleEvolutionPresentation | null;
  help: { inputMode: ShortcutGuideInputMode; open: boolean };
  message: string | null;
  opponent: BattleCombatantPresentation;
  phase: BattlePhase;
  player: BattleCombatantPresentation;
}

export interface BattleUiSnapshot {
  controls: MobileBattleUiState | null;
  presentation: BattlePresentationState | null;
}

export interface BattleUiStore {
  clear(): void;
  dispatch(action: MobileBattleUiAction): void;
  getSnapshot(): BattleUiSnapshot;
  publish(snapshot: BattleUiSnapshot): void;
  publishPresentation(presentation: BattlePresentationState): void;
  setActionHandler(handler: ((action: MobileBattleUiAction) => void) | null): void;
  subscribe(listener: () => void): () => void;
}

const emptySnapshot = (): BattleUiSnapshot => ({ controls: null, presentation: null });

export function createBattleUiStore(): BattleUiStore {
  let snapshot = emptySnapshot();
  let actionHandler: ((action: MobileBattleUiAction) => void) | null = null;
  const listeners = new Set<() => void>();
  const publish = (next: BattleUiSnapshot) => {
    snapshot = next;
    listeners.forEach(function visitItem(listener) {
      return listener();
    });
  };

  return {
    clear() {
      actionHandler = null;
      publish(emptySnapshot());
    },
    dispatch(action) {
      actionHandler?.(action);
    },
    getSnapshot() {
      return snapshot;
    },
    publish,
    publishPresentation(presentation) {
      publish({ ...snapshot, presentation });
    },
    setActionHandler(handler) {
      actionHandler = handler;
    },
    subscribe(listener) {
      listeners.add(listener);
      return function callback() {
        return listeners.delete(listener);
      };
    },
  };
}
