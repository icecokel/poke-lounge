import { cn } from "@/lib/utils";
import type { PokeLoungeLocale } from "../../../poke-lounge-copy";

const TYPE_COLORS: Record<number, string> = {
  0: "bg-[#dedfd2]",
  1: "bg-[#e5b3a4]",
  2: "bg-[#cfd8f0]",
  3: "bg-[#dcbfe0]",
  4: "bg-[#e6d3a3]",
  5: "bg-[#d5c9a0]",
  6: "bg-[#d3dc9c]",
  7: "bg-[#c9bddd]",
  8: "bg-[#cfd6dc]",
  10: "bg-[#f2b582]",
  11: "bg-[#b6d8e6]",
  12: "bg-[#c4dbab]",
  13: "bg-[#f3df86]",
  14: "bg-[#f3bccb]",
  15: "bg-[#c5e8e6]",
  16: "bg-[#bfc0ee]",
  17: "bg-[#4b4550] text-white",
};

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
        "shrink-0 rounded py-0.5 text-center !text-xs leading-tight font-bold !whitespace-nowrap text-[#26342c]",
        locale === "ko-KR" ? "w-[2.25rem]" : "w-[3.25rem]",
        TYPE_COLORS[typeId ?? 0],
      )}
      aria-hidden={hidden || undefined}
      data-poke-lounge-move-type
    >
      {type}
    </span>
  );
}
