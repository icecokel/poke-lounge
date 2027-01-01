"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { sameLeagueEngine } from "../test-mode/engine";
import { LeagueTestModeBanner } from "../test-mode/banner";
import { LeagueTestLoginPanel } from "../test-mode/login-panel";
import { agentLoginErrorMessage, LeagueAgentLoginPanel } from "../agent/agent-login-panel";
import { hasAgentLoginLink } from "../agent/agent-auto-login";
import type { AccountSession } from "@/components/poke-lounge/runtime/game/network/account-session";
import { useBackEntry } from "@/components/poke-lounge/use-back-entry";
import { LeagueApiError } from "../api/core";
import {
  getCurrentAttempt,
  getMe,
  getStandings,
  type AttemptView,
  type StandingsView,
} from "../api/league";
import type {
  LeagueLocale,
  LeagueRuntime,
  LeagueJudgedBattleProps,
  MeView,
  StatusView,
} from "../contract";
import { getTestModeCopy } from "../test-mode/copy";
import { getLeagueCopy } from "./copy";
import { useLeagueVolume } from "./league-volume";
import { takeLeagueBoot } from "./league-boot";
import { loadLeagueRuntime } from "./load-runtime";
import { LeagueGrowthScreen } from "../growth/league-growth-screen";
import { LeagueJudgedBattle } from "../battle/league-judged-battle";
import { EntryScreen } from "../attempt/entry-screen";
import { AttemptFlow } from "../attempt/attempt-flow";
import { clearEntryKey } from "../attempt/entry-key";
import { LeagueGuestLoginPanel } from "../guest/guest-login-panel";
import { LeagueHome } from "./league-home";
import { LeagueAccountScreen } from "./league-account-screen";
import { LeagueGuide, LeagueGuideScene } from "./league-guide";
import { LeagueBootPanel } from "./league-loading";
import { PageReloadButton } from "@/components/poke-lounge/ui/page-reload-button";
import { SITE_GNB_ICON_BUTTON, useSiteGnb } from "@/components/poke-lounge/ui/site-gnb";
import { getSiteGnbCopy } from "@/components/poke-lounge/ui/site-gnb-copy";

import { getGuideCopy } from "./guide-copy";
import frame from "./league-frame.module.css";
import {
  Button,
  ConfirmDialog,
  Heading,
  Notice,
  Panel,
  Text,
} from "@/components/poke-lounge/ui-kit";

import { leagueErrorLabel, leagueErrorMessage, useRateLimitCooldown } from "./league-errors";
import { BugReport } from "@/components/bug-report";
import { RecordsScreen, type RecordsCache } from "../records/records-screen";
import { setPlayScreen } from "@/lib/play-metrics";
import { recordPlayStep } from "@/lib/client-diagnostics";
import { LeagueDex } from "../dex/dex-screen";
import { invalidateLeagueDex } from "../dex/cache";
import { getDexCopy } from "../dex/copy";
import { isLeagueDexEntry } from "@/lib/league-dex-path";

type Screen =
  | "boot"
  | "closed"
  | "login"
  | "account"
  | "home"
  | "records"
  | "dex"
  | "entry"
  | "attempt"
  | "growth"
  | "error";
