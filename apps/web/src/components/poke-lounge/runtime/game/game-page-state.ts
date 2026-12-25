import type { PokeLoungeRuntimeAssets } from "./assets/poke-lounge-runtime-assets";
import type { GameBootstrapData, StarterPokemon } from "../types";
import type { PokeLoungeErrorCode } from "../../poke-lounge-error-codes";
import type { RoomEntryIntent } from "./network/room-entry";
import type { RoomEntrySelection } from "./network/room-entry-screen";
import type { StoredServerRoomResume } from "./network/server-room-identity";
import type { WebRtcRoom } from "./network/web-rtc-room";
import type { RoomLobbyRuntimeState } from "./ui/room-lobby-screen";
import type { WorldFrameStore } from "./world/world-frame-store";
import type { WorldMapModel, WorldPlayerAtlasModel } from "./world/world-map-model";
import type { WorldUiStore } from "./world/world-ui-store";
import type { GameStateStore } from "./state/game-state-store";
import type { VirtualGamepadController } from "./input/virtual-gamepad";
import type { BattleUiStore } from "./battle/battle-ui-store";

interface PokeLoungeGameplayRuntimeControls {
  battle: {
    uiStore: BattleUiStore;
  };
  roomLeave?: {
    label: string;
    onRequest(): void;
  };
  webRtc?: {
    room: WebRtcRoom;
    onLeave(): void;
  };
  world?: {
    roomEntry: RoomEntryIntent;
    atlas: WorldPlayerAtlasModel;
    assets: PokeLoungeRuntimeAssets;
    competitiveRoundsEnabled: boolean;
    onPreparationReady?: (roundIndex: number) => Promise<void>;
    frameStore: WorldFrameStore;
    gameStateStore: GameStateStore;
    input: VirtualGamepadController;
    model: WorldMapModel;
    uiStore: WorldUiStore;
  };
}

export type PokeLoungeGameplayRuntimeState = PokeLoungeGameplayRuntimeControls &
  ({ phase: "world" | "battle" } | ({ phase: "lobby" } & RoomLobbyRuntimeState));

export type PokeLoungeRuntimeState =
  | { phase: "hydrating" }
  | {
      phase: "entry";
      screen: "room";
      currentUrl: URL;
      initialDisplayName: string;
      openCreateRoom?: boolean;
      roomResume?: {
        resume: StoredServerRoomResume;
        accountId?: string;
        onResume(): void;
        onDiscard(): void;
      };
      localTestMode?: {
        active: boolean;
        onExit(): void;
        onStart(): void;
      };
      onSelect(selection: RoomEntrySelection): void;
    }
  | {
      phase: "entry";
      screen: "direct-multiplayer";
      roomCode: string;
      currentUrl: URL;
      initialDisplayName: string;
      onSubmit(displayName: string): void;
    }
  | {
      phase: "starter";
      bootstrap: GameBootstrapData;
      onSelect(starter: StarterPokemon): void;
    }
  | {
      phase: "loading";
      progress: { loaded: number; total: number; ratio: number };
    }
  | PokeLoungeGameplayRuntimeState
  | { phase: "result" }
  | {
      phase: "error";
      title?: string;
      description: string;
      errorCode: PokeLoungeErrorCode;
      retryKind?: "reconnect";
      onRetry?: () => void | Promise<boolean>;
      onReturnToEntry(): void;
    };

export function isGameplayState(
  state: PokeLoungeRuntimeState,
): state is PokeLoungeGameplayRuntimeState {
  return state.phase === "world" || state.phase === "battle" || state.phase === "lobby";
}

export function isFieldOrBattleState(
  state: PokeLoungeRuntimeState,
): state is Extract<PokeLoungeGameplayRuntimeState, { phase: "world" | "battle" }> {
  return state.phase === "world" || state.phase === "battle";
}
