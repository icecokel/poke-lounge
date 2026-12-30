"use client";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { fetchAccountSession } from "@/components/poke-lounge/runtime/game/network/account-session";
import { primePokeLoungeAudio } from "@/components/poke-lounge/runtime/game/audio/poke-lounge-audio";
import { createGameStateStore } from "@/components/poke-lounge/runtime/game/state/game-state-store";
import { Button, ConfirmDialog, Notice, Text } from "@/components/poke-lounge/ui-kit";
import { recordClientBreadcrumb } from "@/lib/client-diagnostics";
import { LeagueApiError } from "../api/core";
import { loadLeagueSave, type GrowthStart } from "../api/growth";
import type { LeagueGrowthScreenProps } from "../contract";
import {
  createLeagueSaveStorage,
  leagueSaveWriterId,
  ownedLeagueSpecies,
  readLeagueSave,
  cleanLeagueSaves,
  type LeagueSaveEnvelope,
} from "./league-save";
import {
  reconcileLeagueSave,
  startServerSaveSync,
  type LeagueSaveSyncStatus,
} from "./server-save-sync";
import { startLeagueMintQueue } from "./mint-queue";
import { startLeagueSeenReporter } from "../dex/seen-reporter";
import { LeagueDex } from "../dex/dex-screen";
import { getDexCopy } from "../dex/copy";
import { initialSave } from "./initial-save";
import { SaveConflictPanel } from "./save-conflict-panel";
import { NicknameForm } from "./nickname-form";
import { StarterSelect } from "./starter-select";
import { LeagueFieldRuntime } from "./field-runtime";
import { GrowthMobileStatus } from "./growth-hud";
import type { LeagueBriefNotice } from "./field-notices";
import { LeagueMobileFieldShell } from "./mobile-field-shell";
import {
  createBattleUiStore,
  type BattleUiStore,
} from "@/components/poke-lounge/runtime/game/battle/battle-ui-store";
import {
  createWorldMapModel,
  type WorldMapExitModel,
  type WorldMapModel,
} from "@/components/poke-lounge/runtime/game/world/world-map-model";
import { localizeGymName } from "./gym-name";
import { BadgeFlow } from "./badge-flow";
import { BadgeResultRecovery } from "./badge-result-recovery";
import { DeferredMoveLearning } from "./deferred-move-learning";
import type { GrowthSession } from "./growth-session";
import { useBackEntry } from "@/components/poke-lounge/use-back-entry";
import { cleanBadgeResults, pendingBadgeResults } from "./badge-result";
import { nextGym, withGymNpc, gymFrameUrl } from "./gym-npc";
import { createGymRoam, gymRoamTiming } from "./gym-roam";
import { GymDialogue } from "./gym-dialogue";
import { growthCopy } from "./copy";
import { toTutorClock, type LeagueTutorLesson, type TutorClock } from "../api/tutor";
import { TutorFlow } from "./tutor-flow";
import { withTutorNpc } from "./tutor-npc";
import { applyTutorLessons } from "./tutor-save";
import { GatekeeperFlow } from "./gatekeeper-flow";
import { PageReloadButton } from "@/components/poke-lounge/ui/page-reload-button";
import { SITE_GNB_ICON_BUTTON, useSiteGnb } from "@/components/poke-lounge/ui/site-gnb";
import { getSiteGnbCopy } from "@/components/poke-lounge/ui/site-gnb-copy";
import {
  leagueFieldArrival,
  leagueFieldPlace,
  loadLeaguePlateau,
  townBesidePlateau,
  type LeagueFieldPlace,
} from "./plateau";

let preloadedGymFrames: HTMLImageElement[] = [];
const subscribeAbsentStore = () => () => {};
/** Coming back to the entry with Forward changes nothing: the battle never closed. */
const ignoreForward = () => {};

