import type { LeagueLocale } from "../contract";

export function formatLeagueScore(score: number, locale: LeagueLocale, fractionDigits = 0): string {
  return score.toLocaleString(locale, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}
