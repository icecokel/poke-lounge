"use client";

import { MobileSettingsScreen, type MobileSettingsProps } from "./mobile-settings-screen";
import { useSiteGnb } from "../ui/site-gnb";

import { useEffect, useRef, useSyncExternalStore } from "react";
import type { PokeLoungeCopy } from "../poke-lounge-copy";
import { primePokeLoungeAudio } from "../runtime/game/audio/poke-lounge-audio";

import type { BattleUiStore } from "../runtime/game/battle/battle-ui-store";
import type { MobileWorldUiAction } from "../runtime/game/ui/mobile-world-ui";
import type { WorldUiStore } from "../runtime/game/world/world-ui-store";
import {
  resetVirtualGamepad,
  virtualGamepadController,
  type VirtualGamepadController,
} from "../runtime/game/input/virtual-gamepad";
import { MobileBattleDeck } from "./mobile-battle-deck";
import { MobileExploreDeck, MobilePadVolumeButton } from "./mobile-explore-deck";
import { MobileWorldScreen } from "./mobile-world-screen";
import { MobilePlayStatus } from "./mobile-play-status";
import { getMobileUiCopy } from "./mobile-ui-copy";
import type { GameStateStore } from "../runtime/game/state/game-state-store";
import {
  localizeMobileWorldUiState,
  localizeRuntimeText,
} from "../runtime/game/i18n/runtime-game-localization";

type MobileScene = "battle" | "world" | null;

const subscribeToNothing = () => function callback() {};

export interface MobileGameShellProps {
  lobby?: boolean;
  gameStateStore?: GameStateStore;
  competitive?: boolean;
  activeScene: MobileScene;
  battleUiStore?: BattleUiStore;
  copy: PokeLoungeCopy;
  onOpenSettings(): void;
  settings: MobileSettingsProps;
  worldInput?: VirtualGamepadController;
  worldUiStore?: WorldUiStore;
}

export function MobileGameShell({
  lobby = false,
  gameStateStore,
  competitive = false,
  activeScene,
  battleUiStore,
  copy,
  onOpenSettings,
  settings,
  worldInput = virtualGamepadController,
  worldUiStore,
}: MobileGameShellProps) {
  const rawWorldState = useSyncExternalStore(
    worldUiStore?.subscribe ?? subscribeToNothing,
    function callback() {
      return worldUiStore?.getSnapshot().mobile ?? null;
    },
    function callback() {
      return null;
    },
  );
  const worldState = rawWorldState ? localizeMobileWorldUiState(rawWorldState, copy.locale) : null;
  const interactionPrompt = useSyncExternalStore(
    worldUiStore?.subscribe ?? subscribeToNothing,
    () => worldUiStore?.getSnapshot().interactionPrompt ?? null,
    () => null,
  );
  const interactionTarget = interactionPrompt?.split(" · ").slice(1).join(" · ");

  // Field and battle are in game: the site bar steps aside (the lobby keeps it).
  useSiteGnb(lobby ? null : { hidden: true }, 1);
  const sceneContext = activeScene;
  const previousContext = useRef(sceneContext);
  const { open: settingsOpen, onClose: closeSettings } = settings;
  useEffect(() => {
    if (previousContext.current !== sceneContext && settingsOpen) closeSettings();
    previousContext.current = sceneContext;
  }, [sceneContext, settingsOpen, closeSettings]);

  const dispatchWorldAction = (action: MobileWorldUiAction) => {
    worldInput.reset();
    void primePokeLoungeAudio();
    worldUiStore?.dispatch(action);
  };
  const isWorldSceneOpen = activeScene === "world" && worldState && worldState.screen !== "explore";
  const activePokemon = worldState?.party.find(pokemon => pokemon.isActive && !pokemon.isEmpty);
  const openHelp = () => {
    settings.onClose();
    if (activeScene === "world") dispatchWorldAction({ type: "open-help" });
    else {
      resetVirtualGamepad();
      battleUiStore?.dispatch({ type: "toggle-help" });
    }
  };
  return (
    <>
      {!lobby ? (
        <>
          <MobilePlayStatus
            copy={copy}
            gameStateStore={gameStateStore}
            battleUiStore={battleUiStore}
            competitive={competitive}
            activeScene={activeScene}
            onMenu={() => {
              worldInput.reset();
              resetVirtualGamepad();
              onOpenSettings();
            }}
          />
          <section
            className="relative z-40 grid min-h-0 grid-rows-[minmax(0,1fr)] overflow-hidden select-none border-t-2 border-[rgb(23_35_28_/_66%)] bg-[radial-gradient(circle_at_12%_20%,rgb(255_255_255_/_54%)_0_1px,transparent_1.5px),linear-gradient(180deg,#e9f1df_0%,#d6e5d1_100%)] bg-[length:12px_12px,auto] text-[#17201a] [container-name:poke-controller] [container-type:inline-size]"
            aria-label={
              activeScene === "battle" ? copy.mobile.battleDeckLabel : copy.mobile.exploreDeckLabel
            }
            data-poke-lounge-mobile-control-dock="true"
          >
            {activeScene === "battle" ? (
              <MobileBattleDeck copy={copy} uiStore={battleUiStore} useDockForTasks />
            ) : (
              <MobileExploreDeck
                copy={copy}
                input={worldInput}
                onAction={dispatchWorldAction}
                volume={
                  <MobilePadVolumeButton
                    percent={settings.volumePercent}
                    label={settings.volumeAriaLabel}
                    onClick={settings.onVolumeCycle}
                  />
                }
                activePokemon={activePokemon}
                interactStatus={{
                  ready: Boolean(interactionPrompt),
                  label: interactionTarget
                    ? localizeRuntimeText(interactionTarget, copy.locale)
                    : getMobileUiCopy(copy.locale).talkNoTarget,
                }}
              />
            )}
          </section>
        </>
      ) : null}
      {isWorldSceneOpen ? (
        <MobileWorldScreen
          copy={copy}
          onAction={dispatchWorldAction}
          state={worldState}
          gameStateStore={gameStateStore}
          competitive={competitive}
        />
      ) : null}
      <MobileSettingsScreen
        lobby={lobby}
        copy={copy}
        {...settings}
        onOpenHelp={activeScene ? openHelp : undefined}
        gameStateStore={gameStateStore}
        battleUiStore={battleUiStore}
        competitive={competitive}
      />
    </>
  );
}
