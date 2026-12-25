"use client";
import { ROUND_START_CLOCK_REFRESH_INTERVAL_MS } from "@poke-lounge/battle/timing";

import { createRoundStartView } from "@/features/poke-lounge/presentation/round/round-start-model";
import { useEffect, useState } from "react";
import type { PokeLoungeCopy } from "../../../poke-lounge-copy";
import { Notice } from "../../../ui-kit";
import type { GameState } from "../state/game-state-store";
import { getRoundStartText } from "./round-start-copy";

/** The start countdown in one line, for a panel that covers RoundStartOverlay. */
export function RoundStartNotice({ copy, state }: { copy: PokeLoungeCopy; state: GameState }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(
      () => setNow(Date.now()),
      ROUND_START_CLOCK_REFRESH_INTERVAL_MS,
    );
    return () => window.clearInterval(timer);
  }, []);
  const view = createRoundStartView(state, now);
  if (!view) return null;
  const text = getRoundStartText(copy);
  return (
    <Notice className="sticky top-0 z-10">
      <strong className="tabular-nums">
        {view.count !== null
          ? text.countdown(view.count)
          : view.justStarted
            ? text.go
            : text.ready(view.ready, view.total)}
      </strong>
    </Notice>
  );
}
