"use client";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type RefObject,
  type ReactNode,
} from "react";
import { getPokeLoungeCopy } from "@/components/poke-lounge/poke-lounge-copy";
import { createPokeLoungeGame } from "@/components/poke-lounge/runtime/game/create-poke-lounge-game";
import type { BattleUiStore } from "@/components/poke-lounge/runtime/game/battle/battle-ui-store";
import { BattleScreen } from "@/components/poke-lounge/runtime/game/battle/battle-screen";
import { WorldScreen } from "@/components/poke-lounge/runtime/game/world/world-screen";
import { createWorldFrameStore } from "@/components/poke-lounge/runtime/game/world/world-frame-store";
import { createWorldUiStore } from "@/components/poke-lounge/runtime/game/world/world-ui-store";
import {
  createWorldMapModel,
  createWorldPlayerAtlasModel,
  type WorldMapModel,
} from "@/components/poke-lounge/runtime/game/world/world-map-model";
import type { WorldMapExitModel } from "@/components/poke-lounge/runtime/game/world/world-map-model";
import { createWorldRuntime } from "@/components/poke-lounge/runtime/game/world/world-runtime";
import { worldPlayerCollides } from "@/components/poke-lounge/runtime/game/world/world-runtime-motion";
import { resetVirtualGamepad } from "@/components/poke-lounge/runtime/game/input/virtual-gamepad";
import type { GameStateStore } from "@/features/poke-lounge/contracts/game-state";
import { leagueWildExperiencePolicy } from "@poke-lounge/battle/league/growth/experience";
import type { LeagueRuntime } from "../contract";
import { watchFieldFreezes } from "./field-freeze";
import { createLeagueOfflineRoom } from "./offline-room";
import type { GymRoam } from "./gym-roam";
import { createLeagueFieldChallenger, mountTutorNpc, withTutorNpc } from "./tutor-npc";
import { tutorCopy } from "./tutor-copy";
import { gatekeeperCopy } from "./gatekeeper-copy";
import { findLeagueFieldExit, LEAGUE_FIELD_MAP_KEYS, type LeagueFieldPlace } from "./plateau";
import { mountLeadFollower } from "./lead-follower";
import { GymRoamToast } from "./gym-roam-toast";
import { GrowthGymHud } from "./growth-hud";
import { LeagueFieldNotice, LeagueFieldNoticeStack, type LeagueBriefNotice } from "./field-notices";
import { MOBILE_GAME_VIEWPORT_SIZE } from "@/components/poke-lounge/runtime/game/game-viewport";
import { createLeagueWorldUiView, LEAGUE_NURSE_MESSAGE_MS } from "./world-ui-view";
import {
  MOBILE_FRAME,
  LeagueMobileBattleDock,
  LeagueMobileExploreDock,
  LeagueMobileTalkDock,
  LeagueMobileWorldTask,
} from "./mobile-field-shell";
export function LeagueFieldRuntime({
  place = "town",
  runtime,
  gymName,
  dialogue,
  store,
  battleStore,
  expMultiplierPermille,
  model: injectedModel,
  roam,
  stopRef,
  onTutorInteract,
  onGatekeeperInteract,
  onTravel,
  onExit,
  briefNotice,
  lastingNotice,
  onBriefNoticeEnd,
  onDismissLastingNotice,
}: {
  /** The town has the move tutor and the roaming gym leader; the plateau has the gatekeeper. */
  place?: LeagueFieldPlace;
  runtime: LeagueRuntime;
  gymName?: string;
  dialogue?: ReactNode;
  store: GameStateStore;
  battleStore: BattleUiStore;
  expMultiplierPermille: number;
  model?: WorldMapModel;
  roam?: GymRoam;
  stopRef: RefObject<(() => void) | null>;
  onTutorInteract(): void;
  onGatekeeperInteract?(): void;
  /** The trainer stepped into an exit to the other map; true once the field is leaving. */
  onTravel?(exit: WorldMapExitModel): boolean;
  onExit(): void;
  /** Shown before the lasting notice, which comes back once this one is gone. */
  briefNotice: LeagueBriefNotice | null;
  lastingNotice: string;
  onBriefNoticeEnd(): void;
  onDismissLastingNotice(): void;
}) {
  const plateau = place === "plateau";
  const mount = useRef<HTMLDivElement>(null);
  const resources = useMemo(() => {
    const model = injectedModel ?? createWorldMapModel(runtime.runtimeAssets.tilemap);
    const collisionModel = plateau ? model : withTutorNpc(model);
    const frame = createWorldFrameStore();
    const ui = createWorldUiStore();
    return {
      model,
      frame,
      collisionModel,
      world: createWorldRuntime(collisionModel, frame),
      ui,
      uiView: createLeagueWorldUiView(
        ui,
        LEAGUE_NURSE_MESSAGE_MS,
        runtime.locale,
        // The town's area names follow coordinates, which mean nothing on the plateau.
        plateau ? gatekeeperCopy(runtime.locale).place : undefined,
      ),
      battle: battleStore,
      atlas: createWorldPlayerAtlasModel(runtime.runtimeAssets.playerAtlas.data),
    };
  }, [runtime, injectedModel, battleStore, plateau]);
  const snapshot = useSyncExternalStore(
    resources.battle.subscribe,
    resources.battle.getSnapshot,
    resources.battle.getSnapshot,
  );
  const battle = !!snapshot.presentation;
  const talking = Boolean(dialogue);
  const fieldClear = useSyncExternalStore(
    resources.uiView.subscribe,
    () => {
      const { mobile, areaAnnouncement, fieldMessage, nurseHealing, nurseMessage } =
        resources.uiView.getSnapshot();
      return (
        mobile?.screen === "explore" &&
        !areaAnnouncement &&
        !fieldMessage &&
        !nurseHealing.active &&
        !nurseMessage
      );
    },
    () => false,
  );
  const prompted = useSyncExternalStore(
    resources.uiView.subscribe,
    () => Boolean(resources.uiView.getSnapshot().interactionPrompt),
    () => false,
  );
  // The party and PC screens cover the field, so a notice waits behind them. The world scene
  // publishes `mobile` on every screen size; the control dock needs it too.
  const exploring = useSyncExternalStore(
    resources.uiView.subscribe,
    () => resources.uiView.getSnapshot().mobile?.screen === "explore",
    () => false,
  );
  useLayoutEffect(() => {
    if (mount.current && !plateau) return mountTutorNpc(mount.current);
  }, [plateau]);
  useEffect(() => {
    if (!mount.current) return;
    resetVirtualGamepad();
    const game = createPokeLoungeGame(mount.current, {
      runtimeAssets: runtime.runtimeAssets,
      viewportSize: MOBILE_GAME_VIEWPORT_SIZE,
      gameStateStore: store,
      multiplayerRoom: createLeagueOfflineRoom(),
      competitiveRoundsEnabled: false,
      persistResolvedWildBattles: true,
      battleExperiencePolicy: leagueWildExperiencePolicy(expMultiplierPermille),
      fieldMapKey: LEAGUE_FIELD_MAP_KEYS[place],
      // The plateau's gatekeeper stands where its map's Npcs layer puts him.
      fieldChallenger: plateau
        ? {
            hint: gatekeeperCopy(runtime.locale).name,
            onInteract() {
              game.pause();
              resetVirtualGamepad();
              onGatekeeperInteract?.();
            },
          }
        : createLeagueFieldChallenger({
            gym: roam?.challenger,
            tutorHint: tutorCopy(runtime.locale).name,
            getPlayerPosition: () => resources.world.readLocalPlayer().position,
            pauseField() {
              game.pause();
              roam?.setFieldActive(false);
              resetVirtualGamepad();
            },
            onTutorInteract,
          }),
      worldModel: resources.collisionModel,
      worldFrameStore: resources.frame,
      worldRuntime: resources.world,
      worldUiStore: resources.ui,
      battleUiStore: resources.battle,
    });
    const detach = roam?.attach({
      world: resources.world,
      frame: resources.frame,
      mount: mount.current,
    });
    mount.current.focus();
    let stopped = false;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      detach?.();
      // Destroy persists rounded coordinates; validate them against the stopped NPCs too.
      const position = resources.world.readLocalPlayer().position;
      const rounded = { x: Math.round(position.x), y: Math.round(position.y) };
      if (roam || worldPlayerCollides(rounded, resources.collisionModel)) {
        const limit = Math.max(resources.model.widthInPixels, resources.model.heightInPixels);
        for (let radius = 0; radius <= limit; radius++) {
          const candidates = [];
          for (let dx = -radius; dx <= radius; dx++) {
            for (let dy = -radius; dy <= radius; dy++) {
              if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
              candidates.push({ x: rounded.x + dx, y: rounded.y + dy });
            }
          }
          candidates.sort(
            (a, b) =>
              Math.hypot(a.x - position.x, a.y - position.y) -
              Math.hypot(b.x - position.x, b.y - position.y),
          );
          const safe = candidates.find(
            point => !worldPlayerCollides(point, resources.collisionModel),
          );
          if (!safe) continue;
          resources.world.setLocalPosition(safe, resources.frame.read().camera);
          break;
        }
      }
      game.destroy();
      resetVirtualGamepad();
      if (stopRef.current === stop) stopRef.current = null;
    };
    stopRef.current = stop;
    return stop;
  }, [
    runtime,
    store,
    resources,
    expMultiplierPermille,
    roam,
    stopRef,
    onTutorInteract,
    onGatekeeperInteract,
    place,
    plateau,
  ]);
  useEffect(() => roam?.setFieldActive(!battle && !talking), [roam, battle, talking]);
  useEffect(watchFieldFreezes, []);
  const followerActive = !battle && !talking;
  const travelRef = useRef(onTravel);
  travelRef.current = onTravel;
  useEffect(() => {
    if (!followerActive || !resources.model.exits.length) return;
    let frame = requestAnimationFrame(function check() {
      const exit = findLeagueFieldExit(resources.model, resources.world.readLocalPlayer().position);
      if (exit && travelRef.current?.(exit)) return;
      frame = requestAnimationFrame(check);
    });
    return () => cancelAnimationFrame(frame);
  }, [resources, followerActive]);
  useLayoutEffect(() => {
    if (!mount.current || !followerActive) return;
    return mountLeadFollower({
      mount: mount.current,
      frame: resources.frame,
      // The collision model includes the tutor, so the follower never starts inside them.
      model: resources.collisionModel,
      store,
      ui: resources.ui,
    });
  }, [resources, store, followerActive]);
  const copy = getPokeLoungeCopy(runtime.locale);
  return (
    <>
      <div
        ref={mount}
        tabIndex={talking ? -1 : 0}
        className={`${MOBILE_FRAME} @container/league-field group/league-field`}
        data-poke-lounge-league-field
      >
        <div className={battle ? "hidden" : "absolute inset-0"} inert={talking}>
          <WorldScreen
            atlas={resources.atlas}
            assets={runtime.runtimeAssets}
            competitiveRoundsEnabled={false}
            showRankScoreHud={false}
            frameStore={resources.frame}
            gameStateStore={store}
            model={resources.model}
            copy={copy}
            desktop={false}
            onResultLobby={onExit}
            onResultNewGame={onExit}
            uiStore={resources.uiView}
          />
        </div>
        {battle && (
          <BattleScreen
            copy={copy}
            desktop={false}
            gameStateStore={store}
            uiStore={resources.battle}
          />
        )}
        {!battle && !talking && (
          <LeagueFieldNoticeStack>
            {roam && <GymRoamToast roam={roam} locale={runtime.locale} />}
            {exploring && (
              <LeagueFieldNotice
                locale={runtime.locale}
                brief={briefNotice}
                lasting={lastingNotice}
                onBriefEnd={onBriefNoticeEnd}
                onDismissLasting={onDismissLastingNotice}
              />
            )}
          </LeagueFieldNoticeStack>
        )}
        {gymName && roam && !battle && (
          <GrowthGymHud
            locale={runtime.locale}
            gymName={gymName}
            roam={roam}
            showArrow={fieldClear && !talking}
            prompted={prompted}
          />
        )}
      </div>
      {battle ? (
        <LeagueMobileBattleDock battleStore={resources.battle} copy={copy} inert={talking} />
      ) : talking ? (
        <LeagueMobileTalkDock label={copy.mobile.exploreDeckLabel}>{dialogue}</LeagueMobileTalkDock>
      ) : (
        <LeagueMobileExploreDock copy={copy} inert={talking} uiStore={resources.ui} />
      )}
      {!talking && (
        <LeagueMobileWorldTask battle={battle} copy={copy} uiStore={resources.ui} store={store} />
      )}
    </>
  );
}
