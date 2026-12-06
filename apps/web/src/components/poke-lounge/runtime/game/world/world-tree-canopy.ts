import { FIELD_MAP } from "./field-map";
import type { WorldCanopyModel, WorldPlayerAtlasFrame } from "./world-map-model";

/** How see-through a tree's crown becomes while the local trainer stands behind it. */
export const CANOPY_FADED_OPACITY = 0.45;

export function readImagePixels(image: HTMLImageElement | undefined | null) {
  if (!image) return null;
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

export function loadCanopyPixels(url: string): Promise<ImageData | null> {
  const image = new Image();
  image.src = url;
  return image.decode().then(
    () => readImagePixels(image),
    () => null,
  );
}

// Keep depth stable across animation frames while the player crosses the crown's lower edge.
export function isInFrontOfCanopy(position: { x: number; y: number }, tree: WorldCanopyModel) {
  const { width, height } = FIELD_MAP.player.displaySize;
  return (
    position.y + height / 2 > tree.rootY &&
    position.y - height / 2 < tree.y + tree.height &&
    position.x + width / 2 > tree.x &&
    position.x - width / 2 < tree.x + tree.width
  );
}

/** True when an opaque pixel of the trainer sprite lies under an opaque pixel of the crown. */
export function overlapsCanopy(
  tree: WorldCanopyModel,
  canopy: ImageData | null,
  player: ImageData | null,
  position: { x: number; y: number },
  frame: WorldPlayerAtlasFrame,
) {
  if (!canopy || !player) return false;
  const { width, height } = FIELD_MAP.player.displaySize;
  // Work in native crown pixels; the crown may be drawn at a different size than its image.
  const scaleX = canopy.width / tree.width;
  const scaleY = canopy.height / tree.height;
  const left = (position.x - width / 2 - tree.x) * scaleX;
  const top = (position.y - height / 2 - tree.y) * scaleY;
  const xMin = Math.max(0, Math.ceil(left - 0.5));
  const xMax = Math.min(canopy.width, Math.ceil(left + width * scaleX - 0.5));
  const yMin = Math.max(0, Math.ceil(top - 0.5));
  const yMax = Math.min(canopy.height, Math.ceil(top + height * scaleY - 0.5));
  if (xMin >= xMax || yMin >= yMax) return false;

  for (let y = yMin; y < yMax; y += 1) {
    const spriteY = frame.y + Math.floor(((y + 0.5 - top) * frame.height) / (height * scaleY));
    for (let x = xMin; x < xMax; x += 1) {
      if (!canopy.data[(y * canopy.width + x) * 4 + 3]) continue;
      const spriteX = frame.x + Math.floor(((x + 0.5 - left) * frame.width) / (width * scaleX));
      if (player.data[(spriteY * player.width + spriteX) * 4 + 3]) return true;
    }
  }
  return false;
}
