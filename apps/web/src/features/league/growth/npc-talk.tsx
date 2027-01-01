"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { MessageBox } from "@/components/poke-lounge/ui/poke-lounge-ui-primitives";

// The focused choice looks picked. While keys are used, the one under the resting pointer does not.
export const NPC_ACTION_CLASS =
  "min-h-10 px-3 py-2 text-start whitespace-normal [overflow-wrap:anywhere] group-data-[input=keys]/npc:bg-[var(--pl-color-surface-raised)]! group-data-[input=keys]/npc:focus:bg-[var(--pl-color-gold-soft)]! group-data-[input=keys]/npc:disabled:bg-[var(--pl-color-surface-muted)]!";
const CONFIRM_KEYS = ["Enter", "Space", "KeyZ"];
const BACK_KEYS = ["Escape", "KeyX"];
const PREVIOUS_KEYS = ["ArrowUp", "KeyW"];
const NEXT_KEYS = ["ArrowDown", "KeyS"];
const LEFT_KEYS = ["ArrowLeft", "KeyA"];
const RIGHT_KEYS = ["ArrowRight", "KeyD"];

/** The closest button on that side of the same row. */
function findInRow(buttons: HTMLButtonElement[], from: EventTarget, right: boolean) {
  if (!(from instanceof HTMLButtonElement)) return undefined;
  const row = from.getBoundingClientRect();
  return buttons
    .map(button => ({ button, rect: button.getBoundingClientRect() }))
    .filter(
      ({ button, rect }) =>
        button !== from &&
        rect.top < row.bottom &&
        rect.bottom > row.top &&
        (right ? rect.left > row.left : rect.left < row.left),
    )
    .sort((a, b) => (right ? a.rect.left - b.rect.left : b.rect.left - a.rect.left))[0]?.button;
}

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
      className="group/npc absolute inset-0 overflow-y-auto overscroll-contain p-2 outline-none [overflow-wrap:anywhere]"
      onPointerMove={event => {
        // Browsers also report a resting pointer when the content under it changes.
        if (event.movementX || event.movementY) delete event.currentTarget.dataset.input;
      }}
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
        const sideways = [...LEFT_KEYS, ...RIGHT_KEYS].includes(event.code);
        if (
          !sideways &&
          event.code !== "Tab" &&
          ![...PREVIOUS_KEYS, ...NEXT_KEYS].includes(event.code)
        )
          return;
        const buttons = Array.from(
          event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
        );
        if (!buttons.length) {
          event.preventDefault();
          return;
        }
        if (sideways) {
          event.preventDefault();
          event.currentTarget.dataset.input = "keys";
          findInRow(buttons, event.target, RIGHT_KEYS.includes(event.code))?.focus();
          return;
        }
        const index = buttons.findIndex(button => button === event.target);
        const backwards =
          PREVIOUS_KEYS.includes(event.code) || (event.code === "Tab" && event.shiftKey);
        const next =
          index < 0 ? (backwards ? buttons.length - 1 : 0) : index + (backwards ? -1 : 1);
        event.preventDefault();
        event.currentTarget.dataset.input = "keys";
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
