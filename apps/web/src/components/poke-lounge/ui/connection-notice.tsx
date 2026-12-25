"use client";

import { useLocale } from "next-intl";
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import type { PokeLoungeLocale } from "../poke-lounge-copy";
import { getConnectionNoticeCopy } from "./connection-notice-copy";
import { deviceOnlineStore, roomConnectionNoticeStore } from "./connection-notice-store";
import { PageReloadButton } from "./page-reload-button";
import styles from "./connection-notice.module.css";

// The strip sits just below whichever top bar is on screen, so it never hides that bar.
// Under the site bar it reserves its own row: the height is published for site-gnb.module.css,
// which moves every screen down by it. In game (site bar hidden) the layout must not resize,
// so there it only covers the top edge of the game picture. Taps pass through except on its
// own button.
const ANCHORS = "[data-poke-lounge-play-status], [data-site-gnb]";
const HEIGHT_PROPERTY = "--connection-notice-height";
const REMEASURE_MS = 500;

type Placement = { top: number; left: number; width: number; reserve: boolean };

function findPlacement(): Placement | null {
  for (const anchor of document.querySelectorAll<HTMLElement>(ANCHORS)) {
    const rect = anchor.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0)
      return {
        top: Math.round(rect.bottom),
        left: Math.round(rect.left),
        width: rect.width,
        reserve: anchor.hasAttribute("data-site-gnb"),
      };
  }
  return null;
}

function samePlacement(a: Placement | null, b: Placement | null) {
  return (
    a === b ||
    (!!a &&
      !!b &&
      a.top === b.top &&
      a.left === b.left &&
      a.width === b.width &&
      a.reserve === b.reserve)
  );
}

/**
 * Site-wide connection notice, rendered once by the locale layout. The live region is always
 * in the DOM so screen readers announce the message when it appears.
 */
export function ConnectionNotice() {
  const locale = useLocale() as PokeLoungeLocale;
  const text = getConnectionNoticeCopy(locale);
  const deviceOnline = useSyncExternalStore(
    deviceOnlineStore.subscribe,
    deviceOnlineStore.getSnapshot,
    deviceOnlineStore.getServerSnapshot,
  );
  const room = useSyncExternalStore(
    roomConnectionNoticeStore.subscribe,
    roomConnectionNoticeStore.getSnapshot,
    roomConnectionNoticeStore.getServerSnapshot,
  );
  const message = !deviceOnline
    ? text.deviceOffline
    : room === "none"
      ? null
      : room === "stalled"
        ? `${text.roomReconnecting} ${text.roomStalled}`
        : text.roomReconnecting;
  const showReload = deviceOnline && room === "stalled";

  const [placement, setPlacement] = useState<Placement | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const visible = message !== null;
  useEffect(() => {
    if (!visible) return;
    const root = document.documentElement;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const next = findPlacement();
        setPlacement(current => (samePlacement(current, next) ? current : next));
        // The message wraps on narrow screens, so the reserved row follows the real height.
        if (next?.reserve && strip.current)
          root.style.setProperty(HEIGHT_PROPERTY, `${strip.current.offsetHeight}px`);
        else root.style.removeProperty(HEIGHT_PROPERTY);
      });
    };
    measure();
    // Bars come and go with the screen (field, battle, lobby), so keep re-checking.
    const timer = window.setInterval(measure, REMEASURE_MS);
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(frame);
      window.clearInterval(timer);
      window.removeEventListener("resize", measure);
      root.style.removeProperty(HEIGHT_PROPERTY);
    };
  }, [visible]);

  const style: CSSProperties | undefined = placement
    ? { top: placement.top, left: placement.left, width: placement.width, right: "auto" }
    : undefined;
  return (
    <div role="status" aria-live="polite" data-connection-notice>
      {message ? (
        <div ref={strip} className={styles.strip} style={style}>
          <p className={styles.message}>{message}</p>
          {showReload ? <PageReloadButton locale={locale} className={styles.reload} /> : null}
        </div>
      ) : null}
    </div>
  );
}
