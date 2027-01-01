"use client";
import {
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type KeyboardEventHandler,
  type ReactNode,
} from "react";
import {
  MOBILE_PAD_VOLUME_BUTTON,
  MobileExploreDeck,
} from "@/components/poke-lounge/mobile/mobile-explore-deck";
import { MobileWorldScreen } from "@/components/poke-lounge/mobile/mobile-world-screen";
import { LeagueVolumeButton } from "../shell/league-volume";
import { MobileBattleDeck } from "@/components/poke-lounge/mobile/mobile-battle-deck";
import { bindMobileViewport } from "@/components/poke-lounge/mobile/mobile-viewport";
import { GAME_FULLSCREEN_STATE_EVENT } from "@/components/poke-lounge/runtime/web-fullscreen";
import { primePokeLoungeAudio } from "@/components/poke-lounge/runtime/game/audio/poke-lounge-audio";
import { virtualGamepadController } from "@/components/poke-lounge/runtime/game/input/virtual-gamepad";
import {
  localizeMobileWorldUiState,
  localizeRuntimeText,
} from "@/components/poke-lounge/runtime/game/i18n/runtime-game-localization";
import type { BattleUiStore } from "@/components/poke-lounge/runtime/game/battle/battle-ui-store";
import type { WorldUiStore } from "@/components/poke-lounge/runtime/game/world/world-ui-store";
import type { MobileWorldUiAction } from "@/components/poke-lounge/runtime/game/ui/mobile-world-ui";
import type { PokeLoungeCopy } from "@/components/poke-lounge/poke-lounge-copy";
import type { GameStateStore } from "@/features/poke-lounge/contracts/game-state";

import { cn } from "@/lib/utils";
import { useSiteGnb } from "@/components/poke-lounge/ui/site-gnb";
import { growthCopy } from "./copy";
import {
  MOBILE_SHELL_BASE,
  MOBILE_SHELL_POSITION,
  MOBILE_SHELL_CONTENT,
  MOBILE_SHELL_DESKTOP,
  MOBILE_PLAY_GRID,
  MOBILE_PLAY_CHILDREN,
} from "@/components/poke-lounge/mobile/mobile-play-shell";

export const MOBILE_FRAME =
  "relative col-start-1 row-start-2 h-[var(--poke-lounge-layout-frame-height,100%)] w-[var(--poke-lounge-layout-frame-width,100%)] max-h-full max-w-full aspect-[4/3] self-center justify-self-center overflow-hidden bg-[var(--rom-screen-background)] outline-none";

export function LeagueMobileFieldNotice({
  children,
  coversDock,
}: {
  children: ReactNode;
  /** Takes the control dock's place too, for a notice that has nothing below it. */
  coversDock?: boolean;
}) {
  return (
    <div
      className={cn(coversDock ? "relative col-[1/-1] row-[2/-1] min-h-0" : MOBILE_FRAME, "z-50")}
    >
      {/* The site's keep-all leaves Japanese no line break of its own, even before a full stop. */}
      <div className="absolute inset-0 overflow-auto bg-[#fffdf0] p-3 text-[#17231c] [&:lang(ja)]:[word-break:normal]">
        {children}
      </div>
    </div>
  );
}

export function LeagueMobileFieldShell({ children }: { children: ReactNode }) {
  const shell = useRef<HTMLDivElement>(null);
  // The field and its battles are in game: no site bar while the shell is up.
  useSiteGnb({ hidden: true }, 1);
  useLayoutEffect(() => {
    if (!shell.current) return;
    const binding = bindMobileViewport(shell.current, {
      fullscreenEvent: GAME_FULLSCREEN_STATE_EVENT,
    });
    // Mobile browsers paint the page background under their toolbars (and where they slide
    // away); keep that area the shell colour instead of a white strip below the game.
    const root = shell.current.ownerDocument.documentElement;
    const previousBackground = root.style.backgroundColor;
    root.style.backgroundColor = "#17201a";
    return () => {
      binding.dispose();
      root.style.backgroundColor = previousBackground;
    };
  }, []);
  return (
    <>
      <div className="fixed inset-0 z-[59] bg-[#17201a]" aria-hidden="true" />
      <div
        ref={shell}
        className={cn(
          MOBILE_SHELL_BASE,
          MOBILE_SHELL_POSITION,
          MOBILE_SHELL_CONTENT,
          MOBILE_SHELL_DESKTOP,
          MOBILE_PLAY_GRID,
          MOBILE_PLAY_CHILDREN,
          "z-[60]",
        )}
        data-testid="poke-lounge-page"
        data-poke-lounge-mobile-shell="true"
        data-poke-lounge-play-layout="true"
        data-poke-lounge-league-mobile-field="true"
        data-poke-lounge-controller-fill="true"
      >
        {children}
      </div>
    </>
  );
}

