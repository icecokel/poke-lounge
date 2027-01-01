"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

/**
 * Browser Back closes the topmost open screen instead of leaving the page. The history holds one
 * entry for every open screen: a screen that opens adds one, and one that closes by itself takes
 * its entry away. Entries carry their depth, so leftovers from before a reload are cleaned up too.
 */
interface Layer {
  readonly onBack: { readonly current: () => void };
  readonly reopenKey?: string;
}
interface HistoryEntry {
  readonly depth: number;
  readonly path: string;
  readonly reopenKey?: string;
}

const STATE_KEY = "pokeLoungeBack";
const layers: Layer[] = [];
const reopeners = new Map<string, { readonly current: () => void }>();
let listening = false;
let timer: ReturnType<typeof setTimeout> | undefined;
/** True from history.go() until its popstate, which is not the player's own Back. */
let traversing = false;

/** The history outlives this code, so an entry of any other shape counts as no open screen. */
function readEntry(): { depth: number; reopenKey?: string } {
  const state: unknown = window.history.state;
  const entry = isRecord(state) ? state[STATE_KEY] : undefined;
  if (!isRecord(entry) || entry.path !== window.location.pathname) return { depth: 0 };
  const { depth, reopenKey } = entry;
  if (typeof depth !== "number" || !Number.isInteger(depth) || depth < 0) return { depth: 0 };
  return { depth, reopenKey: typeof reopenKey === "string" ? reopenKey : undefined };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function matchHistory(): void {
  if (traversing) return;
  const { depth } = readEntry();
  if (depth > layers.length) {
    traversing = true;
    window.history.go(layers.length - depth);
    return;
  }
  for (let index = depth; index < layers.length; index += 1) {
    const entry: HistoryEntry = {
      depth: index + 1,
      path: window.location.pathname,
      reopenKey: layers[index]!.reopenKey,
    };
    // Keep Next's router state so Back restores this page without reloading it.
    window.history.pushState({ ...window.history.state, [STATE_KEY]: entry }, "");
  }
}

/** Waits for React, so screens that close and open together change the history once. */
function scheduleMatch(): void {
  clearTimeout(timer);
  timer = setTimeout(matchHistory, 0);
}

function handlePopState(): void {
  if (traversing) traversing = false;
  else {
    const { depth, reopenKey } = readEntry();
    // A Back that skipped several entries still closes one screen only.
    if (depth < layers.length) layers.at(-1)!.onBack.current();
    else if (depth > layers.length && reopenKey) reopeners.get(reopenKey)?.current();
  }
  // A screen that stayed open gets its entry back; a Forward that opened nothing is undone.
  scheduleMatch();
}

/**
 * `open` is true while the screen is open, or the number of steps Back can take inside it.
 * `onBack` does what the screen's own back button does, and may leave it open to ask first.
 * With `reopen`, Forward opens the screen again; its key must be unique.
 */
export function useBackEntry(
  open: boolean | number,
  onBack: () => void,
  reopen?: { key: string; onOpen(): void },
): void {
  const onBackRef = useRef(onBack);
  const onOpenRef = useRef(reopen?.onOpen);
  const steps = Number(open);
  const reopenKey = reopen?.key;

  useLayoutEffect(() => {
    onBackRef.current = onBack;
    onOpenRef.current = reopen?.onOpen;
  });

  useEffect(() => {
    // Never removed: entries are still taken away after the last screen has unmounted.
    if (!listening) window.addEventListener("popstate", handlePopState);
    listening = true;
    scheduleMatch();
  }, []);

  useEffect(() => {
    if (!reopenKey) return;
    const opener = { current: () => onOpenRef.current?.() };
    reopeners.set(reopenKey, opener);
    return () => {
      if (reopeners.get(reopenKey) === opener) reopeners.delete(reopenKey);
    };
  }, [reopenKey]);

  useEffect(() => {
    if (steps <= 0) return;
    const own = Array.from({ length: steps }, (): Layer => ({ onBack: onBackRef, reopenKey }));
    layers.push(...own);
    scheduleMatch();
    return () => {
      for (const layer of own) layers.splice(layers.indexOf(layer), 1);
      scheduleMatch();
    };
  }, [steps, reopenKey]);
}
