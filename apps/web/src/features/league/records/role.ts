import type { LeagueLocale } from "../contract";
import { leagueText } from "../shell/copy";

/** Role and party source as separate words, for cards that show them as two tags. */
export function leagueRoleParts(
  position: number,
  kind: "npc" | "player",
  locale: LeagueLocale,
): { role: string; party: string } {
  const role =
    position === 1
      ? leagueText(locale, "챔피언", "Champion", "チャンピオン")
      : leagueText(locale, "사천왕", "Elite Four", "四天王");
  const party =
    kind === "npc" ? "NPC" : leagueText(locale, "등록 파티", "Registered party", "登録パーティ");
  return { role, party };
}

export function leagueRoleLabel(
  position: number,
  kind: "npc" | "player",
  locale: LeagueLocale,
): string {
  const { role, party } = leagueRoleParts(position, kind, locale);
  return `${role} · ${party}`;
}
