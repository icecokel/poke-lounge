"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

/** 설정 화면이 열려 있는 동안 기록 항목을 하나 두어 뒤로 가기로 설정만 닫히게 한다. */
export function useSettingsHistory(
  settingsOpen: boolean,
  onOpen: () => void,
  onClose: () => void,
): void {
  const settingsOpenRef = useRef(settingsOpen);
  const syncSettingsHistoryRef = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    settingsOpenRef.current = settingsOpen;
    syncSettingsHistoryRef.current?.();
  }, [settingsOpen]);

  useEffect(() => {
    const historyKey = "pokeLoungeSettings";
    const entryId = crypto.randomUUID();
    const pagePath = window.location.pathname;
    let pendingBack = false;
    const ownsEntry = () =>
      window.location.pathname === pagePath && window.history.state?.[historyKey] === entryId;
    const syncHistory = () => {
      if (window.location.pathname !== pagePath || pendingBack) return;
      if (settingsOpenRef.current) {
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
      else onClose();
    };
    syncSettingsHistoryRef.current = syncHistory;
    window.addEventListener("popstate", handlePopState);
    syncHistory();
    return () => {
      syncSettingsHistoryRef.current = null;
      window.removeEventListener("popstate", handlePopState);
      if (ownsEntry() && !pendingBack) window.history.back();
    };
  }, [onClose, onOpen]);
}
