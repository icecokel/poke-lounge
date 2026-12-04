import { cn } from "@/lib/utils";
import type { PokeLoungeLocale } from "../../../poke-lounge-copy";

/** Every colour is dark enough to carry white text. */
const TYPE_COLORS: Record<number, string> = {
  0: "#6b6480",
  1: "#a83a2a",
  2: "#5568ac",
  3: "#7d2fa8",
  4: "#8a6424",
  5: "#75642c",
  6: "#5f7314",
  7: "#5b4a8c",
  8: "#566878",
  10: "#bd4712",
  11: "#2368b8",
  12: "#2f7d24",
  13: "#8a6600",
  14: "#c02d70",
  15: "#1f7588",
  16: "#4a3fc0",
  17: "#4b4550",
};

export function getMoveTypeColor(typeId?: number): string {
  return TYPE_COLORS[typeId ?? 0] ?? TYPE_COLORS[0];
}

/** One width for every type name, so the move names beside the labels line up. */
export function MoveTypeLabel({
  type,
  typeId,
  locale,
  hidden = false,
}: {
  type?: string | null;
  typeId?: number;
  locale: PokeLoungeLocale;
  hidden?: boolean;
}) {
  return (
    <span
      className={cn(
        "shrink-0 rounded py-0.5 text-center !text-xs leading-tight font-bold !whitespace-nowrap text-white",
        locale === "ko-KR" ? "w-[2.25rem]" : "w-[3.25rem]",
      )}
      style={{ backgroundColor: getMoveTypeColor(typeId) }}
      aria-hidden={hidden || undefined}
      data-poke-lounge-move-type
    >
      {type}
    </span>
  );
}
