import type { PokeLoungeRuntimeAssets } from "../assets/poke-lounge-runtime-assets";
import { FIELD_MAP } from "./field-map";
import type { WorldPlayerAtlasFrame } from "./world-map-model";

export const WORLD_CHRISTMAS_CANOPY_KEY = "world-christmas-tree-canopy";

function readPixels(image: HTMLImageElement | undefined) {
  if (!image) return null;
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

// Keep depth stable across animation frames while the player crosses the crown's lower edge.
export function isInFrontOfTree(position: { x: number; y: number }) {
  const tree = FIELD_MAP.christmasTree;
  if (!tree) return false;
  const { width, height } = FIELD_MAP.player.displaySize;
  return (
    position.y + height / 2 > tree.rootY &&
    position.y - height / 2 < tree.y + tree.height &&
    position.x + width / 2 > tree.x &&
    position.x - width / 2 < tree.x + tree.width
  );
}

export function createCanopyOverlapCheck(assets: PokeLoungeRuntimeAssets) {
  const canopy = readPixels(assets.images.get(WORLD_CHRISTMAS_CANOPY_KEY));
  const player = readPixels(assets.playerAtlas.image);
  const tree = FIELD_MAP.christmasTree;
  const { width, height } = FIELD_MAP.player.displaySize;

  return (position: { x: number; y: number }, frame: WorldPlayerAtlasFrame) => {
    if (!canopy || !player || !tree) return false;
    // Intersect in native canopy pixels. Transparent areas in either sprite never trigger a fade.
    const left = position.x - width / 2 - tree.x;
    const top = position.y - height / 2 - tree.y;
    const xMin = Math.max(0, Math.ceil(left - 0.5));
    const xMax = Math.min(canopy.width, Math.ceil(left + width - 0.5));
    const yMin = Math.max(0, Math.ceil(top - 0.5));
    const yMax = Math.min(canopy.height, Math.ceil(top + height - 0.5));
    if (xMin >= xMax || yMin >= yMax) return false;

    for (let y = yMin; y < yMax; y += 1) {
      const spriteY = frame.y + Math.floor(((y + 0.5 - top) * frame.height) / height);
      for (let x = xMin; x < xMax; x += 1) {
        if (!canopy.data[(y * canopy.width + x) * 4 + 3]) continue;
        const spriteX = frame.x + Math.floor(((x + 0.5 - left) * frame.width) / width);
        if (player.data[(spriteY * player.width + spriteX) * 4 + 3]) return true;
      }
    }
    return false;
  };
}
