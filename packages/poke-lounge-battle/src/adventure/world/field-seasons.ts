/**
 * The field changes with the season: each season has its own map, tileset and tall grass art.
 * FIELD_LAYERS.md explains how a season's map is made and what all seasons must share.
 */
export type FieldSeasonId = "summer" | "autumn" | "winter";

export type FieldSeason = {
  mapUrl: string;
  tilesetKey: string;
  tilesetName: string;
  tilesetUrl: string;
  grassTilesUrl: string;
  grassStepUrl: string;
  /**
   * The League Plateau, a second map reached through the town map's "league-plateau" exit (its
   * `Worlds` layer). Only the League field goes there; elsewhere the exit is a closed map edge.
   */
  leaguePlateau: { mapUrl: string; tilesetUrl: string };
};

/** A season with no entry here has no map yet and shows FIELD_SEASON_FALLBACK's instead. */
export const FIELD_SEASONS: Partial<Record<FieldSeasonId, FieldSeason>> = {
  autumn: {
    mapUrl: "/maps/pokemmo-reference/town.json",
    tilesetKey: "autumn-forest-32px-extruded",
    tilesetName: "autumn-forest-32px-extruded",
    tilesetUrl: "/assets/poke-lounge/world/autumn-forest-32px-extruded.png",
    grassTilesUrl: "/assets/poke-lounge/world/autumn-forest-grass.png",
    grassStepUrl: "/assets/poke-lounge/world/original-rice/14-tall-golden-grass-step.png",
    leaguePlateau: {
      mapUrl: "/maps/pokemmo-reference/league-plateau-autumn.json",
      tilesetUrl: "/assets/poke-lounge/world/league-plateau/autumn-atlas.png",
    },
  },
  winter: {
    mapUrl: "/maps/pokemmo-reference/winter-town.json",
    tilesetKey: "winter-town",
    tilesetName: "winter-town",
    tilesetUrl: "/assets/poke-lounge/world/winter/town-atlas.png",
    grassTilesUrl: "/assets/poke-lounge/world/winter/snow-grass-atlas.png",
    grassStepUrl: "/assets/poke-lounge/world/winter/snow-grass-step.png",
    leaguePlateau: {
      mapUrl: "/maps/pokemmo-reference/league-plateau-winter.json",
      tilesetUrl: "/assets/poke-lounge/world/league-plateau/winter-atlas.png",
    },
  },
};

export const FIELD_SEASON_FALLBACK = "autumn" satisfies FieldSeasonId;

/** The season of each month, January first, by the calendar in Korea. */
export const FIELD_SEASON_BY_MONTH: readonly FieldSeasonId[] = [
  "winter",
  "winter",
  "summer",
  "summer",
  "summer",
  "summer",
  "summer",
  "summer",
  "autumn",
  "autumn",
  "autumn",
  "winter",
];

const KOREA_OFFSET_MS = 9 * 60 * 60 * 1000;

export function resolveFieldSeasonId(date: Date): FieldSeasonId {
  const month = new Date(date.getTime() + KOREA_OFFSET_MS).getUTCMonth();
  return FIELD_SEASON_BY_MONTH[month] ?? FIELD_SEASON_FALLBACK;
}

/**
 * The season to show at `date`. `pinned` (the NEXT_PUBLIC_FIELD_SEASON setting) holds the field
 * on one season whatever the date, for an event or to look at another season's map.
 */
export function resolveFieldSeason(date: Date, pinned?: string): FieldSeason {
  const wanted = pinned && pinned in FIELD_SEASONS ? (pinned as FieldSeasonId) : null;
  const season = FIELD_SEASONS[wanted ?? resolveFieldSeasonId(date)];
  return season ?? FIELD_SEASONS[FIELD_SEASON_FALLBACK]!;
}
