import { FIELD_MAP } from "@/components/poke-lounge/runtime/game/world/field-map";
import {
  createWorldMapModel,
  type WorldMapExitModel,
  type WorldMapModel,
} from "@/components/poke-lounge/runtime/game/world/world-map-model";
import {
  getPlayerHitbox,
  type WorldPosition,
} from "@/components/poke-lounge/runtime/game/world/world-runtime-motion";
import type { PlayerPosition } from "@poke-lounge/battle/adventure/player/player-types";

/**
 * The League field has two maps: the town every field shares, and the League Plateau east of it,
 * where the gatekeeper lets trainers with all badges into the League. The maps' `Worlds` layers
 * hold the exits between them. Only the League field follows those exits; in a room the town's
 * east exit is just the map's edge.
 */
export type LeagueFieldPlace = "town" | "plateau";

export const LEAGUE_FIELD_MAP_KEYS: Record<LeagueFieldPlace, string> = {
  town: FIELD_MAP.key,
  plateau: "league-plateau",
};

export function leagueFieldPlace(mapKey: string): LeagueFieldPlace | null {
  return mapKey === LEAGUE_FIELD_MAP_KEYS.plateau
    ? "plateau"
    : mapKey === LEAGUE_FIELD_MAP_KEYS.town
      ? "town"
      : null;
}

/**
 * The gatekeeper borrows the field challenger's place in the Npcs layer (and its hitbox) but wears
 * HeartGold's policeman (a/0/8/1 member 37, front frame), facing the trainers who walk up to the door.
 */
export const LEAGUE_GATEKEEPER_ROLE = "leagueGatekeeper";
export const LEAGUE_GATEKEEPER_SPRITE = "/assets/poke-lounge/textures/a_0_8_1_0037/policeman_5.png";

function preload(url: string) {
  return new Promise<void>(resolve => {
    const image = new Image();
    image.onload = image.onerror = () => resolve();
    image.src = url;
  });
}

let plateau: Promise<WorldMapModel> | null = null;

/** Loads the season's League Plateau once per page, with its tileset picture. */
export function loadLeaguePlateau(): Promise<WorldMapModel> {
  plateau ??= (async () => {
    const { mapUrl, tilesetUrl } = FIELD_MAP.leaguePlateau;
    const response = await fetch(mapUrl, { cache: "no-store" });
    if (!response.ok) throw new Error(`LEAGUE_PLATEAU_MAP_${response.status}`);
    const model = createWorldMapModel(await response.json(), { tilesetUrl });
    await Promise.all([preload(tilesetUrl), preload(LEAGUE_GATEKEEPER_SPRITE)]);
    return {
      ...model,
      npcs: model.npcs.map(npc =>
        npc.role === LEAGUE_GATEKEEPER_ROLE ? { ...npc, imageUrl: LEAGUE_GATEKEEPER_SPRITE } : npc,
      ),
    };
  })();
  plateau.catch(() => {
    plateau = null;
  });
  return plateau;
}

/** The exit to another League field map that the trainer standing at `position` has stepped into. */
export function findLeagueFieldExit(
  model: WorldMapModel,
  position: WorldPosition,
): WorldMapExitModel | null {
  const hitbox = getPlayerHitbox(position);
  const x = (hitbox.left + hitbox.right) / 2;
  const y = (hitbox.top + hitbox.bottom) / 2;
  return (
    model.exits.find(
      exit =>
        leagueFieldPlace(exit.target) !== null &&
        x >= exit.x &&
        x < exit.x + exit.width &&
        y >= exit.y &&
        y < exit.y + exit.height,
    ) ?? null
  );
}

/**
 * Where a trainer stands after walking through `exit` into `model`: its spawn point, facing on
 * into the map they entered. Without the spawn point they start at the map's own spawn.
 */
export function leagueFieldArrival(
  model: WorldMapModel,
  exit: WorldMapExitModel,
  place: LeagueFieldPlace,
): PlayerPosition {
  const spawn =
    model.spawnPoints.get(exit.spawnPoint) ??
    model.spawnPoints.get(FIELD_MAP.defaultSpawn) ??
    FIELD_MAP.fallbackSpawn;
  return {
    mapKey: LEAGUE_FIELD_MAP_KEYS[place],
    x: Math.round(spawn.x),
    y: Math.round(spawn.y),
    // The plateau lies east of the town: entering it heads east, coming back heads west.
    facing: place === "plateau" ? "right" : "left",
  };
}

/** The town spot beside the plateau exit, for a trainer whose plateau could not be loaded. */
export function townBesidePlateau(town: WorldMapModel): PlayerPosition {
  const spawn = town.spawnPoints.get("from-league-plateau");
  return spawn
    ? { mapKey: FIELD_MAP.key, x: Math.round(spawn.x), y: Math.round(spawn.y), facing: "left" }
    : { mapKey: FIELD_MAP.key, ...FIELD_MAP.recoverySpawn };
}
