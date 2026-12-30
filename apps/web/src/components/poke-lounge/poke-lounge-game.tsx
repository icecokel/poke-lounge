"use client";
import {
  MOBILE_SHELL_BASE,
  MOBILE_SHELL_POSITION,
  MOBILE_SHELL_CONTENT,
  MOBILE_SHELL_DESKTOP,
  MOBILE_PLAY_GRID,
  MOBILE_PLAY_CHILDREN,
  MOBILE_SWITCH_DOCK,
} from "./mobile/mobile-play-shell";

import { useRouter } from "@/i18n/navigation";
import { reportClientDiagnostic } from "@/lib/client-diagnostics";
import {
  getSessionApiAccountId,
  getSessionApiIdToken,
  type ApiTokenSession,
} from "@/lib/auth-token";
import { useLocalTestSession } from "@/lib/use-local-test-session";
import { cn } from "@/lib/utils";
import { useLocale } from "next-intl";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { MobileGameShell } from "./mobile/mobile-game-shell";
import { bindMobileViewport } from "./mobile/mobile-viewport";
import { getPokeLoungeCopy } from "./poke-lounge-copy";
import { STARTUP_ERROR_CODES, type PokeLoungeErrorCode } from "./poke-lounge-error-codes";
import { PokeLoungeGameFrame } from "./poke-lounge-game-frame";
import {
  PokeLoungeDecisionDialogs,
  PokeLoungeHydrationScreens,
  PokeLoungeNoticeBanner,
  PokeLoungeResultPanel,
  PokeLoungeStartupErrorScreen,
} from "./poke-lounge-game-overlays";
import { createPokeLoungeRoomEntryUrl } from "./poke-lounge-result-navigation";
import {
  isFieldOrBattleState,
  isGameplayState,
  type PokeLoungeRuntimeState,
} from "./runtime/game/game-page-state";
import type { GamePageHandle } from "./runtime/game/game-page-startup";
import { MOBILE_GAME_VIEWPORT_SIZE } from "./runtime/game/game-viewport";
import {
  pressVirtualGamepadButton,
  releaseVirtualGamepadButton,
  resetVirtualGamepad,
} from "./runtime/game/input/virtual-gamepad";
import { createRoomShareUrl, type RoomEntryIntent } from "./runtime/game/network/room-entry";
import { getDefaultGameStateStore } from "./runtime/game/state/default-game-state-store";
import { hasPokeLoungeMobileFullscreenScene } from "./runtime/game/ui/mobile-ui-capability";
import {
  POKE_LOUNGE_NOTICE_EVENT,
  type PokeLoungeNoticeDetail,
  type PokeLoungeRoomLeaveRequestDetail,
} from "./runtime/game/ui/poke-lounge-ui-events";
import { GAME_FULLSCREEN_STATE_EVENT } from "./runtime/web-fullscreen";
import { reportRoomConnection } from "./ui/connection-notice-store";
import { useGameProgressHydration } from "./use-game-progress-hydration";
import { usePokeLoungeAccessibleStatus } from "./use-poke-lounge-accessible-status";
import { usePokeLoungeVolume } from "./use-poke-lounge-volume";
import { useBackEntry } from "./use-back-entry";

interface FinalResultState {
  score: number;
  playTime: number;
}

const OPEN_MODAL_DIALOG_SELECTOR = [
  "dialog[open]",
  '[role="dialog"][data-state="open"]',
  '[role="alertdialog"][data-state="open"]',
].join(",");

const INFO_NOTICE_DISPLAY_MS = 8_000;

type PokeLoungeRoomShareStatus = "idle" | "success" | "error";
type PokeLoungeConnectionSummary = {
  connectionStatus: "offline" | "connecting" | "online";
  roomId: string | null;
};

function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

function hasOpenModalDialog(ownerDocument: Document): boolean {
  return ownerDocument.querySelector(OPEN_MODAL_DIALOG_SELECTOR) !== null;
}

function isShortcutGuideOpen(ownerDocument: Document): boolean {
  return ownerDocument.body.classList.contains("is-shortcut-guide-open");
}

