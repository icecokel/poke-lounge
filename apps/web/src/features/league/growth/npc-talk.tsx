"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { MessageBox } from "@/components/poke-lounge/ui/poke-lounge-ui-primitives";

export const NPC_ACTION_CLASS =
  "min-h-10 px-3 py-2 text-start whitespace-normal [overflow-wrap:anywhere]";
const CONFIRM_KEYS = ["Enter", "Space", "KeyZ"];
const BACK_KEYS = ["Escape", "KeyX"];

/** An NPC talks in the control dock: the trainer cannot move while talking anyway. */
export function NpcTalkPanel({
  labelId,
  onBack,
  children,
}: {
  labelId: string;
  onBack(): void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = panel.current;
    (root?.querySelector<HTMLButtonElement>("button:not(:disabled)") ?? root)?.focus();
  }, []);
  return (
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelId}
      tabIndex={-1}
      className="absolute inset-0 overflow-y-auto overscroll-contain p-2 outline-none [overflow-wrap:anywhere]"
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
        if (BACK_KEYS.includes(event.code)) {
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) onBack();
          return;
        }
        if (CONFIRM_KEYS.includes(event.code)) {
          event.stopPropagation();
          if (event.repeat || event.code === "KeyZ") event.preventDefault();
          if (!event.repeat && event.code === "KeyZ" && event.target instanceof HTMLButtonElement)
            event.target.click();
          return;
        }
        if (!["Tab", "ArrowDown", "ArrowUp"].includes(event.code)) return;
        const buttons = Array.from(
          event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
        );
        if (!buttons.length) {
          event.preventDefault();
          return;
        }
        const index = buttons.findIndex(button => button === event.target);
        const backwards = event.code === "ArrowUp" || (event.code === "Tab" && event.shiftKey);
        const next =
          index < 0 ? (backwards ? buttons.length - 1 : 0) : index + (backwards ? -1 : 1);
        event.preventDefault();
        buttons[(next + buttons.length) % buttons.length]?.focus();
      }}
    >
      {children}
    </div>
  );
}

/** One spoken line; confirming it goes on. */
export function NpcTalkLine({
  id,
  name,
  text,
  confirmLabel,
  onConfirm,
  onBack,
}: {
  id: string;
  name: string;
  text: string;
  confirmLabel: string;
  onConfirm(): void;
  onBack(): void;
}) {
  return (
    <NpcTalkPanel labelId={id} onBack={onBack}>
      <MessageBox
        aria-labelledby={`${id}-confirm`}
        aria-describedby={`${id}-text`}
        className="w-full justify-start gap-2 px-3 py-2 text-sm leading-snug [overflow-wrap:anywhere]"
        onClick={onConfirm}
      >
        <span className="grid min-w-0 flex-1 gap-1">
          <strong id={id}>{name}</strong>
          <span id={`${id}-text`}>{text}</span>
          <span id={`${id}-confirm`} className="justify-self-end text-xs font-black">
            {confirmLabel} <span aria-hidden="true">▼</span>
          </span>
        </span>
      </MessageBox>
    </NpcTalkPanel>
  );
}
