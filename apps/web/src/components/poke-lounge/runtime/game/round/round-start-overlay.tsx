"use client";

import { Button } from "@/components/ui/button";
import type { RoundStartView } from "@/features/poke-lounge/presentation/round/round-start-model";
import type { Ref } from "react";
import type { PokeLoungeCopy } from "../../../poke-lounge-copy";
import { getRoundStartText } from "./round-start-copy";

/** Display only. Readiness requests and lifecycle live in RoundStartController. */
export function RoundStartOverlay({
  copy,
  view,
  covered,
  failed,
  onRetry,
  rootRef,
}: {
  copy: PokeLoungeCopy;
  view: RoundStartView;
  /** The previous round's result lies on top and shows the countdown itself. */
  covered: boolean;
  failed: boolean;
  onRetry(): void;
  rootRef: Ref<HTMLDivElement>;
}) {
  const { count, blocked, justStarted, pending, ready, total } = view;
  const text = getRoundStartText(copy);
  return (
    <div
      ref={rootRef}
      // Invisible, not removed: readiness is only reported while this is laid out.
      className="pointer-events-none absolute inset-0 z-[160] grid place-items-center data-[covered=true]:invisible bg-[radial-gradient(ellipse_at_center,rgb(18_38_27_/_8%),transparent_74%)] p-4"
      data-poke-lounge-start-countdown={count ?? (justStarted ? "go" : "waiting")}
      data-blocked={blocked}
      // After a failed check the retry button is reachable once the result closes. The player can
      // close it, and the timer in world-scene.ts does so 10 seconds after it opened.
      data-covered={covered && !(failed && pending)}
    >
      <div
        className="w-full max-w-[330px] rounded-2xl border-2 border-[#c8dbac] bg-[rgb(22_46_34_/_92%)] px-6 py-[18px] text-center text-[#fffdf0] shadow-[0_8px_28px_rgb(0_0_0_/_24%)] [@media(max-height:500px)]:px-[18px] [@media(max-height:500px)]:py-2.5"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <span className="text-[11px] font-extrabold tracking-[0.16em] text-[#d4e9b6]">
          {text.gather}
        </span>
        {count !== null || justStarted ? (
          <>
            <p className="my-2 text-[13px] leading-6">{text.count}</p>
            <strong
              key={count ?? "go"}
              className="animate-in zoom-in-110 fade-in mt-1 block text-[clamp(52px,12vw,88px)] leading-[1.15] tabular-nums duration-200 motion-reduce:animate-none [@media(max-height:500px)]:text-5xl"
            >
              {count ?? text.go}
            </strong>
          </>
        ) : (
          <>
            <h2 className="mt-3 mb-2 text-xl leading-[1.35] font-bold">{text.title}</h2>
            <p className="my-2 text-[13px] leading-6">{text.loading}</p>
            <strong className="mt-3 block text-[19px] tabular-nums text-[#d9f4b0]">
              {text.ready(ready, total)}
            </strong>
          </>
        )}
        {failed && pending ? (
          <>
            <p className="my-2 text-[13px] leading-6" role="alert">
              {text.failed}
            </p>
            <Button
              type="button"
              variant="ghost"
              className="pointer-events-auto min-h-11 border border-current bg-transparent px-4 py-2 text-inherit hover:bg-white/10 hover:text-inherit"
              onClick={onRetry}
            >
              {text.retry}
            </Button>
          </>
        ) : null}
      </div>
    </div>
  );
}
