import type { CompletedTileStep, TileCoordinate } from "./tile-steps";

export interface TallGrassTileRegion {
  tileX: number;
  tileY: number;
  width: number;
  height: number;
}

export type TallGrassTileLookup = (tile: TileCoordinate) => boolean;

export function isTallGrassStep(
  step: CompletedTileStep | null,
  hasTallGrassAt: TallGrassTileLookup,
): step is CompletedTileStep {
  return step !== null && hasTallGrassAt(step.to);
}
