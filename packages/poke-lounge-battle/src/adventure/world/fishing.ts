import type { PlayerFacing } from "../player/player-types";
import { pixelToTile, type PixelPosition, type TileCoordinate } from "./tile-steps";

/** Share of casts that hook a Pokémon. */
export const FISHING_BITE_RATE = 0.7;
export const FISHING_MIN_WAIT_MS = 1_200;
export const FISHING_MAX_WAIT_MS = 2_800;
/** How long "a bite" and "nothing" stay on screen. */
export const FISHING_BITE_MESSAGE_MS = 700;
export const FISHING_MISS_MESSAGE_MS = 1_400;

export const FISHING_ACTION_LABEL = "낚시하기";
export const FISHING_CAST_MESSAGE = "낚싯대를 던졌다…";
export const FISHING_BITE_MESSAGE = "낚였다!";
export const FISHING_MISS_MESSAGE = "아무것도 낚이지 않았다…";

const FACING_STEPS: Record<PlayerFacing, TileCoordinate> = {
  back: { x: 0, y: -1 },
  front: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

/**
 * The water tile a player standing at `position` can cast into: the one they face, or else any
 * tile beside them, so a touch player does not have to line the trainer up exactly.
 */
export function findFishingTile(
  position: PixelPosition,
  facing: PlayerFacing,
  tileSize: number,
  hasFishingAt: (tile: TileCoordinate) => boolean,
): TileCoordinate | null {
  const tile = pixelToTile(position, tileSize);
  const steps = [FACING_STEPS[facing], ...Object.values(FACING_STEPS)];
  for (const step of steps) {
    const target = { x: tile.x + step.x, y: tile.y + step.y };
    if (hasFishingAt(target)) return target;
  }
  return null;
}

export function rollFishingWaitMs(random: () => number): number {
  return Math.round(FISHING_MIN_WAIT_MS + random() * (FISHING_MAX_WAIT_MS - FISHING_MIN_WAIT_MS));
}
