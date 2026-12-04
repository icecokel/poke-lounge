"use client";

import { useEffect, useRef, useState } from "react";
import { BattleScreen } from "@/components/poke-lounge/runtime/game/battle/battle-screen";
import { createBattleUiStore } from "@/components/poke-lounge/runtime/game/battle/battle-ui-store";
import { RuntimeKeyboard } from "@/components/poke-lounge/runtime/game/runtime-input";
import { primePokeLoungeAudio } from "@/components/poke-lounge/runtime/game/audio/poke-lounge-audio";
import { MobileBattleDeck } from "@/components/poke-lounge/mobile/mobile-battle-deck";
import { getPokeLoungeCopy } from "@/components/poke-lounge/poke-lounge-copy";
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
  const [desktop, setDesktop] = useState(false);
  const [store] = useState(createBattleUiStore);
  const battleRoot = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<ReturnType<typeof createJudgedBattleController> | null>(null);
  const callbacks = useRef(props);
  callbacks.current = props;
  const copy = getPokeLoungeCopy(runtime.locale);
  const text = getLeagueCopy(runtime.locale);
  useEffect(() => {
    if (mode === "badge") return;
    const media = window.matchMedia("(min-width: 768px)");
    const update = () => setDesktop(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [mode]);
  useEffect(() => {
    const root = battleRoot.current;
    if (error || !selection || !root) return;
    if (mode === "badge") root.focus({ preventScroll: true });
    // The league page header and notices sit above the battle.
    else root.scrollIntoView({ block: "start" });
    const keyboard = new RuntimeKeyboard(root);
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
        onFinished: result => callbacks.current.onFinished(result),
        onError: () => setError(true),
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
    } catch {
      setError(true);
    }
    return () => {
      cancelAnimationFrame(frame);
      keyboard.destroy();
      controller?.dispose();
      controllerRef.current = null;
      window.removeEventListener("beforeunload", warn);
    };
  }, [error, mode, runtime.locale, selection, store]);
  const { victory } = props;
  useEffect(() => {
    if (!victory) return;
    if (controllerRef.current) controllerRef.current.playVictory(victory);
    else victory.onDone();
  }, [victory]);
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
        <LeagueMobileBattleDock copy={copy} battleStore={store} />
      </>
    );
  return (
    <div
      ref={battleRoot}
      tabIndex={-1}
      className={`poke-lounge-runtime grid gap-3 ${styles.judgedBattle}`}
    >
      <h2 className="flex items-center gap-2 font-bold">
        <TrainerPortrait npcKey={opponent.npcKey} className="size-8 object-cover object-top" />
        <span>
          {matchLabel} · {opponent.className && `${opponent.className} `}
          {opponent.displayName}
        </span>
        <LeagueVolumeButton locale={runtime.locale} className="ml-auto" />
      </h2>
      {/* The battle scrolls to the top when it starts; the 4:3 frame is capped by the height left
          under its title, so a short landscape screen sees the whole battle and its panel. */}
      <div className="relative mx-auto aspect-[4/3] w-full max-w-[max(280px,calc((100dvh-3.5rem)*4/3))] overflow-hidden rounded-lg">
        <BattleScreen copy={copy} desktop={desktop} uiStore={store} moveDescriptions />
      </div>
      {!desktop && <MobileBattleDeck copy={copy} uiStore={store} moveDescriptions />}
    </div>
  );
}