type MobileWorldProps = { copy: PokeLoungeCopy; uiStore: WorldUiStore };
function useMobileWorld({ copy, uiStore }: MobileWorldProps) {
  const raw = useSyncExternalStore(
    uiStore.subscribe,
    () => uiStore.getSnapshot().mobile,
    () => null,
  );
  const state = raw ? localizeMobileWorldUiState(raw, copy.locale) : null;
  const dispatch = (action: MobileWorldUiAction) => {
    virtualGamepadController.reset();
    void primePokeLoungeAudio();
    uiStore.dispatch(action);
  };
  return { state, dispatch };
}

function LeagueMobileDock({
  label,
  children,
  inert,
  onKeyDownCapture,
}: {
  label: string;
  children: ReactNode;
  inert?: boolean;
  onKeyDownCapture?: KeyboardEventHandler<HTMLElement>;
}) {
  return (
    <section
      className="relative z-40 grid min-h-0 grid-rows-[minmax(0,1fr)] overflow-hidden select-none border-t-2 border-[rgb(23_35_28_/_66%)] bg-[radial-gradient(circle_at_12%_20%,rgb(255_255_255_/_54%)_0_1px,transparent_1.5px),linear-gradient(180deg,#e9f1df_0%,#d6e5d1_100%)] bg-[length:12px_12px,auto] text-[#17201a] [&_[data-selected=true]]:outline-3 [&_[data-selected=true]]:outline-[#18364d] [&_[data-selected=true]]:outline-offset-[-5px] [container-name:poke-controller] [container-type:inline-size]"
      data-poke-lounge-mobile-control-dock="true"
      inert={inert}
      onKeyDownCapture={onKeyDownCapture}
      aria-label={label}
    >
      {children}
    </section>
  );
}

/** While a trainer talks they cannot move, so the conversation takes the control dock's place. */
export function LeagueMobileTalkDock({ label, children }: { label: string; children: ReactNode }) {
  return <LeagueMobileDock label={label}>{children}</LeagueMobileDock>;
}

export function LeagueMobileBattleDock({
  copy,
  battleStore,
  inert,
  idle,
}: {
  copy: PokeLoungeCopy;
  battleStore: BattleUiStore;
  inert?: boolean;
  /** Leaves the dock empty: nothing is being processed and nothing can be chosen. */
  idle?: boolean;
}) {
  return (
    <LeagueMobileDock
      label={copy.mobile.battleDeckLabel}
      inert={inert}
      onKeyDownCapture={event => {
        if (
          !battleStore.getSnapshot().controls?.isHelpOpen ||
          !["KeyH", "Enter", "Space", "KeyZ", "Escape", "Backspace", "KeyX"].includes(event.code)
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) battleStore.dispatch({ type: "toggle-help" });
      }}
    >
      {!idle && <MobileBattleDeck copy={copy} uiStore={battleStore} moveDescriptions="compact" />}
    </LeagueMobileDock>
  );
}

export function LeagueMobileExploreDock({
  inert,
  ...props
}: MobileWorldProps & {
  inert?: boolean;
}) {
  const { state, dispatch } = useMobileWorld(props);
  const activePokemon = state?.party.find(pokemon => pokemon.isActive && !pokemon.isEmpty);
  const prompt = useSyncExternalStore(
    props.uiStore.subscribe,
    () => props.uiStore.getSnapshot().interactionPrompt,
    () => null,
  );
  const growth = growthCopy(props.copy.locale);
  // The prompt reads "<key> · <target>"; the target alone says who the talk button reaches.
  const target = prompt?.split(" · ").slice(1).join(" · ").trim();
  const interactStatus = prompt
    ? {
        ready: true,
        label: target ? localizeRuntimeText(target, props.copy.locale) : growth.talkReady,
      }
    : { ready: false, label: growth.talkNone };
  return (
    <LeagueMobileDock inert={inert} label={props.copy.mobile.exploreDeckLabel}>
      <MobileExploreDeck
        copy={props.copy}
        input={virtualGamepadController}
        onAction={dispatch}
        volume={
          <LeagueVolumeButton locale={props.copy.locale} className={MOBILE_PAD_VOLUME_BUTTON} />
        }
        activePokemon={activePokemon}
        interactStatus={interactStatus}
      />
    </LeagueMobileDock>
  );
}

export function LeagueMobileWorldTask({
  battle,
  store,
  ...props
}: MobileWorldProps & {
  battle: boolean;
  store: GameStateStore;
}) {
  const { state, dispatch } = useMobileWorld(props);
  return !battle && state && state.screen !== "explore" ? (
    <MobileWorldScreen copy={props.copy} onAction={dispatch} state={state} gameStateStore={store} />
  ) : null;
}
