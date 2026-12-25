"use client";

import { hydrateGameProgress } from "@/features/poke-lounge/application/persistence/hydrate-game-progress";
import { isAuthSessionError, type ApiTokenSession } from "@/lib/auth-token";
import type { useLocalTestSession } from "@/lib/use-local-test-session";
import { loadPokeLoungeState } from "@/services/poke-lounge-state-service";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  createPokeLoungeAutosaveLifecycle,
  getPokeLoungeTokenLifecycle,
  startPokeLoungeAutosave,
  type PokeLoungeAutosaveStatus,
} from "./poke-lounge-autosave";
import type { PokeLoungeCopy } from "./poke-lounge-copy";
import type { PokeLoungeStateHydrationStatus } from "./poke-lounge-game-overlays";
import {
  createAuthenticatedGameStateStorageScope,
  getDefaultGameStateStore,
  setDefaultGameStateStorageScope,
} from "./runtime/game/state/default-game-state-store";
import { ANONYMOUS_GAME_STATE_STORAGE_SCOPE } from "./runtime/game/state/game-state-storage";
import {
  buildPokeLoungeSaveSnapshot,
  type PokeLoungeSaveSnapshot,
} from "./runtime/game/state/poke-lounge-save-snapshot";

interface PendingHydrationResolution {
  accountId: string;
  revision: number;
  snapshot: PokeLoungeSaveSnapshot;
}

interface GameProgressHydrationOptions {
  accountId: string | null;
  /** 화면이 최신 토큰을 넣는 Map. 다시 렌더링해도 같은 객체여야 한다. */
  accountTokens: Map<string, string>;
  apiSession: ApiTokenSession | null;
  copy: PokeLoungeCopy;
  multiplayerRoomId: string | null;
  status: ReturnType<typeof useLocalTestSession>["status"];
}

let activeGameStateStorageScope: string = ANONYMOUS_GAME_STATE_STORAGE_SCOPE;