/** Until a wild battle is decided, leaving loses it. Its result is then saved at once, with the
 *  moves still to be chosen (`deferredMoveLearnings`), which the field asks about again.
 *  Outside a battle there is no phase: the battle scene clears the store when it stops. */
function isWildBattleUndecided(battle: BattleUiStore | undefined) {
  const phase = battle?.getSnapshot().controls?.phase;
  return phase !== undefined && phase !== "ended" && phase !== "move-replace-select";
}

export function LeagueGrowthScreen(props: LeagueGrowthScreenProps) {
  const { runtime, status, me, onExit, onEnterLeague, onRunStarted } = props;
  const copy = growthCopy(runtime.locale);
  const exitRef = useRef(onExit);
  exitRef.current = onExit;
  const [nickname, setNickname] = useState(me.user.nickname ?? null);
  const gnb = getSiteGnbCopy(runtime.locale);
  // The nickname step lives inside the growth screen, so it names itself in the site bar.
  useSiteGnb(
    nickname
      ? null
      : {
          back: { onClick: () => exitRef.current("home") },
          parent: gnb.league,
          current: gnb.nickname,
          actions: (
            <PageReloadButton locale={runtime.locale} iconOnly className={SITE_GNB_ICON_BUTTON} />
          ),
        },
    1,
  );
  const [session, setSession] = useState<GrowthSession | null>(null);
  const stopFieldRef = useRef<(() => void) | null>(null);
  const [error, setError] = useState("");
  // Stays until the player closes it. Notices that leave by themselves are kept apart, so they
  // never replace an error that is reported only once.
  const [notice, setNotice] = useState("");
  const [briefNotice, setBriefNotice] = useState<LeagueBriefNotice | null>(null);
  const endBriefNotice = useCallback(() => setBriefNotice(null), []);
  const [mintDelayed, setMintDelayed] = useState(false);
  const [saving, setSaving] = useState<LeagueSaveSyncStatus>("idle");
  const [retry, setRetry] = useState(0);
  const [conflict, setConflict] = useState<{
    local: LeagueSaveEnvelope;
    remote: LeagueSaveEnvelope;
    tutorLessons: readonly LeagueTutorLesson[];
  } | null>(null);
  const [stage, setStage] = useState<
    "field" | "dialogue" | "badge" | "tutor" | "gatekeeper" | "dex"
  >("field");
  const [recoveringBadge, setRecoveringBadge] = useState(false);
  const [place, setPlace] = useState<LeagueFieldPlace>("town");
  const [plateau, setPlateau] = useState<WorldMapModel | "failed" | null>(null);
  const [plateauLoads, setPlateauLoads] = useState(0);
  const plateauFailedAt = useRef(0);
  const [tutorVisits, setTutorVisits] = useState(0);
  const [tutorClock, setTutorClock] = useState<TutorClock>({ changeAt: 0, learned: false });
  const openTutor = useCallback(() => setStage("tutor"), []);
  const openGatekeeper = useCallback(() => setStage("gatekeeper"), []);
  const closeTalk = () => {
    // The field runtime can pause but has no resume method.
    setTutorVisits(count => count + 1);
    setStage("field");
  };
  const [created, setCreated] = useState<GrowthStart | null>(null);
  const run = created?.run ?? me.run;
  const subscribeSave = useCallback(
    (listener: () => void) => session?.storage.subscribe(listener) ?? (() => {}),
    [session],
  );
  const getSave = useCallback(() => session?.storage.getEnvelope() ?? null, [session]);
  const envelope = useSyncExternalStore(subscribeSave, getSave, getSave);
  const getBattleActive = useCallback(
    () => !!session?.battle.getSnapshot().presentation,
    [session],
  );
  const battleActive = useSyncExternalStore(
    session?.battle.subscribe ?? subscribeAbsentStore,
    getBattleActive,
    getBattleActive,
  );
  const getWildUndecided = useCallback(() => isWildBattleUndecided(session?.battle), [session]);
  const wildUndecided = useSyncExternalStore(
    session?.battle.subscribe ?? subscribeAbsentStore,
    getWildUndecided,
    getWildUndecided,
  );
  const [gymFighting, setGymFighting] = useState(false);
  const fighting = wildUndecided || gymFighting;
  const [leavingBattle, setLeavingBattle] = useState(false);
  const askToLeaveBattle = useCallback(() => {
    setLeavingBattle(true);
    return "stay" as const;
  }, []);
  useEffect(() => {
    // The battle goes on behind the question; once its result is safe there is nothing to lose.
    if (!fighting) setLeavingBattle(false);
  }, [fighting]);
  useBackEntry("leagueBattle", fighting, ignoreForward, askToLeaveBattle);
  const badges = envelope?.league.badges ?? run?.badges ?? 0;
  const gym = useMemo(() => nextGym(badges), [badges]);
  const timing = gymRoamTiming(status);
  const gymName = gym ? localizeGymName(gym.displayName, runtime.locale) : undefined;
  const talking =
    stage === "tutor" || stage === "gatekeeper" || (stage === "dialogue" && gym !== null);
  const hint = gymName ? `${copy.gym} ${gymName}` : "";
  const onInteract = useCallback(() => {
    setStage("dialogue");
  }, []);
  const town = useMemo(() => createWorldMapModel(runtime.runtimeAssets.tilemap), [runtime]);
  const { model, roam } = useMemo(() => {
    if (!gym) return { model: town, roam: null };
    const roam = createGymRoam({ model: withTutorNpc(town), gym, timing, hint, onInteract });
    return { model: withGymNpc(town, roam.npc), roam };
  }, [town, gym, timing, hint, onInteract]);
  useEffect(() => {
    preloadedGymFrames = gym
      ? Array.from({ length: 16 }, (_, index) => {
          const image = new Image();
          image.src = gymFrameUrl(gym.npcKey, index + 1);
          return image;
        })
      : [];
    for (const image of preloadedGymFrames) void image.decode().catch(() => {});
  }, [gym]);
  const closed = useCallback(() => {
    exitRef.current("run-changed");
  }, []);
  const sessionReady = !!session;
  useEffect(() => {
    if (!sessionReady) return;
    let cancelled = false;
    setPlateau(null);
    loadLeaguePlateau().then(
      model => !cancelled && setPlateau(model),
      () => {
        plateauFailedAt.current = Date.now();
        if (!cancelled) setPlateau("failed");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [sessionReady, plateauLoads]);
  useEffect(() => {
    // Without its map the plateau cannot be shown; the trainer waits beside its exit instead.
    if (!session || place !== "plateau" || plateau !== "failed") return;
    session.store.setLocalPlayerPosition(townBesidePlateau(town));
    setPlace("town");
  }, [session, place, plateau, town]);
  const travel = useCallback(
    (exit: WorldMapExitModel) => {
      const to = leagueFieldPlace(exit.target);
      const destination = to === "town" ? town : to === "plateau" ? plateau : null;
      // A trainer kept at the exit by a failed load tries again now and then.
      if (destination === "failed" && Date.now() - plateauFailedAt.current > 10_000)
        setPlateauLoads(count => count + 1);
      if (!session || !to || !destination || destination === "failed") return false;
      // Stopping the field records where it left the trainer; the arrival then replaces it.
      stopFieldRef.current?.();
      session.store.setLocalPlayerPosition(leagueFieldArrival(destination, exit, to));
      setPlace(to);
      return true;
    },
    [session, town, plateau],
  );
  const openDex = useCallback(() => {
    // An encounter already starting would be cut off by stopping the field.
    if (document.querySelector("[data-world-battle-transition][data-active]")) return;
    // The dex covers the map: the field stops (saving where the trainer stands) like a gym
    // battle does, and a fresh field starts from that spot when the dex closes.
    stopFieldRef.current?.();
    setStage("dex");
  }, []);
  const closeDex = useCallback(() => setStage("field"), []);
  const activate = useCallback(
    (
      save: LeagueSaveEnvelope,
      resolved = false,
      tutorLessons: readonly LeagueTutorLesson[] = [],
    ) => {
      const storage = createLeagueSaveStorage(save);
      const recovered = applyTutorLessons(save, tutorLessons);
      if (recovered !== save) storage.replace(recovered, true);
      setSaving("idle");
      const store = createGameStateStore({ storage });
      // A trainer who left the page on the plateau comes back there.
      setPlace(leagueFieldPlace(store.getCurrentLocalPlayer().position.mapKey) ?? "town");
      setRecoveringBadge(pendingBadgeResults(storage.getEnvelope()).length > 0);
      setSession({
        storage,
        store,
        battle: createBattleUiStore(),
        initialSaveTrigger: resolved ? "resolve" : "checkpoint",
      });
    },
    [],
  );
  const runId = run?.id;
  const seasonId = status.season?.id;
  useEffect(() => {
    cleanLeagueSaves(runId ?? null);
  }, [runId]);
  useEffect(() => {
    let cancelled = false;
    setError("");
    if (!runId || !nickname || seasonId === undefined) return;
    void (async () => {
      const account = await fetchAccountSession();
      if (!account.user) throw new Error("UNAUTHORIZED");
      if (cancelled) return;
      cleanLeagueSaves(runId);
      if (created) {
        activate(initialSave(created, account.user.id, seasonId, nickname, runtime));
        return;
      }
      const remote = await loadLeagueSave(runId);
      if (cancelled) return;
      setTutorClock(toTutorClock(remote.tutor));
      const local = readLeagueSave(runId, account.user.id);
      const result = reconcileLeagueSave(local, remote.save, runId, account.user.id);
      for (const save of [result.save, result.conflict])
        if (save) {
          save.league.badges = remote.run.badges;
          save.league.growth = remote.growth;
        }
      if (result.save && result.conflict) {
        setConflict({
          local: result.save,
          remote: result.conflict,
          tutorLessons: remote.tutorLessons ?? [],
        });
        return;
      }
      const save =
        result.save ??
        initialSave(
          { run: remote.run, starter: remote.starter, growth: remote.growth },
          account.user.id,
          seasonId,
          nickname,
          runtime,
        );
      if (!result.save) setNotice(copy.noSave);
      save.league.badges = remote.run.badges;
      save.league.growth = remote.growth;
      activate(save, false, remote.tutorLessons);
    })().catch(error => {
      if (cancelled) return;
      if (error instanceof LeagueApiError && error.code === "LEAGUE_RUN_NOT_ACTIVE") closed();
      else setError(copy.saveInvalid);
    });
    return () => {
      cancelled = true;
    };
  }, [
    runId,
    seasonId,
    nickname,
    retry,
    created,
    activate,
    closed,
    runtime,
    copy.noSave,
    copy.saveInvalid,
  ]);
  const openSession = useRef<GrowthSession | null>(null);
  useEffect(() => {
    if (!session || conflict) return;
    openSession.current = session;
    let stopMints = () => {};
    const sync = startServerSaveSync(
      session.storage,
      setSaving,
      (remote, tutorLessons) => {
        stopMints();
        setConflict({
          local: structuredClone(session.storage.getEnvelope()),
          remote,
          tutorLessons,
        });
      },
      closed,
      session.initialSaveTrigger,
    );
    const stopSeen = startLeagueSeenReporter({
      runId: session.storage.getEnvelope().runId,
      battle: session.battle,
      store: session.store,
    });
    stopMints = startLeagueMintQueue(
      session.store,
      session.storage,
      runtime.runtimeAssets,
      session.battle,
      closed,
      code => setNotice(code === "LEAGUE_MINT_LIMIT" ? copy.maxMints : copy.error),
      setMintDelayed,
    );
    return () => {
      // Field shutdown persists the last position before the final upload snapshots the save.
      stopFieldRef.current?.();
      openSession.current = null;
      sync.exit("unmount");
      sync.stop();
      stopMints();
      stopSeen();
    };
  }, [session, runtime, closed, conflict, copy.maxMints, copy.error]);
  const uploaded = envelope?.dirty === false;
  useEffect(() => {
    if (session) cleanBadgeResults(session.storage.getEnvelope());
  }, [session, uploaded]);
  function chooseSave(save: LeagueSaveEnvelope) {
    if (!conflict) return;
    const selected = {
      ...save,
      serverRev: conflict.remote.serverRev,
      dirty: true,
      rev: Math.max(save.rev, conflict.remote.rev) + 1,
      writerId: leagueSaveWriterId(),
    };
    const choice = save === conflict.local ? "local" : "server";
    recordClientBreadcrumb(`league.save.conflict.choose.${choice}`, { revision: selected.rev });
    setConflict(null);
    // The conflict screen closed any gym battle or lesson, so neither can bring the field back.
    setStage("field");
    activate(selected, true, conflict.tutorLessons);
  }
  if (conflict)
    return (
      <SaveConflictPanel
        copy={copy}
        locale={runtime.locale}
        conflict={conflict}
        onChoose={chooseSave}
      />
    );
  if (!nickname) return <NicknameForm copy={copy} locale={runtime.locale} onSaved={setNickname} />;
  if (!status.season) return <Text className="px-[14px]">{copy.noSeason}</Text>;
  if (!run)
    return (
      <StarterSelect
        season={status.season}
        locale={runtime.locale}
        copy={copy}
        // Together: with only me.run set, the save effect would look for a server save instead.
        onStarted={result => {
          setCreated(result);
          onRunStarted(result.run);
        }}
        onRunChanged={closed}
      />
    );
  if (error)
    return (
      <div className="px-[14px]">
        <Notice
          tone="danger"
          action={
            <div className="flex flex-wrap gap-2">
              <Button
                size="small"
                onClick={() => {
                  setError("");
                  setRetry(n => n + 1);
                }}
              >
                {copy.retry}
              </Button>
              <Button size="small" onClick={() => onExit("home")}>
                {copy.home}
              </Button>
            </div>
          }
        >
          {error}
        </Notice>
      </div>
    );
  if (!session)
    return (
      <Text role="status" tone="muted" className="px-[14px]">
        {copy.loading}
      </Text>
    );
  if (
    stage === "field" &&
    !battleActive &&
    session.store.getCurrentLocalPlayer().deferredMoveLearnings?.length
  )
    return (
      <LeagueMobileFieldShell>
        <DeferredMoveLearning session={session} locale={runtime.locale} />
      </LeagueMobileFieldShell>
    );
  return (
    <LeagueMobileFieldShell>
      <GrowthMobileStatus
        storage={session.storage}
        copy={copy}
        status={saving}
        nextGym={gymName}
        onExit={() => (fighting ? setLeavingBattle(true) : onExit("home"))}
        dexLabel={getDexCopy(runtime.locale).open}
        onDex={stage === "field" && !battleActive && !recoveringBadge ? openDex : undefined}
        locale={runtime.locale}
        test={status.test}
        inert={talking}
      />
      <ConfirmDialog
        open={leavingBattle && fighting}
        onOpenChange={setLeavingBattle}
        title={copy.leaveBattleTitle}
        description={copy.leaveBattleHelp}
        cancelLabel={copy.leaveBattleStay}
        confirmLabel={copy.leaveBattleConfirm}
        // A gym battle left open on the server is closed when the next one starts (growth_store.rs).
        onConfirm={() => onExit("home")}
        onCloseAutoFocus={event => {
          // Back to the battle rather than the home button, so the game keys keep working.
          event.preventDefault();
          document
            .querySelector<HTMLElement>("[data-poke-lounge-league-field]")
            ?.focus({ preventScroll: true });
        }}
      />
      {recoveringBadge ? (
        <BadgeResultRecovery
          session={session}
          runtime={runtime}
          copy={copy}
          onDone={(message, lost) => {
            if (lost) roam?.endAppearance();
            if (message) setBriefNotice({ message });
            setRecoveringBadge(false);
          }}
          onLater={() => setRecoveringBadge(false)}
          onRunClosed={closed}
        />
      ) : stage === "dex" ? (
        <div
          className="relative z-50 col-[1/-1] row-[2/-1] min-h-0 overflow-hidden"
          data-league-dex-stage=""
        >
          <LeagueDex
            locale={runtime.locale}
            variant="field"
            owned={ownedLeagueSpecies(session.storage.getEnvelope())}
            onClose={closeDex}
          />
        </div>
      ) : stage === "badge" ? (
        <BadgeFlow
          session={session}
          runtime={runtime}
          JudgedBattle={props.JudgedBattle}
          copy={copy}
          onRunClosed={closed}
          onFightingChange={setGymFighting}
          isSessionOpen={() => openSession.current === session}
          onBack={() => setStage("field")}
          onDone={message => {
            if (session.storage.getEnvelope().league.badges === badges) roam?.endAppearance();
            setBriefNotice({ message });
            setStage("field");
          }}
        />
      ) : place === "plateau" && !(plateau && plateau !== "failed") ? (
        <p role="status" className="px-[14px]">
          {copy.loading}
        </p>
      ) : (
        <LeagueFieldRuntime
          key={`${place}:${tutorVisits}`}
          place={place}
          onTutorInteract={openTutor}
          onGatekeeperInteract={openGatekeeper}
          onTravel={travel}
          runtime={runtime}
          gymName={place === "town" ? gymName : undefined}
          model={place === "plateau" && plateau && plateau !== "failed" ? plateau : model}
          roam={place === "town" ? (roam ?? undefined) : undefined}
          stopRef={stopFieldRef}
          store={session.store}
          battleStore={session.battle}
          expMultiplierPermille={session.storage.getEnvelope().league.growth.expMultiplierPermille}
          onExit={() => onExit("home")}
          briefNotice={briefNotice}
          // Held here, so an error raised during a battle or another screen shows once the field is
          // back. The delay notice also leaves by itself when the catch is confirmed.
          lastingNotice={notice || (mintDelayed ? copy.mintDelayed : "")}
          onBriefNoticeEnd={endBriefNotice}
          onDismissLastingNotice={() => (notice ? setNotice("") : setMintDelayed(false))}
          dialogue={
            stage === "gatekeeper" ? (
              <GatekeeperFlow
                locale={runtime.locale}
                status={status}
                me={me}
                save={session.storage.getEnvelope()}
                confirmLabel={copy.confirm}
                onEnter={() => {
                  void primePokeLoungeAudio();
                  onEnterLeague();
                }}
                onClose={closeTalk}
              />
            ) : stage === "tutor" ? (
              <TutorFlow
                session={session}
                locale={runtime.locale}
                confirmLabel={copy.confirm}
                clock={tutorClock}
                onClock={setTutorClock}
                onClose={closeTalk}
              />
            ) : talking && gym && gymName ? (
              <GymDialogue
                npcKey={gym.npcKey}
                speaker={gymName}
                line={
                  (Object.hasOwn(copy.gymBattleLines, gym.npcKey)
                    ? copy.gymBattleLines[gym.npcKey]
                    : undefined) ?? copy.gymBattleFallback
                }
                confirmLabel={copy.confirm}
                onConfirm={() => {
                  void primePokeLoungeAudio();
                  stopFieldRef.current?.();
                  // A new battle would make the server drop one it has not judged yet.
                  if (pendingBadgeResults(session.storage.getEnvelope()).length > 0) {
                    setRecoveringBadge(true);
                    setStage("field");
                  } else setStage("badge");
                }}
              />
            ) : null
          }
        />
      )}
    </LeagueMobileFieldShell>
  );
}
