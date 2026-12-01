import type { StaticImageData } from "next/image";

import leagueBadgeEn from "./media/league/badge-en.webp";
import leagueBadgeJa from "./media/league/badge-ja.webp";
import leagueBattleEn from "./media/league/battle-en.webp";
import leagueBattleJa from "./media/league/battle-ja.webp";
import leagueEntryEn from "./media/league/entry-en.webp";
import leagueEntryJa from "./media/league/entry-ja.webp";
import leagueMatchScoreEn from "./media/league/match-score-en.webp";
import leagueMatchScoreJa from "./media/league/match-score-ja.webp";
import leagueRankingEn from "./media/league/ranking-en.webp";
import leagueRankingJa from "./media/league/ranking-ja.webp";
import leagueReceptionEn from "./media/league/reception-en.webp";
import leagueReceptionJa from "./media/league/reception-ja.webp";
import leagueStarterEn from "./media/league/starter-en.webp";
import leagueStarterJa from "./media/league/starter-ja.webp";
import multiplayerBattleEn from "./media/multiplayer/battle-en.webp";
import multiplayerBattleJa from "./media/multiplayer/battle-ja.webp";
import multiplayerFieldShared from "./media/multiplayer/field-shared.webp";
import multiplayerLobbyEn from "./media/multiplayer/lobby-en.webp";
import multiplayerLobbyJa from "./media/multiplayer/lobby-ja.webp";
import multiplayerMobileEn from "./media/multiplayer/mobile-en.webp";
import multiplayerMobileJa from "./media/multiplayer/mobile-ja.webp";
import multiplayerResultsEn from "./media/multiplayer/results-en.webp";
import multiplayerResultsJa from "./media/multiplayer/results-ja.webp";
import multiplayerStarterEn from "./media/multiplayer/starter-en.webp";
import multiplayerStarterJa from "./media/multiplayer/starter-ja.webp";
import multiplayerTournamentEn from "./media/multiplayer/tournament-en.webp";
import multiplayerTournamentJa from "./media/multiplayer/tournament-ja.webp";
import multiplayerWildEn from "./media/multiplayer/wild-en.webp";
import multiplayerWildJa from "./media/multiplayer/wild-ja.webp";

type GuideMode = "league" | "multiplayer";
type GuideCapture = { "en-US": StaticImageData; "ja-JP": StaticImageData };
const localizedCaptures: Partial<Record<`${GuideMode}/${string}`, GuideCapture>> = {
  "league/badge": { "en-US": leagueBadgeEn, "ja-JP": leagueBadgeJa },
  "league/battle": { "en-US": leagueBattleEn, "ja-JP": leagueBattleJa },
  "league/entry": { "en-US": leagueEntryEn, "ja-JP": leagueEntryJa },
  "league/match-score": { "en-US": leagueMatchScoreEn, "ja-JP": leagueMatchScoreJa },
  "league/ranking": { "en-US": leagueRankingEn, "ja-JP": leagueRankingJa },
  "league/reception": { "en-US": leagueReceptionEn, "ja-JP": leagueReceptionJa },
  "league/starter": { "en-US": leagueStarterEn, "ja-JP": leagueStarterJa },
  "multiplayer/battle": { "en-US": multiplayerBattleEn, "ja-JP": multiplayerBattleJa },
  "multiplayer/field": { "en-US": multiplayerFieldShared, "ja-JP": multiplayerFieldShared },
  "multiplayer/lobby": { "en-US": multiplayerLobbyEn, "ja-JP": multiplayerLobbyJa },
  "multiplayer/mobile": { "en-US": multiplayerMobileEn, "ja-JP": multiplayerMobileJa },
  "multiplayer/results": { "en-US": multiplayerResultsEn, "ja-JP": multiplayerResultsJa },
  "multiplayer/starter": { "en-US": multiplayerStarterEn, "ja-JP": multiplayerStarterJa },
  "multiplayer/tournament": { "en-US": multiplayerTournamentEn, "ja-JP": multiplayerTournamentJa },
  "multiplayer/wild": { "en-US": multiplayerWildEn, "ja-JP": multiplayerWildJa },
};

export function guideCapture(mode: GuideMode, name: string, locale: string) {
  if (locale !== "en-US" && locale !== "ja-JP") return undefined;
  return localizedCaptures[`${mode}/${name}`]?.[locale];
}
