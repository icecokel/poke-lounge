"use client";
import { TOURNAMENT_CELEBRATION_DURATION_MS } from "@poke-lounge/battle/timing";

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import type { BattleUiStore } from "../battle/battle-ui-store";
import type { GameStateStore } from "../state/game-state-store";
import { getTournamentCelebrationKey } from "./tournament-feedback-model";

const noSubscription = () => () => {};

export function TournamentCelebration({
  battleUiStore,
  gameStateStore,
}: {
  battleUiStore?: BattleUiStore;
  gameStateStore: GameStateStore;
}) {
  const state = useSyncExternalStore(
    gameStateStore.subscribe,
    gameStateStore.getState,
    gameStateStore.getState,
  );
  const resultUnseen = useSyncExternalStore(
    battleUiStore?.subscribe ?? noSubscription,
    () => battleUiStore?.getSnapshot().controls?.unseenResultRound != null,
    () => false,
  );
  const key = resultUnseen ? null : getTournamentCelebrationKey(state);
  const lastPlayed = useRef<string | null>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  useEffect(() => {
    if (key && lastPlayed.current !== key) {
      lastPlayed.current = key;
      setActiveKey(key);
    }
  }, [key]);
  useEffect(() => {
    if (!activeKey) return;
    const timer = window.setTimeout(() => setActiveKey(null), TOURNAMENT_CELEBRATION_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [activeKey]);
  if (!activeKey) return null;
  return (
    <div
      key={activeKey}
      className="pointer-events-none absolute inset-0 z-[10000] overflow-hidden [contain:strict] motion-reduce:hidden [&>i]:absolute [&>i]:top-[-20px] [&>i]:left-[var(--confetti-x)] [&>i]:h-[14px] [&>i]:w-[9px] [&>i]:animate-[tournament-confetti-fall_var(--confetti-duration)_var(--confetti-delay)_linear_both] [&>i]:bg-[#ffcf55] [&>i]:opacity-0 [&>i:nth-child(4n+1)]:bg-[#6dd5ff] [&>i:nth-child(4n+2)]:bg-[#ff879a] [&>i:nth-child(4n+3)]:rounded-full [&>i:nth-child(4n+3)]:bg-[#a3eb82]"
      data-poke-lounge-tournament-confetti
      aria-hidden="true"
    >
      {Array.from({ length: 56 }, (_, index) => (
        <i
          key={index}
          style={
            {
              "--confetti-x": `${(index * 37) % 100}%`,
              "--confetti-drift": `${((index * 29) % 240) - 120}px`,
              "--confetti-delay": `${(index % 8) * 110}ms`,
              "--confetti-duration": `${2600 + (index % 5) * 220}ms`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