/** 저장된 진행 상황을 불러오고 자동 저장을 잇는다. 게임 시작 효과보다 먼저 호출해야 한다. */
export function useGameProgressHydration({
  accountId,
  accountTokens,
  apiSession,
  copy,
  multiplayerRoomId,
  status,
}: GameProgressHydrationOptions) {
  const gameStateStorageScopeRef = useRef(activeGameStateStorageScope);
  const accountTokensRef = useRef(accountTokens);
  const latestAccountIdRef = useRef(accountId);
  const flushRecoveredLocalStateRef = useRef(false);
  latestAccountIdRef.current = accountId;
  const isUnmountingRef = useRef(false);
  const tokenLifecycle = getPokeLoungeTokenLifecycle();
  const [stateHydrationStatus, setStateHydrationStatus] =
    useState<PokeLoungeStateHydrationStatus>("pending");
  const [stateHydrationMessage, setStateHydrationMessage] = useState("");
  const [stateHydrationAttempt, setStateHydrationAttempt] = useState(0);
  const [stateHydrationRetrying, setStateHydrationRetrying] = useState(false);
  const [pendingHydrationResolution, setPendingHydrationResolution] =
    useState<PendingHydrationResolution | null>(null);
  const [hydratedAccountId, setHydratedAccountId] = useState<string | null>(null);
  const [hydratedRevision, setHydratedRevision] = useState(0);
  const [autosaveStatus, setAutosaveStatus] = useState<PokeLoungeAutosaveStatus>("idle");
  const usingLocalHydrationFallback =
    stateHydrationStatus === "local-ready" || stateHydrationStatus === "conflict";
  const expectedGameStateStorageScope = accountId
    ? createAuthenticatedGameStateStorageScope(accountId)
    : ANONYMOUS_GAME_STATE_STORAGE_SCOPE;
  const gameHydrationReady =
    (stateHydrationStatus === "ready" || stateHydrationStatus === "local-ready") &&
    gameStateStorageScopeRef.current === expectedGameStateStorageScope;

  const handleStateHydrationRetry = useCallback(
    function memoizedCallback() {
      if (stateHydrationStatus !== "local-ready") {
        setStateHydrationAttempt(function callback(attempt) {
          return attempt + 1;
        });
        return;
      }

      if (multiplayerRoomId) {
        return;
      }

      const retryAccountId = accountId;
      const token = retryAccountId ? accountTokensRef.current.get(retryAccountId) : undefined;
      if (
        status !== "authenticated" ||
        !retryAccountId ||
        !token ||
        isAuthSessionError(apiSession?.error)
      ) {
        setStateHydrationAttempt(function callback(attempt) {
          return attempt + 1;
        });
        return;
      }

      const retryStorageScope = createAuthenticatedGameStateStorageScope(retryAccountId);
      setStateHydrationRetrying(true);
      void tokenLifecycle
        .runHydration(function callback() {
          return hydrateGameProgress(
            { authenticated: true, accountId: retryAccountId, token, mode: "retry" },
            {
              isCurrent: () =>
                latestAccountIdRef.current === retryAccountId &&
                gameStateStorageScopeRef.current === retryStorageScope,
              selectAnonymousScope: () => {},
              selectAccountScope: () => true,
              load: loadPokeLoungeState,
              readLocal: () => buildPokeLoungeSaveSnapshot(getDefaultGameStateStore()),
              hydrate: snapshot => getDefaultGameStateStore().hydrateLocalPlayers(snapshot.state),
            },
          );
        })
        .then(function handleResolved(outcome) {
          if (outcome.kind === "cancelled") return;
          if (outcome.kind === "local-fallback") {
            setStateHydrationMessage(copy.hydrationLocalFallback);
            return;
          }
          if (outcome.kind === "conflict") {
            setPendingHydrationResolution({
              accountId: outcome.accountId,
              revision: outcome.revision,
              snapshot: outcome.snapshot,
            });
            return;
          }
          if (outcome.kind !== "ready") return;
          flushRecoveredLocalStateRef.current = outcome.flushLocal;
          setHydratedAccountId(outcome.accountId);
          setHydratedRevision(outcome.revision);
          setStateHydrationMessage("");
          setStateHydrationStatus("ready");
        })
        .finally(function handleSettled() {
          if (latestAccountIdRef.current === retryAccountId) {
            setStateHydrationRetrying(false);
          }
        });
    },
    [
      accountId,
      apiSession?.error,
      copy.hydrationLocalFallback,
      multiplayerRoomId,
      stateHydrationStatus,
      status,
      tokenLifecycle,
    ],
  );

  const handleUseServerHydration = useCallback(
    function memoizedCallback() {
      if (
        !pendingHydrationResolution ||
        latestAccountIdRef.current !== pendingHydrationResolution.accountId
      ) {
        setPendingHydrationResolution(null);
        return;
      }

      getDefaultGameStateStore().hydrateLocalPlayers(pendingHydrationResolution.snapshot.state);
      flushRecoveredLocalStateRef.current = false;
      setHydratedAccountId(pendingHydrationResolution.accountId);
      setHydratedRevision(pendingHydrationResolution.revision);
      setStateHydrationMessage("");
      setStateHydrationStatus("ready");
      setPendingHydrationResolution(null);
    },
    [pendingHydrationResolution],
  );

  const handleUseLocalHydration = useCallback(
    function memoizedCallback() {
      if (
        !pendingHydrationResolution ||
        latestAccountIdRef.current !== pendingHydrationResolution.accountId
      ) {
        setPendingHydrationResolution(null);
        return;
      }

      flushRecoveredLocalStateRef.current = true;
      setHydratedAccountId(pendingHydrationResolution.accountId);
      setHydratedRevision(pendingHydrationResolution.revision);
      setStateHydrationMessage("");
      setStateHydrationStatus("ready");
      setPendingHydrationResolution(null);
    },
    [pendingHydrationResolution],
  );

  const handleDeferHydrationResolution = useCallback(
    function memoizedCallback() {
      setPendingHydrationResolution(null);
      setStateHydrationMessage(copy.hydrationLocalFallback);
      setStateHydrationStatus("local-ready");
    },
    [copy.hydrationLocalFallback],
  );

  useEffect(
    function runEffect() {
      if (status === "loading") {
        setStateHydrationStatus("pending");
        setStateHydrationRetrying(false);
        setHydratedAccountId(null);
        setHydratedRevision(0);
        return;
      }

      let cancelled = false;
      setStateHydrationStatus("pending");
      setStateHydrationMessage("");
      setStateHydrationRetrying(false);
      setPendingHydrationResolution(null);
      setHydratedAccountId(null);
      setHydratedRevision(0);

      void tokenLifecycle.runHydration(async function callback() {
        if (cancelled) {
          return;
        }

        const outcome = await hydrateGameProgress(
          {
            authenticated: status === "authenticated" && !isAuthSessionError(apiSession?.error),
            accountId,
            token: accountId ? accountTokensRef.current.get(accountId) : undefined,
          },
          {
            isCurrent: () => !cancelled,
            selectAnonymousScope: () => {
              setDefaultGameStateStorageScope(ANONYMOUS_GAME_STATE_STORAGE_SCOPE);
              if (gameStateStorageScopeRef.current !== ANONYMOUS_GAME_STATE_STORAGE_SCOPE)
                getDefaultGameStateStore().reloadLocalPlayersFromStorage();
              gameStateStorageScopeRef.current = ANONYMOUS_GAME_STATE_STORAGE_SCOPE;
              activeGameStateStorageScope = ANONYMOUS_GAME_STATE_STORAGE_SCOPE;
            },
            selectAccountScope: accountId => {
              const scope = createAuthenticatedGameStateStorageScope(accountId);
              const alreadyUsing = gameStateStorageScopeRef.current === scope;
              setDefaultGameStateStorageScope(scope);
              const restored = alreadyUsing
                ? true
                : getDefaultGameStateStore().reloadLocalPlayersFromStorage();
              gameStateStorageScopeRef.current = scope;
              activeGameStateStorageScope = scope;
              return restored;
            },
            load: loadPokeLoungeState,
            readLocal: () => buildPokeLoungeSaveSnapshot(getDefaultGameStateStore()),
            hydrate: snapshot => getDefaultGameStateStore().hydrateLocalPlayers(snapshot.state),
          },
        );
        if (outcome.kind === "cancelled") return;
        if (outcome.kind === "anonymous") {
          setStateHydrationStatus("ready");
          return;
        }
        if (outcome.kind === "identity-error") {
          setStateHydrationStatus("unavailable");
          setStateHydrationMessage(copy.hydrationIdentityError);
          return;
        }
        if (outcome.kind === "local-fallback") {
          setStateHydrationStatus("local-ready");
          setStateHydrationMessage(copy.hydrationLocalFallback);
          return;
        }
        if (outcome.kind === "conflict") {
          setPendingHydrationResolution({
            accountId: outcome.accountId,
            revision: outcome.revision,
            snapshot: outcome.snapshot,
          });
          setStateHydrationStatus("conflict");
          setStateHydrationMessage(copy.hydrationConflictDescription);
          return;
        }
        if (outcome.flushLocal) flushRecoveredLocalStateRef.current = true;
        setStateHydrationStatus("ready");
        setHydratedAccountId(outcome.accountId);
        setHydratedRevision(outcome.revision);
      });

      return function callback() {
        cancelled = true;
      };
    },
    [
      accountId,
      apiSession?.error,
      copy.hydrationIdentityError,
      copy.hydrationConflictDescription,
      copy.hydrationLocalFallback,
      stateHydrationAttempt,
      status,
      tokenLifecycle,
    ],
  );

  useEffect(function runEffect() {
    isUnmountingRef.current = false;

    return function callback() {
      isUnmountingRef.current = true;
    };
  }, []);

  useEffect(
    function runEffect() {
      if (
        stateHydrationStatus !== "ready" ||
        hydratedAccountId !== accountId ||
        status !== "authenticated" ||
        !accountId ||
        isAuthSessionError(apiSession?.error)
      ) {
        return;
      }

      const token = accountTokensRef.current.get(accountId);
      if (!token) {
        return;
      }

      const autosave = startPokeLoungeAutosave({
        gameStateStore: getDefaultGameStateStore(),
        token,
        getToken: () => accountTokensRef.current.get(accountId) ?? token,
        initialRevision: hydratedRevision,
        onStatusChange: setAutosaveStatus,
        onRevisionConflict: () => {
          setHydratedAccountId(null);
          setHydratedRevision(0);
          setStateHydrationMessage(copy.hydrationLocalFallback);
          setStateHydrationStatus("local-ready");
        },
      });
      const autosaveLifecycle = createPokeLoungeAutosaveLifecycle(autosave);
      tokenLifecycle.registerAutosave(autosaveLifecycle);
      if (flushRecoveredLocalStateRef.current) {
        flushRecoveredLocalStateRef.current = false;
        void autosave.flush();
      }
      const flushForPageExit = () => {
        void autosave.flush({ keepalive: true });
      };
      const flushWhenHidden = () => {
        if (document.visibilityState === "hidden") {
          flushForPageExit();
        }
      };
      window.addEventListener("pagehide", flushForPageExit);
      document.addEventListener("visibilitychange", flushWhenHidden);

      return function callback() {
        window.removeEventListener("pagehide", flushForPageExit);
        document.removeEventListener("visibilitychange", flushWhenHidden);
        if (isUnmountingRef.current) {
          tokenLifecycle.disposeForUnmount(autosaveLifecycle);
        } else {
          tokenLifecycle.disposeForRehydration(autosaveLifecycle);
        }
      };
    },
    [
      accountId,
      apiSession?.error,
      copy.hydrationLocalFallback,
      hydratedAccountId,
      hydratedRevision,
      stateHydrationStatus,
      status,
      tokenLifecycle,
    ],
  );

  return {
    autosaveStatus,
    gameHydrationReady,
    handleDeferHydrationResolution,
    handleStateHydrationRetry,
    handleUseLocalHydration,
    handleUseServerHydration,
    hydrationConflictOpen: Boolean(pendingHydrationResolution),
    stateHydrationMessage,
    stateHydrationRetrying,
    stateHydrationStatus,
    usingLocalHydrationFallback,
  };
}
