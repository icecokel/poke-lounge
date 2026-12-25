import type { CSSProperties } from "react";
import type { BattleSpriteRef } from "../runtime/game/battle/battle-types";

/** Shows one frame of a sprite sheet as the background of a box of any size. */
export function spriteSheetStyle(sprite: BattleSpriteRef): CSSProperties {
  const columns = sprite.columns ?? 16;
  const rows = sprite.rows ?? 16;
  return {
    backgroundImage: `url(${sprite.path})`,
    backgroundSize: `${columns * 100}% ${rows * 100}%`,
    backgroundPosition: `${columns <= 1 ? 0 : ((sprite.frame % columns) / (columns - 1)) * 100}% ${rows <= 1 ? 0 : (Math.floor(sprite.frame / columns) / (rows - 1)) * 100}%`,
  };
}
