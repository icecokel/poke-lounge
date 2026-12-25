import { getBattlePokemonAssets } from "@/components/poke-lounge/runtime/game/battle/battle-pokemon-assets";
import { spriteSheetStyle } from "@/components/poke-lounge/ui/sprite-sheet-style";
import styles from "./dex.module.css";

export type DexRecord = { seenAtMs: number; caughtAtMs: number | null };

export const pad = (id: number) => String(id).padStart(3, "0");

export function DexSprite({
  speciesId,
  side = "front",
  className,
}: {
  speciesId: number;
  side?: "front" | "back";
  className?: string;
}) {
  const sprite = getBattlePokemonAssets(speciesId)[side];
  return (
    <span
      aria-hidden="true"
      className={`${styles.sprite} ${className ?? ""}`}
      style={spriteSheetStyle(sprite)}
    />
  );
}
