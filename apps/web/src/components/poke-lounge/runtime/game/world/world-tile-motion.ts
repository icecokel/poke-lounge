import { FIELD_MAP } from "./field-map";
import grassEffect from "../../../../../../public/assets/poke-lounge/world/original-rice/step.json";
import type { TileCoordinate } from "./tile-steps";
import type { WorldMapModel, WorldMapTile } from "./world-map-model";

export const WORLD_GRASS_TILES_ASSET = {
  key: "world-grass-tiles",
  path: FIELD_MAP.grassTilesUrl,
};

export const WORLD_GRASS_STEP_ASSET = {
  key: "world-grass-step",
  path: FIELD_MAP.grassStepUrl,
};

export function getWorldGrassSource(tile: WorldMapTile, coordinates: ReadonlySet<string>) {
  if (tile.gid !== 757 && tile.gid !== 758) return null;
  const { x, y } = tile;
  const mask =
    (coordinates.has(`${x},${y - 1}`) ? 1 : 0) |
    (coordinates.has(`${x + 1},${y}`) ? 2 : 0) |
    (coordinates.has(`${x},${y + 1}`) ? 4 : 0) |
    (coordinates.has(`${x - 1},${y}`) ? 8 : 0);
  const variant = (y % 4) * 4 + (x % 4);
  return { x: 1 + mask * 34, y: variant * 68 + (tile.gid === 757 ? 1 : 35) };
}

/** Keep the same foliage boundary for local, remote and following actors, including the top edge. */
export function getGrassStepClipPath(
  { x, y }: TileCoordinate,
  { tallGrassCoordinates: grass, tileWidth, tileHeight }: WorldMapModel,
  left: number,
  top: number,
): string {
  const inset = 2;
  const [width, height] = grassEffect.projectSize;
  const clipTop = grass.has(`${x},${y - 1}`)
    ? grassEffect.foregroundTop
    : Math.max(grassEffect.foregroundTop, y * tileHeight + inset - top);
  const clipLeft = grass.has(`${x - 1},${y}`) ? 0 : Math.max(0, x * tileWidth + inset - left);
  const clipRight = grass.has(`${x + 1},${y}`)
    ? 0
    : Math.max(0, left + width - (x + 1) * tileWidth + inset);
  const clipBottom = grass.has(`${x},${y + 1}`)
    ? 0
    : Math.max(0, top + height - (y + 1) * tileHeight + inset);
  return `inset(${clipTop}px ${clipRight}px ${clipBottom}px ${clipLeft}px)`;
}