export default function LeagueApp({ locale }: { locale: LeagueLocale }) {
  const text = getLeagueCopy(locale);
  const guideText = getGuideCopy(locale);
  const [screen, setScreen] = useState<Screen>("boot");
  useEffect(() => {
    setPlayScreen(screen);
    recordPlayStep("league.screen", screen);
  }, [screen]);
  const [status, setStatus] = useState<StatusView | null>(null);
  const [account, setAccount] = useState<AccountSession | null>(null);
  const [me, setMe] = useState<MeView | null>(null);
  const [standings, setStandings] = useState<StandingsView | null>(null);
  const [attempt, setAttempt] = useState<AttemptView | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [agentLinkFailed, setAgentLinkFailed] = useState(false);
  const [receivedAt, setReceivedAt] = useState(0);
  const [attemptNeedsRefresh, setAttemptNeedsRefresh] = useState(false);
  const runtimePromise = useRef<Promise<LeagueRuntime> | null>(null);
  const [runtime, setRuntime] = useState<LeagueRuntime | null>(null);
  const blocked = useRateLimitCooldown(error);
  const recordsCache = useRef<RecordsCache>({});
  const dexBack = useRef<(() => boolean) | null>(null);
  useLeagueVolume();
  const recordsUserId = useRef<string | null>(null);
  const screenBody = useRef<HTMLDivElement>(null);
  // What the site bar's back button may do on screens that can be interrupted.
  const [entryPending, setEntryPending] = useState(false);
  const [attemptGuard, setAttemptGuard] = useState<"confirm" | "busy" | null>(null);
  const [leaveAttempt, setLeaveAttempt] = useState(false);
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    const heading = screenBody.current?.querySelector<HTMLElement>("h1, h2");
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }, [screen]);
  const showLogin = useCallback(() => {
    recordsCache.current = {};
    recordsUserId.current = null;
    invalidateLeagueDex();
    setScreen("login");
  }, []);
  const ensureRuntime = useCallback(() => {
    runtimePromise.current ??= loadLeagueRuntime(locale).catch(error => {
      runtimePromise.current = null;
      throw error;
    });
    return runtimePromise.current;
  }, [locale]);
  const boot = useCallback(
    async (resume = true) => {
      const wantsDex = isLeagueDexEntry(window.location.search);
      setScreen("boot");
      setError(null);
      setAttemptNeedsRefresh(false);
      const initial = takeLeagueBoot();
      let nextStatus: StatusView;
      try {
        const result = await initial.status;
        nextStatus = result.value;
        setStatus(nextStatus);
        setReceivedAt(result.receivedAt);
      } catch (error) {
        if (!(error instanceof LeagueApiError) || error.status === 404 || error.status === 0)
          setScreen("closed");
        else {
          setError(error);
          setScreen("error");
        }
        return;
      }
      try {
        const linkError = await initial.login;
        if (linkError) {
          setAgentLinkFailed(true);
          setNotice(agentLoginErrorMessage(linkError, locale));
        }
        const session = await initial.account;
        const { user } = session;
        if (!user) {
          setAccount(session);
          showLogin();
          return;
        }
        if (recordsUserId.current !== user.id) {
          recordsCache.current = {};
          invalidateLeagueDex();
        }
        recordsUserId.current = user.id;
        const currentRequest = resume
          ? getCurrentAttempt().then(
              value => ({ value }),
              (error: unknown) => ({ error }),
            )
          : null;
        const [nextMe, nextStandings] = await Promise.all([getMe(), getStandings()]);
        setMe(nextMe);
        setStandings(nextStandings);
        // Keep the destination through sign-in, then consume it so closing the Dex returns home.
        if (wantsDex) {
          const url = new URL(window.location.href);
          url.searchParams.delete("view");
          window.history.replaceState(window.history.state, "", url);
        }
        if (resume && nextMe.attempt?.status === "active") {
          const result = await currentRequest!;
          if ("error" in result) throw result.error;
          const current = result.value;
          if (current?.id === nextMe.attempt.id && current.status === "active") {
            if (nextMe.run) clearEntryKey(nextMe.run.id);
            if (!sameLeagueEngine(current.engineVersion)) {
              if (current.engineVersion === nextStatus.engineVersion) setAttemptNeedsRefresh(true);
              else setMe(await getMe());
            } else if (
              current.current &&
              (!nextStatus.engineVersion || sameLeagueEngine(nextStatus.engineVersion))
            ) {
              setRuntime(await ensureRuntime());
              setAttempt(current);
              setScreen("attempt");
              return;
            }
          } else setMe(await getMe());
        }
        setScreen(wantsDex && nextMe.attempt?.status !== "active" ? "dex" : "home");
      } catch (error) {
        if (error instanceof LeagueApiError && error.status === 401) showLogin();
        else {
          setError(error);
          setScreen("error");
        }
      }
    },
    [ensureRuntime, locale, showLogin],
  );
  useEffect(() => {
    void boot();
  }, [boot]);
  useEffect(() => {
    // Opening a login link in a tab already on this page changes only the fragment.
    const onHashChange = () => {
      if (hasAgentLoginLink()) void boot();
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [boot]);
  const home = useCallback(
    (error?: unknown) => {
      if (error) setNotice(leagueErrorMessage(error, locale));
      else setNotice(null);
      if (error instanceof LeagueApiError && error.status === 401) {
        showLogin();
        return;
      }
      void boot(false);
    },
    [boot, locale, showLogin],
  );
  // The entry screen needs the run. home() leaves that screen at once, so this happens only once.
  const entryRunMissing = screen === "entry" && !me?.run;
  useEffect(() => {
    if (!entryRunMissing) return;
    home();
    setNotice(text.entryRunMissing);
  }, [entryRunMissing, home, text.entryRunMissing]);
  async function open(target: "growth" | "entry") {
    if (target === "entry" && status?.engineVersion && !sameLeagueEngine(status.engineVersion))
      return;
    setScreen("boot");
    setNotice(null);
    try {
      setRuntime(await ensureRuntime());
      setScreen(target);
    } catch (error) {
      setError(error);
      setScreen("error");
    }
  }
  function entered(next: AttemptView) {
    if (next.status !== "active" || !next.current) {
      home(new LeagueApiError(409, "LEAGUE_ATTEMPT_NOT_ACTIVE", undefined, false));
      return;
    }
    if (!sameLeagueEngine(next.engineVersion)) {
      home(new LeagueApiError(409, "LEAGUE_ENGINE_VERSION_MISMATCH", undefined, false));
      return;
    }
    setAttempt(next);
    setScreen("attempt");
  }
  const mismatch =
    attemptNeedsRefresh || (!!status?.engineVersion && !sameLeagueEngine(status.engineVersion));
  const JudgedBattle = useMemo(() => {
    if (!mismatch) return LeagueJudgedBattle;
    return function VersionBlockedBattle({ onAbort }: LeagueJudgedBattleProps) {
      return (
        <Panel className={frame.actions}>
          <Notice tone="danger">{text.version}</Notice>
          <Button variant="primary" onClick={() => window.location.reload()}>
            {text.refresh}
          </Button>
          <Button variant="secondary" onClick={onAbort}>
            {text.cancel}
          </Button>
        </Panel>
      );
    };
  }, [mismatch, text.version, text.refresh, text.cancel]);
  // The growth screen widens itself (via :has) only once the field is showing.
  const wide = screen === "attempt" || screen === "entry";
  // Home keeps its compact layout on mobile; only boot and login share the guide scene.
  const reception = screen === "boot" || screen === "login";
  const gnb = getSiteGnbCopy(locale);
  const reloadAction = (
    <PageReloadButton locale={locale} iconOnly className={SITE_GNB_ICON_BUTTON} />
  );
  // One step up: league screens go to league home, home to the first screen.
  const gnbBack: { onClick(): void; disabled?: boolean } | undefined =
    screen === "records" || screen === "account" || screen === "growth"
      ? { onClick: () => home() }
      : screen === "dex"
        ? { onClick: () => dexBack.current?.() || home() }
        : screen === "entry"
          ? { onClick: () => home(), disabled: entryPending }
          : screen === "attempt"
            ? {
                onClick: () => (attemptGuard === "confirm" ? setLeaveAttempt(true) : home()),
                disabled: attemptGuard === "busy",
              }
            : undefined;
  // Browser Back does the same; where the button is off or asks first, the screen stays.
  useBackEntry(gnbBack !== undefined, () => {
    if (gnbBack && !gnbBack.disabled) gnbBack.onClick();
  });
  const gnbCurrent =
    screen === "records"
      ? gnb.records
      : screen === "dex"
        ? getDexCopy(locale).title
        : screen === "account"
          ? gnb.account
          : screen === "growth"
            ? me?.run
              ? gnb.field
              : gnb.starter
            : screen === "entry"
              ? gnb.leagueEntry
              : screen === "attempt"
                ? gnb.leagueChallenge
                : null;
  useSiteGnb(
    gnbBack && gnbCurrent
      ? {
          back: gnbBack,
          parent: gnb.league,
          current: gnbCurrent,
          actions: reloadAction,
        }
      : {
          back: { href: `/${locale}` },
          parent: gnb.lounge,
          current: gnb.league,
          actions: reloadAction,
        },
  );
  return (
    <>
      <ConfirmDialog
        open={leaveAttempt}
        onOpenChange={setLeaveAttempt}
        title={gnb.leaveChallengeTitle}
        description={gnb.leaveChallengeDescription}
        confirmLabel={gnb.leaveConfirm}
        cancelLabel={gnb.stay}
        placement="bottom"
        onConfirm={() => {
          setLeaveAttempt(false);
          home();
        }}
      />
      {/* Wait for the server status so a test build does not flash the mismatch warning. */}
      {status && <LeagueTestModeBanner locale={locale} test={status.test} />}
      <div
        ref={screenBody}
        className={reception ? `${frame.body} ${frame.reception}` : frame.body}
        data-league-screen-wide={wide || undefined}
      >
        {reception && <LeagueGuideScene locale={locale} />}
        {screen === "boot" && <LeagueBootPanel locale={locale} />}
        {screen === "closed" && (
          <div className={frame.content}>
            <Panel asChild padding={4}>
              <section className={frame.menuPanel}>
                <Heading>{text.title}</Heading>
                <Text tone="muted">{guideText.closed}</Text>
              </section>
            </Panel>
          </div>
        )}
        {notice && (
          <div className={frame.content}>
            <Notice>{notice}</Notice>
          </div>
        )}
        {screen === "login" && (
          <>
            <LeagueGuide
              lead={
                window.location.pathname.endsWith("/challenge")
                  ? guideText.challenged
                  : guideText.welcome
              }
              line={status?.guestAllowed ? text.guestRegister : guideText.register}
            />
            <div className={frame.content}>
              <LeagueGuestLoginPanel
                locale={locale}
                guestAllowed={status?.guestAllowed ?? false}
                account={account}
                onLogin={() => boot(false)}
              />
              <LeagueTestLoginPanel locale={locale} test={status?.test} onLogin={() => boot()} />
              <LeagueAgentLoginPanel
                locale={locale}
                accounts={status?.agentAccounts ?? 0}
                forceVisible={agentLinkFailed}
                onLogin={() => void boot()}
              />
            </div>
          </>
        )}
        {screen === "account" && me && (
          <>
            <div className={frame.content}>
              <Panel padding={4} className={frame.menuPanel}>
                <LeagueAccountScreen
                  locale={locale}
                  displayName={
                    me.user.nickname ??
                    (me.user.isGuest
                      ? text.unnamed
                      : me.user.provider === "test" && locale !== "ko-KR"
                        ? me.user.displayName.replace(
                            /^Test (\d+)$/,
                            `${getTestModeCopy(locale).account} $1`,
                          )
                        : me.user.displayName)
                  }
                  isGuest={me.user.isGuest}
                  hasResumeCode={me.user.hasResumeCode}
                  provider={me.user.provider}
                  guestAllowed={status?.guestAllowed ?? false}
                  onHome={home}
                />
              </Panel>
            </div>
          </>
        )}
        {screen === "error" && (
          <>
            <div className={frame.content}>
              <Panel padding={4} className={frame.menuPanel}>
                <Heading>{guideText.trouble}</Heading>
                <Notice tone="danger">{leagueErrorMessage(error, locale)}</Notice>
                <div className={frame.actions}>
                  <Button variant="primary" disabled={blocked} onClick={() => void boot()}>
                    {text.retry}
                  </Button>
                  <Button variant="secondary" onClick={() => window.location.reload()}>
                    {text.refresh}
                  </Button>
                </div>
                <BugReport
                  source="league-error"
                  locale={locale}
                  errorText={leagueErrorLabel(error, locale)}
                />
              </Panel>
            </div>
          </>
        )}
        {screen === "home" && status && me && standings && (
          <LeagueHome
            locale={locale}
            status={status}
            receivedAt={receivedAt}
            me={me}
            standings={standings}
            versionMismatch={mismatch}
            onGrowth={() => void open("growth")}
            onResume={() => void boot()}
            onRecords={() => setScreen("records")}
            onDex={() => setScreen("dex")}
            onRefresh={() => home()}
            onAccount={() => setScreen("account")}
          />
        )}
        {screen === "records" && status && me && standings && (
          <div className={frame.content}>
            <RecordsScreen
              locale={locale}
              status={status}
              me={me}
              standings={standings}
              cache={recordsCache}
              onHome={home}
            />
          </div>
        )}
        {screen === "dex" && (
          <div className={frame.content}>
            <LeagueDex
              locale={locale}
              variant="page"
              onClose={() => home()}
              onLeave={home}
              backRef={dexBack}
            />
          </div>
        )}
        {screen === "growth" && runtime && status && me && (
          <LeagueGrowthScreen
            runtime={runtime}
            status={status}
            me={me}
            JudgedBattle={JudgedBattle}
            onRunStarted={run => setMe(current => current && { ...current, run })}
            onExit={() => home()}
            onEnterLeague={() => void open("entry")}
          />
        )}
        {screen === "entry" && runtime && me?.run && (
          <div className={frame.content}>
            <EntryScreen
              runtime={runtime}
              runId={me.run.id}
              cooldownMinutes={status?.test?.entryCooldownMinutes ?? 480}
              onEntered={entered}
              onHome={home}
              onPendingChange={setEntryPending}
            />
          </div>
        )}
        {screen === "attempt" && attempt && runtime && (
          <div className={frame.content}>
            <AttemptFlow
              key={attempt.id}
              runtime={runtime}
              playerName={me?.user.nickname ?? text.unnamed}
              initial={attempt}
              onHome={home}
              onGuardChange={setAttemptGuard}
            />
          </div>
        )}
      </div>
    </>
  );
}
