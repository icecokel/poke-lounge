import { resolveFieldSeason } from "./field-seasons";

export { NURSE_HEAL_DURATION_MS } from "../../timing";
export const NURSE_INTERACTION_DISTANCE = 56;

export const FIELD_NPC_BASE = {
  displaySize: {
    width: 40,
    height: 40,
  },
  hitbox: {
    width: 24,
    height: 20,
    offsetX: 4,
    offsetY: 12,
  },
} as const;

/**
 * The season in force when this page or process loaded. A tab left open across a change of
 * season keeps its map until it reloads.
 */
export const FIELD_SEASON = resolveFieldSeason(new Date(), process.env.NEXT_PUBLIC_FIELD_SEASON);

export const FIELD_MAP = {
  key: "town",
  ...FIELD_SEASON,
  tallGrass: {
    regionLayerName: "TallGrassZones",
    baseLayerName: "Tall Grass",
    foregroundLayerName: "Tall Grass Foreground",
    baseTileIndex: 757,
    foregroundTileIndex: 758,
  },
  /** Optional object layer of water rectangles the player can fish in from the shore. */
  fishing: {
    regionLayerName: "FishingZones",
  },
  player: {
    textureKey: "currentPlayer",
    atlasUrl: "/assets/poke-lounge/player/hero-atlas.png",
    atlasJsonUrl: "/assets/poke-lounge/player/hero-atlas.json",
    sourceFrames: "/assets/poke-lounge/textures/a_0_8_1_0069/hero_1.png..hero_16.png",
    displaySize: {
      width: 40,
      height: 40,
    },
    hitbox: {
      width: 24,
      height: 24,
      offsetX: 4,
      offsetY: 8,
    },
    frameNames: {
      back: "hero-back",
      front: "hero-front",
      left: "hero-left",
      right: "hero-right",
    },
    walkAnimationKeys: {
      back: "hero-back-walk",
      front: "hero-front-walk",
      left: "hero-left-walk",
      right: "hero-right-walk",
    },
  },
  npcs: {
    nurse: {
      ...FIELD_NPC_BASE,
      hitbox: { width: 16, height: 10, offsetX: 8, offsetY: 22 },
      textureKey: "field-npc-nurse",
      imageUrl: "/assets/poke-lounge/textures/a_0_8_1_0133/pcwoman1_5.png",
    },
    soloChallenger: {
      ...FIELD_NPC_BASE,
      textureKey: "field-npc-solo-challenger",
      imageUrl: "/assets/poke-lounge/textures/a_0_8_1_0039/gentleman_5.png",
    },
    storagePc: {
      displaySize: {
        width: 40,
        height: 40,
      },
      hitbox: {
        width: 26,
        height: 18,
        offsetX: 3,
        offsetY: 14,
      },
      textureKey: "field-object-storage-pc",
      imageUrl: "/assets/poke-lounge/textures/a_0_7_0_0093/tmfl04_door1.png",
    },
  },
  sourceRepository: "aaron5670/PokeMMO-Online-Realtime-Multiplayer-Game",
  defaultSpawn: "Spawn Point",
  fallbackSpawn: {
    x: 624,
    y: 688,
  },
  recoverySpawn: {
    x: 624,
    y: 448,
    facing: "back",
  },
  encounterAreas: [
    {
      id: "town-west-field",
      x: 0,
      y: 64,
      width: 640,
      height: 512,
    },
    {
      id: "town-plaza-field",
      x: 640,
      y: 64,
      width: 640,
      height: 512,
    },
    {
      id: "town-south-field",
      x: 0,
      y: 576,
      width: 1280,
      height: 192,
    },
  ],
  maxPlayers: 8,
} as const;

// Movement, collision and saves use the sprite center. Grass uses the point between the feet.
export const PLAYER_FEET_OFFSET = FIELD_MAP.player.displaySize.height / 2;

export function playerFeet(position: { x: number; y: number }) {
  return { x: position.x, y: position.y + PLAYER_FEET_OFFSET };
}

export function resolveFieldEncounterAreaId(
  position: { x: number; y: number },
  areas: ReadonlyArray<{
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
  }> = FIELD_MAP.encounterAreas,
): string | null {
  const area = areas.find(function findItem(candidate) {
    return (
      position.x >= candidate.x &&
      position.x < candidate.x + candidate.width &&
      position.y >= candidate.y &&
      position.y < candidate.y + candidate.height
    );
  });

  return area?.id ?? null;
}
