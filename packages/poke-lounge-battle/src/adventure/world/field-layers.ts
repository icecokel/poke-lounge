/**
 * The one place that says how the field is stacked. FIELD_LAYERS.md explains the rules for
 * people making maps and art; `pnpm check:field-map` holds a map file to them.
 */

/** The four tile layers every map has, by what they are for. */
export const FIELD_TILE_LAYER = {
  /** Ground the trainer walks on, and water. Never collides. */
  ground: "Below Player",
  /** Flat decoration lying on the ground. Never collides. */
  groundDecor: "Ground Leaves",
  /** Things that stand on the ground and block the way. The only layer with collision. */
  structures: "World",
  /** Whatever hangs over a trainer's head. Never collides. */
  overhead: "Above Player",
} as const;

/** Object layers a map must have, and the zone layers it may have. */
export const FIELD_REQUIRED_OBJECT_LAYERS = ["Npcs", "SpawnPoints", "TallGrassZones"] as const;
export const FIELD_ZONE_LAYERS = ["TallGrassZones", "FishingZones", "IndoorZones"] as const;

/** Bottom to top. A new layer takes a free number here, never a literal elsewhere. */
export const FIELD_LAYER_DEPTH = {
  ground: 0,
  groundDecor: 5,
  structures: 10,
  grassBase: 15,
  grassForeground: 18,
  actors: 20,
  /** Grass that hides a walking trainer's legs. */
  grassStep: 21,
  overhead: 40,
} as const;

/** Who is drawn in front when two actors' feet are on the same pixel row. */
export const FIELD_ACTOR_TIE = { object: 0, remotePlayer: 1, follower: 2, localPlayer: 3 } as const;

/**
 * Order inside the actor layer: the lower an actor's feet are on the map, the further in front it
 * is drawn. Trainers, NPCs, followers and tall scenery all use this, so none needs its own rule.
 */
export function fieldActorDepth(
  feetY: number,
  tie: (typeof FIELD_ACTOR_TIE)[keyof typeof FIELD_ACTOR_TIE] = FIELD_ACTOR_TIE.object,
): number {
  return Math.max(0, Math.round(feetY)) * 4 + tie;
}

/** A tall tree's crown stands where its trunk does: trainers south of the root pass in front. */
export function fieldCanopyDepth(rootY: number): number {
  return fieldActorDepth(rootY, FIELD_ACTOR_TIE.localPlayer);
}
