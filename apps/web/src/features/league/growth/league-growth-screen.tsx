"use client";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { fetchAccountSession } from "@/components/poke-lounge/runtime/game/network/account-session";
import { primePokeLoungeAudio } from "@/components/poke-lounge/runtime/game/audio/poke-lounge-audio";
import {
  createDefaultLocalPlayer,
  createGameStateStore,
} from "@/components/poke-lounge/runtime/game/state/game-state-store";
import type { GameStateStore, PlayerPokemon } from "@/features/poke-lounge/contracts/game-state";
import {
  createStoredBattlePokemon,
  type RomPersonalRecordCollection,
  type RomRefinedMoveCollection,
} from "@poke-lounge/battle/adventure/battle/wild-battle-factory";
import { createPlayerPokemonMovesForLevel } from "@poke-lounge/battle/adventure/battle/level-up-moves";
import {
  getRuntimeGrowthExperienceTable,
  getRuntimePokemonSpeciesGrowthRate,
  getRuntimePokemonSpeciesSummary,
} from "@poke-lounge/battle/adventure/data/game-data-json";
import { getPokemonIdentityKey } from "@/features/poke-lounge/domain/player/player-helpers";
import { Button, Heading, Notice, Text } from "@/components/poke-lounge/ui-kit";
import { localizePokemonName } from "@/components/poke-lounge/runtime/game/i18n/runtime-game-localization";
import { ChevronRight } from "lucide-react";
import { recordClientBreadcrumb } from "@/lib/client-diagnostics";
import { LeagueApiError } from "../api/core";
import { loadLeagueSave, type GrowthStart } from "../api/growth";
import type { LeagueGrowthScreenProps } from "../contract";
import {
  createLeagueSaveStorage,
  leagueSaveWriterId,
  readLeagueSave,
  cleanLeagueSaves,
  type LeagueSaveEnvelope,
  type LeagueSaveStorage,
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
import { NicknameForm } from "./nickname-form";
import { StarterSelect } from "./starter-select";
import { LeagueFieldRuntime } from "./field-runtime";
import { GrowthMobileStatus } from "./growth-hud";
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
import { BadgeFlow, BadgeMoveLearning } from "./badge-flow";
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

export interface GrowthSession {
  storage: LeagueSaveStorage;
  store: GameStateStore;
  battle: BattleUiStore;
  initialSaveTrigger: "checkpoint" | "resolve";
}
function initialSave(
  result: GrowthStart,
  userId: string,
  seasonId: number,
  nickname: string,
  runtime: LeagueGrowthScreenProps["runtime"],
): LeagueSaveEnvelope {
  const mon = result.starter;
  const growthRate = getRuntimePokemonSpeciesGrowthRate(mon.speciesId) ?? 0;
  const starter: PlayerPokemon = {
    ...mon,
    name: getRuntimePokemonSpeciesSummary(mon.speciesId)?.name ?? `#${mon.speciesId}`,
    experience: getRuntimeGrowthExperienceTable(growthRate)[mon.level] ?? 0,
    growthRate,
    happiness: 70,
    heldItemId: 0,
    effortValues: { hp: 0, attack: 0, defense: 0, specialAttack: 0, specialDefense: 0, speed: 0 },
    moves: createPlayerPokemonMovesForLevel(mon.speciesId, mon.level),
  };
  const battle = createStoredBattlePokemon({
    pokemon: starter,
    personalRecords: runtime.runtimeAssets.json.get(
      "romPersonalData",
    ) as RomPersonalRecordCollection,
    moveRecords: runtime.runtimeAssets.json.get(
      "romRefinedBattleRecords",
    ) as RomRefinedMoveCollection,
  });
  const player = createDefaultLocalPlayer(userId);
  player.displayName = nickname;
  player.inventory = { pokeball: 99 };
  player.party[0] = {
    slotIndex: 0,
    pokemon: {
      ...starter,
      maxHp: battle.maxHp,
      currentHp: battle.maxHp,
      attack: battle.attack,
      defense: battle.defense,
      speed: battle.speed,
      status: "normal",
    },
  };
  return {
    version: 1,
    runId: result.run.id,
    seasonId,
    userId,
    rev: 1,
    serverRev: 0,
    dirty: true,
    savedAtMs: Date.now(),
    game: { currentPlayerId: userId, playersById: { [userId]: player } },
    league: {
      monIds: { [getPokemonIdentityKey(starter)!]: mon.monId },
      pendingMints: [],
      rejectedMints: [],
      badges: result.run.badges,
      growth: result.growth,
    },
  };
}
export function LeagueGrowthScreen(props: LeagueGrowthScreenProps) {
  const { runtime, status, me, onExit, onEnterLeague } = props;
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
  const [notice, setNotice] = useState("");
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
  const [place, setPlace] = useState<LeagueFieldPlace>("town");
  const [plateau, setPlateau] = useState<WorldMapModel | "failed" | null>(null);
  const [plateauLoads, setPlateauLoads] = useState(0);
  const plateauFailedAt = useRef(0);
  const [tutorVisits, setTutorVisits] = useState(0);
  const [tutorClock, setTutorClock] = useState<TutorClock>({ changeAt: 0, learned: false });
  const openTutor = useCallback(() => setStage("tutor"), []);
  const openGatekeeper = useCallback(() => setStage("gatekeeper"), []);
  const closeTutor = () => {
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
  const closeGatekeeper = () => {
    setTutorVisits(count => count + 1);
    setStage("field");
  };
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
  useEffect(() => {
    if (!session || conflict) return;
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
    );
    return () => {
      // Field shutdown persists the last position before the final upload snapshots the save.
      stopFieldRef.current?.();
      sync.exit("unmount");
      sync.stop();
      stopMints();
      stopSeen();
    };
  }, [session, runtime, closed, conflict, copy.maxMints, copy.error]);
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
      <section className="space-y-4 px-[14px]">
        <Heading>{copy.conflict}</Heading>
        <p>{copy.conflictHelp}</p>
        {(
          [
            [copy.localSave, copy.localSaveHelp, conflict.local],
            [copy.serverSave, copy.serverSaveHelp, conflict.remote],
          ] as const
        ).map(([label, description, save]) => {
          const savedAt = new Date(save.savedAtMs);
          const party = save.game.playersById[save.game.currentPlayerId]?.party
            .flatMap(({ pokemon }) =>
              pokemon
                ? [`${localizePokemonName(pokemon.name, runtime.locale)} Lv${pokemon.level}`]
                : [],
            )
            .join(", ");
          return (
            <Button
              key={label}
              variant="secondary"
              className="w-full justify-between gap-3 px-3 py-3 text-start whitespace-normal"
              onClick={() => chooseSave(save)}
            >
              <span className="grid min-w-0 gap-1 [overflow-wrap:anywhere]">
                <strong>{label}</strong>
                <span className="text-xs font-normal">{description}</span>
                <span className="text-xs font-normal">
                  {copy.savedAt}{" "}
                  {Number.isFinite(savedAt.getTime()) ? (
                    <time dateTime={savedAt.toISOString()}>
                      {savedAt.toLocaleString(runtime.locale)}
                    </time>
                  ) : (
                    "—"
                  )}
                  {" · "}
                  {copy.badges} {save.league.badges}/8
                </span>
                <span className="text-xs font-normal">
                  {copy.party} · {party || "—"}
                </span>
              </span>
              <ChevronRight className="shrink-0" size={18} aria-hidden="true" />
            </Button>
          );
        })}
      </section>
    );
  if (!nickname) return <NicknameForm copy={copy} locale={runtime.locale} onSaved={setNickname} />;
  if (!status.season) return <Text className="px-[14px]">{copy.noSeason}</Text>;
  if (!run)
    return (
      <StarterSelect
        season={status.season}
        locale={runtime.locale}
        copy={copy}
        onStarted={setCreated}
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
        <BadgeMoveLearning session={session} locale={runtime.locale} />
      </LeagueMobileFieldShell>
    );
  return (
    <LeagueMobileFieldShell>
      <GrowthMobileStatus
        storage={session.storage}
        copy={copy}
        status={saving}
        nextGym={gymName}
        onExit={() => onExit("home")}
        dexLabel={getDexCopy(runtime.locale).open}
        onDex={stage === "field" && !battleActive ? openDex : undefined}
        locale={runtime.locale}
        test={status.test}
        notice={notice}
        inert={talking}
        onDismissNotice={() => setNotice("")}
      />
      {stage === "dex" ? (
        <div
          className="relative z-50 col-[1/-1] row-[2/-1] min-h-0 overflow-hidden"
          data-league-dex-stage=""
        >
          <LeagueDex locale={runtime.locale} variant="field" onClose={closeDex} />
        </div>
      ) : stage === "badge" ? (
        <BadgeFlow
          session={session}
          runtime={runtime}
          JudgedBattle={props.JudgedBattle}
          copy={copy}
          onRunClosed={closed}
          onBack={() => setStage("field")}
          onDone={message => {
            if (session.storage.getEnvelope().league.badges === badges) roam?.endAppearance();
            setNotice(message);
            // The result covers the top of the field, so it leaves by itself.
            setTimeout(() => setNotice(now => (now === message ? "" : now)), 5_000);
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
                onClose={closeGatekeeper}
              />
            ) : stage === "tutor" ? (
              <TutorFlow
                session={session}
                locale={runtime.locale}
                confirmLabel={copy.confirm}
                clock={tutorClock}
                onClock={setTutorClock}
                onClose={closeTutor}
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
                  setStage("badge");
                }}
              />
            ) : null
          }
        />
      )}
    </LeagueMobileFieldShell>
  );
}