function createPokeLoungeRoomShareUrlFromLocation(roomEntry: RoomEntryIntent): string | null {
  if (typeof window === "undefined") {
    return null;
  }

  return createRoomShareUrl(new URL(window.location.href), roomEntry);
}

export function PokeLoungeGame() {
  const locale = useLocale();
  const router = useRouter();
  const { data: session, status } = useLocalTestSession();
  const apiSession = session as ApiTokenSession | null;
  const localTestModeActive = apiSession?.localTestMode === true;
  const sessionToken = getSessionApiIdToken(apiSession, Date.now(), {
    allowLocalTestMode: true,
  });
  const accountId = sessionToken
    ? (getSessionApiAccountId(apiSession, sessionToken) ?? null)
    : null;
  const copy = getPokeLoungeCopy(locale);
  const sentenceEnd = copy.locale === "ja-JP" ? "。" : ".";
  const [activeGameScene, setActiveGameScene] = useState<"battle" | "world" | null>(null);
  const pageRef = useRef<HTMLElement>(null);
  const viewportUpdateRef = useRef<(() => void) | null>(null);
  const gamePageHandleRef = useRef<GamePageHandle | null>(null);
  const accountTokensRef = useRef(new Map<string, string>());
  if (accountId && sessionToken) {
    accountTokensRef.current.set(accountId, sessionToken);
  }
  const startedAtMsRef = useRef(Date.now());
  const [finalResult, setFinalResult] = useState<FinalResultState | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exitConfirmationOpen, setExitConfirmationOpen] = useState(false);
  useEffect(() => {
    const closeOverlays = () => {
      setSettingsOpen(false);
      setExitConfirmationOpen(false);
      resetVirtualGamepad();
    };
    document.addEventListener("poke-lounge:tournament-gathering", closeOverlays);
    return () => document.removeEventListener("poke-lounge:tournament-gathering", closeOverlays);
  }, []);
  const [gameRuntimeMounted, setGameRuntimeMounted] = useState(false);
  const [roomShareStatus, setRoomShareStatus] = useState<PokeLoungeRoomShareStatus>("idle");
  const [connectionSummary, setConnectionSummary] = useState<PokeLoungeConnectionSummary>({
    connectionStatus: "offline",
    roomId: null,
  });
  const [leaveRequest, setLeaveRequest] = useState<PokeLoungeRoomLeaveRequestDetail | null>(null);
  const [notice, setNotice] = useState<PokeLoungeNoticeDetail | null>(null);
  const [gameStartupAttempt, setGameStartupAttempt] = useState(0);
  const [gameStartupErrorCode, setGameStartupErrorCode] = useState<PokeLoungeErrorCode | null>(
    null,
  );
  const gameStartupError = gameStartupErrorCode !== null;
  const [runtimeState, setRuntimeState] = useState<PokeLoungeRuntimeState>({
    phase: "hydrating",
  });
  const worldUiStore =
    runtimeState.phase === "world" || runtimeState.phase === "lobby"
      ? runtimeState.world?.uiStore
      : undefined;
  const battleUiStore = isGameplayState(runtimeState) ? runtimeState.battle.uiStore : undefined;
  const accessibleGameStatus = usePokeLoungeAccessibleStatus(
    locale,
    activeGameScene,
    battleUiStore,
  );
  const roomLeaveLabel = isGameplayState(runtimeState)
    ? (runtimeState.roomLeave?.label ?? null)
    : null;
  const multiplayerRoomId =
    connectionSummary.roomId && connectionSummary.roomId !== "local-preview"
      ? connectionSummary.roomId
      : null;
  const activeRoomEntry = "world" in runtimeState ? runtimeState.world?.roomEntry : undefined;
  const roomShareUrl =
    activeRoomEntry && connectionSummary.connectionStatus === "online"
      ? createPokeLoungeRoomShareUrlFromLocation(activeRoomEntry)
      : null;
  const localRoomShare = Boolean(roomShareUrl) && activeRoomEntry?.mode === "local-room";
  const connectionLabel =
    connectionSummary.connectionStatus === "online"
      ? copy.connectionConnected
      : connectionSummary.connectionStatus === "connecting"
        ? copy.connectionConnecting
        : copy.connectionDisconnected;
  const resultReturnsToRoomEntry =
    Boolean(finalResult) && gamePageHandleRef.current?.isMultiplayer() === true;

  const handleMobileSettingsOpen = useCallback(function memoizedCallback() {
    resetVirtualGamepad();
    setSettingsOpen(true);
  }, []);

  const handleMobileSettingsClose = useCallback(function memoizedCallback() {
    resetVirtualGamepad();
    setSettingsOpen(false);
  }, []);

  useBackEntry(
    "pokeLoungeSettings",
    settingsOpen,
    handleMobileSettingsOpen,
    handleMobileSettingsClose,
  );

  const handleGameExitRequest = useCallback(function memoizedCallback() {
    resetVirtualGamepad();
    setSettingsOpen(false);

    if (gamePageHandleRef.current?.requestRoomLeave()) {
      return;
    }

    setExitConfirmationOpen(true);
  }, []);

  const handleRoomShare = useCallback(
    async function memoizedCallback() {
      if (!roomShareUrl || !navigator.clipboard?.writeText) {
        setRoomShareStatus("error");
        return;
      }

      try {
        await navigator.clipboard.writeText(roomShareUrl);
        setRoomShareStatus("success");
      } catch {
        setRoomShareStatus("error");
      }
    },
    [roomShareUrl],
  );

  useEffect(
    function runEffect() {
      setRoomShareStatus("idle");
    },
    [roomShareUrl],
  );

  useEffect(
    function runEffect() {
      if (!settingsOpen) {
        setRoomShareStatus("idle");
      }
    },
    [settingsOpen],
  );

  const { volumePercent, handleVolumeCycle } = usePokeLoungeVolume();
  const volumeLabel = volumePercent === 0 ? copy.volumeMuted : copy.volumeLabel(volumePercent);
  const volumeAriaLabel = copy.volumeAriaLabel(volumePercent);

  useEffect(function runEffect() {
    const store = getDefaultGameStateStore();
    const syncConnectionSummary = () => {
      const sessionState = store.getState().session;
      setConnectionSummary(function callback(current) {
        if (
          current.connectionStatus === sessionState.connectionStatus &&
          current.roomId === sessionState.roomId
        ) {
          return current;
        }

        return {
          connectionStatus: sessionState.connectionStatus,
          roomId: sessionState.roomId,
        };
      });
    };

    syncConnectionSummary();
    return store.subscribe(syncConnectionSummary);
  }, []);

  // Feed the site-wide connection notice; only real server rooms count, in every room mode.
  // Once the final result is on screen there is nothing left to reconnect to. The same goes for
  // an error screen without a retry: the server refused the player, so nothing is reconnecting.
  const reconnectEnded =
    Boolean(finalResult) || (runtimeState.phase === "error" && !runtimeState.onRetry);
  const reportedConnectionStatus =
    multiplayerRoomId && !reconnectEnded ? connectionSummary.connectionStatus : null;
  useEffect(() => {
    reportRoomConnection(reportedConnectionStatus);
  }, [reportedConnectionStatus]);
  useEffect(() => () => reportRoomConnection(null), []);

  useEffect(function runEffect() {
    const handleNotice = (event: Event) => {
      setNotice((event as CustomEvent<PokeLoungeNoticeDetail | null>).detail);
    };

    document.addEventListener(POKE_LOUNGE_NOTICE_EVENT, handleNotice);

    return function callback() {
      document.removeEventListener(POKE_LOUNGE_NOTICE_EVENT, handleNotice);
    };
  }, []);

  // An info notice asks for nothing, and one left open covers the turn timer of the next battle.
  // The time counts from the next input, so a player who was away still gets to read it.
  useEffect(() => {
    if (notice?.tone !== "info") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const startTimer = () => {
      timer ??= setTimeout(() => setNotice(null), INFO_NOTICE_DISPLAY_MS);
    };
    window.addEventListener("pointerdown", startTimer, true);
    window.addEventListener("keydown", startTimer, true);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointerdown", startTimer, true);
      window.removeEventListener("keydown", startTimer, true);
    };
  }, [notice]);

  useEffect(function runEffect() {
    const gameRoot = pageRef.current?.querySelector<HTMLElement>("#game-root");

    if (!gameRoot) {
      return;
    }

    const syncGameRuntimeState = () => {
      const resourceStatus = gameRoot.dataset.pokeLoungeResourceStatus;
      const isGameReady = resourceStatus === "ready";
      const nextActiveScene = isGameReady
        ? gameRoot.dataset.pokeLoungeActiveScene === "battle"
          ? "battle"
          : "world"
        : null;
      setGameRuntimeMounted(isGameReady);
      setActiveGameScene(nextActiveScene);
      if (nextActiveScene) {
        setRuntimeState(function callback(current) {
          return isFieldOrBattleState(current) ? { ...current, phase: nextActiveScene } : current;
        });
      }
    };

    syncGameRuntimeState();

    const observer = new MutationObserver(syncGameRuntimeState);
    observer.observe(gameRoot, {
      attributes: true,
      attributeFilter: ["data-poke-lounge-active-scene", "data-poke-lounge-resource-status"],
    });

    return function callback() {
      observer.disconnect();
    };
  }, []);

  const entryDocumentScroll = runtimeState.phase === "entry";

  useLayoutEffect(() => {
    const page = pageRef.current;
    if (!page) return;
    const binding = bindMobileViewport(page, {
      documentScroll: entryDocumentScroll,
      fullscreenEvent: GAME_FULLSCREEN_STATE_EVENT,
    });
    viewportUpdateRef.current = binding.update;
    return () => {
      viewportUpdateRef.current = null;
      binding.dispose();
    };
  }, [entryDocumentScroll]);

  // An entry field may be unmounted without a blur event when the game starts.
  useLayoutEffect(() => {
    viewportUpdateRef.current?.();
  }, [runtimeState.phase]);

  useEffect(
    function runEffect() {
      let pendingSettingsOpen: number | null = null;

      const handleKeyDown = (event: KeyboardEvent) => {
        // Full-height tasks own Escape and native button keys, not the world menu.
        if (
          event.defaultPrevented ||
          document.querySelector(
            "[data-poke-lounge-mobile-task], [data-room-lobby-info-open='true'], [data-screen='starter-selection'], [data-poke-lounge-mobile-deck='battle-moves']",
          )
        )
          return;
        if (event.key === "Escape" && settingsOpen) {
          event.preventDefault();
          event.stopImmediatePropagation();
          handleMobileSettingsClose();
          return;
        }

        if (event.key === "Escape" && hasPokeLoungeMobileFullscreenScene(document)) {
          event.preventDefault();
          event.stopImmediatePropagation();
          resetVirtualGamepad();
          worldUiStore?.dispatch({ type: "close" });
          return;
        }

        if (event.key === "Escape" && isShortcutGuideOpen(document)) {
          pressVirtualGamepadButton("back");
          releaseVirtualGamepadButton("back");
          return;
        }

        if (
          event.key !== "Escape" ||
          isEditableEventTarget(event.target) ||
          hasOpenModalDialog(document) ||
          pageRef.current?.querySelector<HTMLElement>("#game-root")?.dataset
            .pokeLoungeResourceStatus !== "ready"
        ) {
          return;
        }

        // Radix dialogs also handle Escape during this event's bubble phase.
        // Mounting the settings dialog synchronously here would let the same
        // keydown immediately close the newly mounted dialog.
        if (pendingSettingsOpen !== null) {
          window.clearTimeout(pendingSettingsOpen);
        }
        pendingSettingsOpen = window.setTimeout(function handleTimeout() {
          pendingSettingsOpen = null;
          if (
            !hasOpenModalDialog(document) &&
            pageRef.current?.querySelector<HTMLElement>("#game-root")?.dataset
              .pokeLoungeResourceStatus === "ready"
          ) {
            setSettingsOpen(true);
          }
        }, 0);
      };

      window.addEventListener("keydown", handleKeyDown, true);

      return function callback() {
        window.removeEventListener("keydown", handleKeyDown, true);
        if (pendingSettingsOpen !== null) {
          window.clearTimeout(pendingSettingsOpen);
        }
      };
    },
    [handleMobileSettingsClose, settingsOpen, worldUiStore],
  );

  const {
    autosaveStatus,
    gameHydrationReady,
    handleDeferHydrationResolution,
    handleStateHydrationRetry,
    handleUseLocalHydration,
    handleUseServerHydration,
    hydrationConflictOpen,
    stateHydrationMessage,
    stateHydrationRetrying,
    stateHydrationStatus,
    usingLocalHydrationFallback,
  } = useGameProgressHydration({
    accountId,
    accountTokens: accountTokensRef.current,
    apiSession,
    copy,
    multiplayerRoomId,
    status,
  });
  const autosaveLabel = usingLocalHydrationFallback
    ? copy.autosaveLocalFallback
    : status !== "authenticated"
      ? copy.autosaveLocal
      : autosaveStatus === "saving"
        ? copy.autosaveSaving
        : autosaveStatus === "error"
          ? copy.autosaveError
          : autosaveStatus === "pending"
            ? copy.autosavePending
            : autosaveStatus === "saved"
              ? copy.autosaveSaved
              : copy.autosaveReady;
  const hydrationRetryDisabled = stateHydrationRetrying || Boolean(multiplayerRoomId);
  const hydrationRetryLabel = multiplayerRoomId
    ? copy.hydrationRetryAfterRoom
    : stateHydrationRetrying
      ? copy.hydrationRetrying
      : copy.hydrationRetry;

  useEffect(
    function runEffect() {
      if (!gameHydrationReady) {
        return;
      }

      let cancelled = false;
      let cleanedUp = false;
      let destroyGamePage: (() => void) | null = null;
      const idToken = accountId ? accountTokensRef.current.get(accountId) : undefined;
      setGameStartupErrorCode(null);
      startedAtMsRef.current = Date.now();
      const cleanupGamePage = () => {
        if (cleanedUp) {
          return;
        }

        cleanedUp = true;
        cancelled = true;

        destroyGamePage?.();
        gamePageHandleRef.current = null;
        setGameRuntimeMounted(false);
        pageRef.current?.classList.remove("is-game-fullscreen-fallback");
        document.body.classList.remove("is-game-fullscreen-fallback-active");
      };

      void (async function callback() {
        let startupStage: "GAME_MODULE_LOAD_FAILED" | "GAME_RUNTIME_INIT_FAILED" =
          "GAME_MODULE_LOAD_FAILED";
        try {
          const { startGamePageFromDocument } = await import("./runtime/game-page");
          if (cancelled) {
            return;
          }

          startupStage = "GAME_RUNTIME_INIT_FAILED";
          const gamePage = await startGamePageFromDocument(
            document,
            new URL(window.location.href),
            {
              accountId: accountId ?? undefined,
              idToken,
              localTestModeActive,
              getIdToken: () =>
                accountId ? (accountTokensRef.current.get(accountId) ?? idToken) : undefined,
              onGameResult: result => {
                setRuntimeState({ phase: "result" });
                setFinalResult({
                  score: result.score,
                  playTime: Math.max(1, Math.floor((Date.now() - startedAtMsRef.current) / 1000)),
                });
              },
              onRoomLeaveRequest: setLeaveRequest,
              onRuntimeStateChange: setRuntimeState,
              viewportSize: MOBILE_GAME_VIEWPORT_SIZE,
            },
          );

          if (cancelled) {
            gamePage.destroy();
            return;
          }

          gamePageHandleRef.current = gamePage;
          destroyGamePage = function callback() {
            if (gamePageHandleRef.current === gamePage) {
              gamePageHandleRef.current = null;
            }
            gamePage.destroy();
          };
        } catch (error) {
          if (!cancelled) {
            const userCode =
              startupStage === "GAME_MODULE_LOAD_FAILED"
                ? STARTUP_ERROR_CODES.MODULE_LOAD
                : STARTUP_ERROR_CODES.RUNTIME_INIT;
            reportClientDiagnostic({
              kind: "runtime",
              code: startupStage,
              errorName: error instanceof Error ? error.name : "UnknownError",
              error,
              startupStep:
                startupStage === "GAME_MODULE_LOAD_FAILED" ? "module_load" : "runtime_init",
              userCode,
            });
            setGameStartupErrorCode(userCode);
          }
        }
      })();

      return cleanupGamePage;
    },
    [accountId, gameHydrationReady, gameStartupAttempt, localTestModeActive],
  );

  const handleResultRetry = useCallback(function memoizedCallback() {
    const currentUrl = new URL(window.location.href);
    const returnsToRoomEntry = gamePageHandleRef.current?.isMultiplayer() === true;

    if (returnsToRoomEntry) {
      const roomEntryUrl = createPokeLoungeRoomEntryUrl(currentUrl);
      window.history.replaceState(
        null,
        "",
        `${roomEntryUrl.pathname}${roomEntryUrl.search}${roomEntryUrl.hash}`,
      );
      gamePageHandleRef.current?.destroy();
      gamePageHandleRef.current = null;
    }

    getDefaultGameStateStore().resetCompetitiveSession();
    setFinalResult(null);
    // The result replaced the runtime state with { phase: "result" } and nothing publishes a
    // gameplay state again, so a solo retry must restart the runtime too; otherwise neither the
    // world nor the control shell is mounted after the result panel closes.
    setGameStartupAttempt(function callback(attempt) {
      return attempt + 1;
    });
  }, []);

  const handleResultLobby = useCallback(
    function memoizedCallback() {
      router.push("/game");
    },
    [router],
  );

  const handleFinalResultLobby = useCallback(() => {
    void gamePageHandleRef.current?.leaveRoomForResult();
  }, []);

  const handleFinalResultNewGame = useCallback(() => {
    void gamePageHandleRef.current?.leaveRoomForResult(true);
  }, []);

  const handleGameExitConfirm = useCallback(
    function memoizedCallback() {
      resetVirtualGamepad();
      setExitConfirmationOpen(false);
      handleResultLobby();
    },
    [handleResultLobby],
  );

  return (
    <main
      ref={pageRef}
      className={cn(
        MOBILE_SHELL_BASE,
        MOBILE_SHELL_POSITION,
        MOBILE_SHELL_CONTENT,
        !entryDocumentScroll && MOBILE_SHELL_DESKTOP,
        isFieldOrBattleState(runtimeState) && !finalResult && !gameStartupError && MOBILE_PLAY_GRID,
        entryDocumentScroll &&
          "relative top-auto left-auto mx-auto block h-auto min-h-[calc(100dvh-var(--site-gnb-height,0px))] w-[min(100%,480px)] overflow-visible overscroll-auto [container-type:inline-size]",
        MOBILE_PLAY_CHILDREN,
        MOBILE_SWITCH_DOCK,
        "data-[poke-lounge-keyboard-open]:[&>[data-poke-lounge-mobile-control-dock=true]]:hidden",
      )}
      data-testid="poke-lounge-page"
      data-poke-lounge-play-layout={
        isFieldOrBattleState(runtimeState) && !finalResult && !gameStartupError ? "true" : undefined
      }
      data-poke-lounge-entry-open={entryDocumentScroll ? "true" : undefined}
      data-poke-lounge-mobile-shell="true"
      data-poke-lounge-room-lobby-open={runtimeState.phase === "lobby" ? "true" : undefined}
      data-poke-lounge-starter-open={runtimeState.phase === "starter" ? "true" : undefined}
    >
      <PokeLoungeGameFrame
        copy={copy}
        gameRuntimeMounted={gameRuntimeMounted}
        roomShareAvailable={Boolean(roomShareUrl)}
        roomShareStatus={roomShareStatus}
        runtimeState={runtimeState}
        onOpenSettings={function handleOpenSettings() {
          return setSettingsOpen(true);
        }}
        onExitRequest={handleGameExitRequest}
        onRoomShare={handleRoomShare}
        onResultLobby={handleFinalResultLobby}
        onResultNewGame={handleFinalResultNewGame}
      />
      {gameRuntimeMounted && isGameplayState(runtimeState) && !finalResult && !gameStartupError ? (
        <MobileGameShell
          lobby={runtimeState.phase === "lobby"}
          gameStateStore={runtimeState.world?.gameStateStore ?? getDefaultGameStateStore()}
          competitive={runtimeState.world?.competitiveRoundsEnabled ?? false}
          activeScene={runtimeState.phase === "lobby" ? null : activeGameScene}
          battleUiStore={battleUiStore}
          copy={copy}
          onOpenSettings={handleMobileSettingsOpen}
          worldInput={runtimeState.phase === "world" ? runtimeState.world?.input : undefined}
          worldUiStore={worldUiStore}
          settings={{
            autosaveLabel,
            connectionLabel,
            hydrationFallbackMessage: usingLocalHydrationFallback ? stateHydrationMessage : null,
            hydrationRetryDisabled,
            hydrationRetryLabel,
            localRoomShare,
            onClose: handleMobileSettingsClose,
            onExit: handleGameExitRequest,
            onRetryHydration: handleStateHydrationRetry,
            onRoomShare: handleRoomShare,
            onVolumeCycle: handleVolumeCycle,
            open: settingsOpen,
            roomShareAvailable: Boolean(roomShareUrl),
            roomShareStatus,
            roomLeaveLabel,
            volumeAriaLabel,
            volumeLabel,
            volumePercent,
          }}
        />
      ) : null}
      <PokeLoungeHydrationScreens
        copy={copy}
        message={stateHydrationMessage}
        status={stateHydrationStatus}
        onRetry={handleStateHydrationRetry}
      />
      {gameStartupErrorCode ? (
        <PokeLoungeStartupErrorScreen
          copy={copy}
          errorCode={gameStartupErrorCode}
          onRetry={function handleRetry() {
            return setGameStartupAttempt(function callback(attempt) {
              return attempt + 1;
            });
          }}
          onLobby={handleResultLobby}
        />
      ) : null}
      {notice ? (
        <PokeLoungeNoticeBanner
          copy={copy}
          message={notice.message}
          tone={notice.tone}
          onClose={function handleClose() {
            return setNotice(null);
          }}
        />
      ) : null}
      <PokeLoungeDecisionDialogs
        copy={copy}
        exitOpen={exitConfirmationOpen}
        hydrationConflictOpen={hydrationConflictOpen}
        leaveRequest={leaveRequest}
        onDeferHydration={handleDeferHydrationResolution}
        onExitConfirm={handleGameExitConfirm}
        onExitOpenChange={setExitConfirmationOpen}
        onHydrationOpenChange={function handleHydrationOpenChange(open) {
          if (!open) {
            handleDeferHydrationResolution();
          }
        }}
        onLeaveOpenChange={function handleLeaveOpenChange(open) {
          if (!open) {
            setLeaveRequest(null);
          }
        }}
        onUseLocalHydration={handleUseLocalHydration}
        onUseServerHydration={handleUseServerHydration}
      />
      {finalResult ? (
        <PokeLoungeResultPanel
          copy={copy}
          playTime={finalResult.playTime}
          returnsToRoomEntry={resultReturnsToRoomEntry}
          score={finalResult.score}
          onLobby={handleResultLobby}
          onRetry={handleResultRetry}
        />
      ) : null}
      <div id="poke-lounge-accessible-status" className="sr-only" role="status" aria-live="polite">
        {accessibleGameStatus} {multiplayerRoomId ? `${connectionLabel}${sentenceEnd} ` : ""}
        {autosaveLabel}
        {sentenceEnd}
        {/* The controls guide opens only while a field or battle scene takes input. */}
        {isFieldOrBattleState(runtimeState) ? ` ${copy.accessibleHelp}` : null}
      </div>
    </main>
  );
}
