"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { BattleScreen } from "@/components/poke-lounge/runtime/game/battle/battle-screen";
import { createBattleUiStore } from "@/components/poke-lounge/runtime/game/battle/battle-ui-store";
import { RuntimeKeyboard } from "@/components/poke-lounge/runtime/game/runtime-input";
import { primePokeLoungeAudio } from "@/components/poke-lounge/runtime/game/audio/poke-lounge-audio";
import { MobileBattleDeck } from "@/components/poke-lounge/mobile/mobile-battle-deck";
import { getPokeLoungeCopy } from "@/components/poke-lounge/poke-lounge-copy";
import { recordPlayStep, reportClientDiagnostic } from "@/lib/client-diagnostics";
import { Button } from "@/components/ui/button";
import type { LeagueJudgedBattleProps } from "../contract";
import {
  LeagueMobileBattleDock,
  LeagueMobileFieldNotice,
  MOBILE_FRAME,
} from "../growth/mobile-field-shell";
import { LeadPicker, TrainerPortrait } from "./lead-picker";
import { createJudgedBattleController } from "./judged-battle-controller";
import { getLeagueCopy, leagueText } from "../shell/copy";
import { LeagueVolumeButton } from "../shell/league-volume";
import styles from "../shell/league-frame.module.css";

const TASK_ARROWS = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
} as const;

/**
 * The keyboard's move cursor, drawn like the gym battle's dock. A button with keyboard focus keeps
 * the deck's own focus ring, and the deck hides the cursor on touch screens.
 */
const MOVE_CURSOR =
  "[&_[data-poke-lounge-mobile-deck=battle-moves]_[data-selected=true]:not(:focus-visible)]:outline-3 [&_[data-poke-lounge-mobile-deck=battle-moves]_[data-selected=true]:not(:focus-visible)]:outline-[#18364d] [&_[data-poke-lounge-mobile-deck=battle-moves]_[data-selected=true]:not(:focus-visible)]:outline-offset-[-5px]";

/**
 * The deck's party screen stops keys from reaching the battle keyboard, so the match answers them
 * first: the arrows move focus to the nearest button that way, Z presses the focused button like
 * Enter, and X goes back like Escape, as they did in the desktop match.
 */
