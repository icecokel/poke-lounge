"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

/**
 * 화면이 열려 있는 동안 브라우저 기록 항목을 하나 두어, 뒤로 가기가 페이지 대신 그 화면에 닿게 한다.
 * `historyKey`는 고정된 문자열이고 `onOpen`·`onBack`은 렌더 사이에 바뀌지 않아야 한다.
 */
export function useBackEntry(
  historyKey: string,
  open: boolean,
  onOpen: () => void,
  /** `"stay"`를 돌려주면 화면을 닫지 않고 기록 항목을 다시 둔다. */
  onBack: () => "stay" | void,
): void {
  const openRef = useRef(open);
  const syncHistoryRef = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    openRef.current = open;
    syncHistoryRef.current?.();
  }, [open]);

  useEffect(() => {
    const entryId = crypto.randomUUID();
    const pagePath = window.location.pathname;
    let pendingBack = false;
    const ownsEntry = () =>
      window.location.pathname === pagePath && window.history.state?.[historyKey] === entryId;
    const syncHistory = () => {
      if (window.location.pathname !== pagePath || pendingBack) return;
      if (openRef.current) {
        if (!ownsEntry()) {
          // Keep Next's router state so Back restores this game without reloading it.
          window.history.pushState({ ...window.history.state, [historyKey]: entryId }, "");
        }
      } else if (ownsEntry()) {
        pendingBack = true;
        window.history.back();
      }
    };
    const handlePopState = () => {
      if (window.location.pathname !== pagePath) return;
      if (pendingBack) {
        pendingBack = false;
        // A quick reopen waits for the previous close to finish consuming its entry.
        syncHistory();
        return;
      }
      if (ownsEntry()) onOpen();
      else if (openRef.current && onBack() === "stay") syncHistory();
    };
    syncHistoryRef.current = syncHistory;
    window.addEventListener("popstate", handlePopState);
    syncHistory();
    return () => {
      syncHistoryRef.current = null;
      window.removeEventListener("popstate", handlePopState);
      if (ownsEntry() && !pendingBack) window.history.back();
    };
  }, [historyKey, onBack, onOpen]);
}
