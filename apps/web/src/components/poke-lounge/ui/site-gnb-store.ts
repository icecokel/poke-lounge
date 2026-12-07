"use client";

import { useEffect, useId, useLayoutEffect, type ReactNode } from "react";

/** One step up, never browser history. */
export type SiteGnbBack =
  | { href: string; onClick?: never; disabled?: never }
  | { onClick(): void; href?: never; disabled?: boolean };

/** What a screen shows in the site bar. Without `back` the bar shows the logo (first screen). */
export interface SiteGnbConfig {
  /** In-game screens (field, battle, league match) keep the whole screen: no bar at all. */
  hidden?: boolean;
  back?: SiteGnbBack;
  parent?: string;
  current?: string;
  /** Icon buttons on the right (reload, language, menu, volume); use SITE_GNB_ICON_BUTTON. */
  actions?: ReactNode;
}

type Entry = { id: string; level: number; order: number; config: SiteGnbConfig };

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
let order = 0;
let snapshot: SiteGnbConfig | null = null;

function publish() {
  let top: Entry | null = null;
  for (const entry of entries.values())
    if (!top || entry.level > top.level || (entry.level === top.level && entry.order > top.order))
      top = entry;
  snapshot = top?.config ?? null;
  for (const listener of listeners) listener();
}

export const siteGnbStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot: () => snapshot,
  getServerSnapshot: () => null,
};

const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Register this screen's place in the site bar while it is mounted. The bar itself lives in
 * the locale layout and never unmounts; the highest `level` wins, then the latest screen.
 * Pass `null` while the screen should not speak for the bar.
 */
export function useSiteGnb(config: SiteGnbConfig | null, level = 0) {
  const id = useId();
  useBrowserLayoutEffect(() => {
    if (!config) {
      if (entries.delete(id)) publish();
      return;
    }
    const existing = entries.get(id);
    entries.set(id, {
      id,
      level,
      order: existing && existing.level === level ? existing.order : ++order,
      config,
    });
    publish();
  });
  useBrowserLayoutEffect(
    () => () => {
      if (entries.delete(id)) publish();
    },
    [id],
  );
}
