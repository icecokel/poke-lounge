import type { PokemonGender } from "@poke-lounge/battle/adventure/battle/pokemon-gender";
import type {
  LeagueBattleParty,
  LeagueInput,
  LeagueMatchMeasure,
  LeagueMintedMon,
  LeaguePartyClaim,
  LeagueSeed,
} from "@poke-lounge/battle/league/contract";
import type { LeagueGrowthView, RunView } from "../contract";
import type { LeagueSaveEnvelope } from "../growth/league-save";
import { encodeLeagueSave, decodeLeagueSave } from "../growth/save-codec";
import { leagueRequest } from "./core";
import type { LeagueTutorLesson, LeagueTutorStatus } from "./tutor";
export interface GrowthStart {
  run: RunView;
  starter: LeagueMintedMon;
  growth: LeagueGrowthView;
}
export interface GrowthSave {
  run: RunView;
  growth: LeagueGrowthView;
  starter: LeagueMintedMon;
  tutorLessons?: LeagueTutorLesson[];
  tutor?: LeagueTutorStatus;
  save: { rev: number; savedAtMs: number; data: LeagueSaveEnvelope } | null;
}
export interface BadgeBattleView {
  battleId: string;
  badgeIndex: number;
  npc: { npcKey: string; displayName: string; party: LeagueBattleParty };
  challengerParty: LeagueBattleParty;
  carryHash: string;
  seed: LeagueSeed;
  engineVersion: string;
  rulesVersion: number;
}
export interface BadgeSubmission {
  contractVersion: 1;
  engineVersion: string;
  leadSlot: number;
  startHash: string;
  inputs: LeagueInput[];
  client: { winner: 0 | 1 | null; turns: number; endHash: string };
}
export const startLeagueGrowth = (starterSpeciesId: number, requestKey: string) =>
  leagueRequest<GrowthStart>("/runs", { method: "POST", body: { starterSpeciesId, requestKey } });
export async function loadLeagueSave(runId: string): Promise<GrowthSave> {
  const result = await leagueRequest<GrowthSave>(`/runs/${runId}/save`);
  if (result.save) result.save.data = await decodeLeagueSave(result.save.data);
  return result;
}
export type LeagueSaveTrigger =
  "checkpoint" | "hidden" | "pagehide" | "freeze" | "unmount" | "retry" | "resolve";

export const uploadLeagueSave = async (
  data: LeagueSaveEnvelope,
  options: {
    trigger: LeagueSaveTrigger;
    keepalive: boolean;
    dirtyAgeMs: number;
    signal?: AbortSignal;
  },
) => {
  const { trigger, keepalive, dirtyAgeMs, signal } = options;
  const baseRev = data.serverRev;
  const encoded = await encodeLeagueSave(data, baseRev, keepalive);
  const headers = new Headers({
    "x-league-save-trigger": trigger,
    "x-league-save-dirty-age-ms": String(dirtyAgeMs),
  });
  if (keepalive) headers.set("x-league-save-keepalive", "1");
  // The server stores compressed saves without decoding them.
  if (encoded !== data) {
    headers.set("x-league-save-client-rev", String(data.rev));
    headers.set("x-league-save-client-saved-at", String(data.savedAtMs));
    if (data.writerId) headers.set("x-league-save-writer", data.writerId.slice(0, 8));
  }
  return leagueRequest<{ rev: number; savedAtMs: number }>(`/runs/${data.runId}/save`, {
    method: "PUT",
    body: { baseRev, data: encoded },
    headers,
    keepalive,
    signal,
  });
};
export const mintLeagueCapture = (
  runId: string,
  speciesId: number,
  level: number,
  gender: PokemonGender | undefined,
  requestKey: string,
  signal?: AbortSignal,
) =>
  leagueRequest<LeagueMintedMon>(`/runs/${runId}/mints`, {
    method: "POST",
    body: { speciesId, level, gender, requestKey },
    signal,
  });
export const startLeagueBadge = (runId: string, party: LeaguePartyClaim, requestKey: string) =>
  leagueRequest<BadgeBattleView>(`/runs/${runId}/badge-battles`, {
    method: "POST",
    body: { party, requestKey },
  });
export const submitLeagueBadge = (battleId: string, body: BadgeSubmission) =>
  leagueRequest<{ status: "won" | "lost" | "draw"; measure: LeagueMatchMeasure; run: RunView }>(
    `/badge-battles/${battleId}/result`,
    { method: "POST", body },
  );
