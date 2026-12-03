"use client";

import { useId } from "react";
import { MessageBox } from "@/components/poke-lounge/ui/poke-lounge-ui-primitives";
import { TrainerPortrait } from "../battle/lead-picker";

export function GymDialogue({
  npcKey,
  speaker,
  line,
  confirmLabel,
  onConfirm,
}: {
  npcKey: string;
  speaker: string;
  line: string;
  confirmLabel: string;
  onConfirm(): void;
}) {
  const id = useId();
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${id}-speaker`}
      className="absolute inset-x-2 bottom-2 z-[20001] max-h-[calc(100%-1rem)] overflow-y-auto"
    >
      <MessageBox
        autoFocus
        aria-labelledby={`${id}-confirm`}
        aria-describedby={`${id}-line`}
        className="w-full justify-start gap-2 px-3 py-2 text-sm leading-snug [overflow-wrap:anywhere]"
        onClick={onConfirm}
        onKeyDown={event => {
          if (event.code === "Tab" || (event.repeat && ["Enter", "Space"].includes(event.code))) {
            event.preventDefault();
            return;
          }
          if (
            event.code === "KeyZ" &&
            !event.repeat &&
            !event.nativeEvent.isComposing &&
            !event.ctrlKey &&
            !event.altKey &&
            !event.metaKey
          ) {
            event.preventDefault();
            onConfirm();
          }
        }}
      >
        <TrainerPortrait npcKey={npcKey} className="size-12 object-contain sm:size-16" />
        <span className="grid min-w-0 flex-1 gap-1">
          <strong id={`${id}-speaker`}>{speaker}</strong>
          <span id={`${id}-line`}>{line}</span>
          <span id={`${id}-confirm`} className="justify-self-end text-xs font-black">
            {confirmLabel} <span aria-hidden="true">▼</span>
          </span>
        </span>
      </MessageBox>
    </div>
  );
}