function handleTaskKey(event: KeyboardEvent<HTMLElement>) {
  const target = event.target;
  const task =
    target instanceof HTMLElement &&
    target.closest<HTMLElement>("[data-poke-lounge-mobile-task='battle-party']");
  if (!task || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey)
    return;
  const pressed = target instanceof HTMLButtonElement && target;
  if (event.code === "KeyX" || (event.code === "KeyZ" && pressed)) {
    event.preventDefault();
    if (event.repeat) return;
    const button =
      event.code === "KeyZ"
        ? pressed
        : task.querySelector<HTMLButtonElement>("[data-poke-lounge-mobile-deck-close]");
    if (button && !button.disabled) button.click();
    return;
  }
  // Z before any button has focus picks up the cards, like the first arrow.
  const arrow =
    event.code === "KeyZ" ? ([0, 0] as const) : TASK_ARROWS[event.key as keyof typeof TASK_ARROWS];
  if (!arrow) return;
  event.preventDefault();
  if (event.repeat && event.code === "KeyZ") return;
  const buttons = Array.from(task.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
  const centre = (element: Element) => {
    const box = element.getBoundingClientRect();
    return [box.left + box.width / 2, box.top + box.height / 2, box.top, box.bottom] as const;
  };
  const current = pressed ? buttons.indexOf(pressed) : -1;
  let next: HTMLButtonElement | undefined;
  if (current < 0) {
    next =
      task.querySelector<HTMLButtonElement>("[aria-pressed='true']:not(:disabled)") ??
      task.querySelector<HTMLButtonElement>("[data-poke-lounge-pokemon-card]:not(:disabled)") ??
      buttons[0];
  } else {
    const [x, y, top, bottom] = centre(buttons[current]);
    const [dx, dy] = arrow;
    let best = Infinity;
    for (const button of buttons) {
      const [bx, by, bTop, bBottom] = centre(button);
      const along = (bx - x) * dx + (by - y) * dy;
      // Left and right stay on the same row: the edge card does not jump to the back button.
      if (along <= 1 || (dx !== 0 && (bBottom <= top || bTop >= bottom))) continue;
      const across = Math.abs((bx - x) * dy) + Math.abs((by - y) * dx);
      const score = along + across * 2;
      if (score < best) {
        best = score;
        next = button;
      }
    }
  }
  next?.focus({ preventScroll: true });
  next?.scrollIntoView({ block: "nearest" });
}

export function LeagueJudgedBattle(props: LeagueJudgedBattleProps) {
  const { runtime, init, opponent, matchLabel, mode } = props;
  const [selection, setSelection] = useState<{
    leadSlot: number;
    init: LeagueJudgedBattleProps["init"];
    opponentName: string;
  } | null>(() =>
    mode === "badge"
      ? { leadSlot: init.challenger.activeSlotIndex, init, opponentName: opponent.displayName }
      : null,
  );
  const [error, setError] = useState(false);
  const [store] = useState(createBattleUiStore);
  const battleRoot = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<ReturnType<typeof createJudgedBattleController> | null>(null);
  const callbacks = useRef(props);
  callbacks.current = props;
  const copy = getPokeLoungeCopy(runtime.locale);
  const text = getLeagueCopy(runtime.locale);
  useEffect(() => {
    const root = battleRoot.current;
    if (error || !selection || !root) return;
    if (mode === "badge") root.focus({ preventScroll: true });
    // The league page header and notices sit above the battle.
    else root.scrollIntoView({ block: "start" });
    recordPlayStep("battle.start", `${mode}-lead-${selection.leadSlot}`);
    const keyboard = new RuntimeKeyboard(root);
    // "Restart this match" is the only thing the player sees; the cause must reach the log.
    const fail = (error: unknown) => {
      reportClientDiagnostic({ kind: "runtime", code: "LEAGUE_BATTLE_FAILED", error });
      setError(true);
    };
    let frame = 0;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    let controller: ReturnType<typeof createJudgedBattleController> | undefined;
    try {
      controller = createJudgedBattleController({
        init: { ...selection.init, leadSlot: selection.leadSlot },
        locale: runtime.locale,
        store,
        opponentName: selection.opponentName,
        growthPlayer: callbacks.current.growthPlayer,
        playerName: callbacks.current.playerName,
        onFinished: result => callbacks.current.onFinished(result),
        onError: fail,
      });
      controllerRef.current = controller;
      const update = () => {
        controller?.updateKeyboard(
          keyboard,
          mode === "badge" || !!root.querySelector("[data-poke-lounge-command-layout='heartgold']"),
        );
        keyboard.clearPresses();
        frame = requestAnimationFrame(update);
      };
      frame = requestAnimationFrame(update);
    } catch (error) {
      fail(error);
    }
    return () => {
      cancelAnimationFrame(frame);
      keyboard.destroy();
      controller?.dispose();
      controllerRef.current = null;
      window.removeEventListener("beforeunload", warn);
    };
  }, [error, mode, runtime.locale, selection, store]);
  const { ending } = props;
  useEffect(() => {
    if (!ending) return;
    if (controllerRef.current) controllerRef.current.playEnding(ending);
    else ending.onDone();
  }, [ending]);
  if (error) {
    const notice = (
      <div role="alert" className="grid gap-3">
        <p>
          {leagueText(
            runtime.locale,
            "입력을 처리하지 못했습니다. 경기를 처음부터 다시 시작해 주세요.",
            "Could not process the input. Restart this match.",
            "入力を処理できませんでした。試合を最初から再開してください。",
          )}
        </p>
        <Button
          onClick={() => {
            setError(false);
            setSelection(previous => (mode === "badge" && previous ? { ...previous } : null));
          }}
        >
          {text.retry}
        </Button>
        {mode === "badge" && <Button onClick={props.onAbort}>{text.cancel}</Button>}
      </div>
    );
    return mode === "badge" ? <LeagueMobileFieldNotice>{notice}</LeagueMobileFieldNotice> : notice;
  }
  if (!selection)
    return (
      <LeadPicker
        locale={runtime.locale}
        party={init.challenger}
        opponent={init.opponent}
        opponentName={opponent.displayName}
        opponentClassName={opponent.className}
        opponentNpcKey={opponent.npcKey}
        matchLabel={matchLabel}
        onChoose={leadSlot => {
          void primePokeLoungeAudio();
          setSelection({ leadSlot, init, opponentName: opponent.displayName });
        }}
        onAbort={() => callbacks.current.onAbort()}
        mode={mode}
      />
    );
  if (mode === "badge")
    return (
      <>
        <div ref={battleRoot} tabIndex={0} className={MOBILE_FRAME} data-poke-lounge-league-field>
          <BattleScreen copy={copy} desktop={false} uiStore={store} />
        </div>
        <LeagueMobileBattleDock copy={copy} battleStore={store} idle={props.submitFailed} />
      </>
    );
  return (
    <div
      ref={battleRoot}
      tabIndex={-1}
      data-poke-lounge-league-field
      onKeyDownCapture={handleTaskKey}
      className={`poke-lounge-runtime mx-auto grid w-full max-w-[480px] items-start gap-3 [@media(min-width:600px)_and_(max-height:540px)]:max-w-[960px] [@media(min-width:600px)_and_(max-height:540px)]:grid-cols-2 ${MOVE_CURSOR} ${styles.judgedBattle}`}
    >
      <h2 className="col-span-full flex items-center gap-2 font-bold">
        <TrainerPortrait npcKey={opponent.npcKey} className="size-8 object-cover object-top" />
        <span>
          {matchLabel} · {opponent.className && `${opponent.className} `}
          {opponent.displayName}
        </span>
        <LeagueVolumeButton locale={runtime.locale} className="ml-auto" />
      </h2>
      {/* League matches keep the 480px mobile battle frame and command deck on every screen,
          like the field and gym battles: the desktop panel covered the player's sprite and HP box
          once move descriptions made it taller. The deck opens its party screen in place, under
          the battle, so all six cards get the page's height instead of a viewport overlay.
          A short landscape screen puts the deck beside the battle, whose 4:3 frame is capped by
          the height left under the title, so the HP boxes stay in view while choosing. */}
      <div className="relative mx-auto aspect-[4/3] w-full max-w-[max(280px,calc((100dvh-3.5rem)*4/3))] overflow-hidden rounded-lg">
        <BattleScreen copy={copy} desktop={false} uiStore={store} moveDescriptions />
      </div>
      <MobileBattleDeck
        copy={copy}
        uiStore={store}
        moveDescriptions
        useDockForTasks
        growsWithPage
      />
    </div>
  );
}
