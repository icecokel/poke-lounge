import { GEN4_STATUS_TURNS_MAX } from "@poke-lounge/battle/competitive-contract";
import { GEN4_STATUSES, type Gen4Status } from "@poke-lounge/battle/gen4/types";
import { LEAGUE_MAX_INPUTS_PER_MATCH } from "@poke-lounge/battle/league/contract";
import { getPokemonIdentityKey } from "@/features/poke-lounge/domain/player/player-helpers";
import { isRecord } from "@/lib/is-record";
import { LeagueApiError } from "../api/core";
import type { BadgeSubmission } from "../api/growth";
import {
  LEAGUE_UUID,
  leagueStorages,
  MAX_APPLIED_BADGE_BATTLES,
  type LeagueSaveEnvelope,
} from "./league-save";

/**
 * What one Pokémon takes from the battle. Stored as numbers, so a newer engine can apply it.
 * Lost battles kept by an earlier version hold no experience for a party that fainted; they
 * still heal the party, which is all that version did.
 */
export interface BadgeResultMember {
  slotIndex: number;
  monId: string;
  gainedExperience: number;
  currentHp: number;
  status: Gen4Status;
  statusTurns?: number;
  moves: Array<{ moveId: number; pp: number }>;
}
/**
 * A finished gym battle, kept until its growth is part of the save on the server. Earlier builds
 * also stored and required the last active slot: it is ignored here, and such a build skips a
 * result without it but leaves it stored, so this version still applies it.
 */
export interface BadgeResult {
  version: 1;
  userId: string;
  runId: string;
  battleId: string;
  finishedAtMs: number;
  submission: BadgeSubmission;
  /** The field party when the battle ended; see `fieldPartyState`. */
  fieldParty: string;
  members: BadgeResultMember[];
}

const PREFIX = "poke-lounge-league:v1:badge-result:";
const HASH = /^[0-9a-f]{16}$/;
const storageKey = (result: Pick<BadgeResult, "runId" | "battleId">) =>
  `${PREFIX}${result.runId}:${result.battleId}`;
const isCount = (value: unknown, max = Number.MAX_SAFE_INTEGER): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= max;
const isUuid = (value: unknown): value is string =>
  typeof value === "string" && LEAGUE_UUID.test(value);

/** Differs once the party has been healed, trained or rearranged after the battle. */
export function fieldPartyState(save: LeagueSaveEnvelope): string {
  const player = save.game.playersById[save.game.currentPlayerId];
  return JSON.stringify(
    player?.party.map(({ slotIndex, pokemon }) =>
      pokemon
        ? [
            slotIndex,
            save.league.monIds[getPokemonIdentityKey(pokemon) ?? ""] ?? null,
            pokemon.experience ?? 0,
            pokemon.currentHp ?? null,
            pokemon.status ?? "normal",
            pokemon.statusTurns ?? 0,
            pokemon.moves?.map(move => [move.id, move.pp]) ?? [],
          ]
        : null,
    ) ?? null,
  );
}

function isSubmission(value: unknown): value is BadgeSubmission {
  if (!isRecord(value) || !isRecord(value.client) || !Array.isArray(value.inputs)) return false;
  const { client } = value;
  return (
    value.contractVersion === 1 &&
    typeof value.engineVersion === "string" &&
    value.engineVersion.length > 0 &&
    isCount(value.leadSlot, 5) &&
    typeof value.startHash === "string" &&
    HASH.test(value.startHash) &&
    value.inputs.length <= LEAGUE_MAX_INPUTS_PER_MATCH &&
    value.inputs.every(
      input =>
        Array.isArray(input) &&
        input.length === 2 &&
        (input[0] === "m" || input[0] === "s") &&
        isCount(input[1]),
    ) &&
    (client.winner === null || client.winner === 0 || client.winner === 1) &&
    isCount(client.turns) &&
    typeof client.endHash === "string" &&
    HASH.test(client.endHash)
  );
}
/**
 * Rejects a damaged entry; the save lies in the same storage. Applying a member caps the rest: HP
 * and PP at the Pokémon's own maximum, experience at level 100, and only moves it already knows.
 */
function isMember(value: unknown): value is BadgeResultMember {
  return (
    isRecord(value) &&
    isCount(value.slotIndex, 5) &&
    isUuid(value.monId) &&
    isCount(value.gainedExperience) &&
    isCount(value.currentHp) &&
    GEN4_STATUSES.includes(value.status as Gen4Status) &&
    (value.statusTurns === undefined || isCount(value.statusTurns, GEN4_STATUS_TURNS_MAX)) &&
    Array.isArray(value.moves) &&
    value.moves.length <= 4 &&
    value.moves.every(move => isRecord(move) && isCount(move.moveId) && isCount(move.pp))
  );
}
function parseBadgeResult(json: string | null): BadgeResult | null {
  let value: unknown;
  try {
    value = JSON.parse(json ?? "null");
  } catch {
    return null;
  }
  return isRecord(value) &&
    value.version === 1 &&
    typeof value.userId === "string" &&
    isUuid(value.runId) &&
    isUuid(value.battleId) &&
    Number.isFinite(value.finishedAtMs) &&
    isSubmission(value.submission) &&
    typeof value.fieldParty === "string" &&
    Array.isArray(value.members) &&
    value.members.length <= 6 &&
    value.members.every(isMember)
    ? (value as unknown as BadgeResult)
    : null;
}

/**
 * Falls back to this tab's storage as the save itself does. False when the browser refuses both or
 * the next visit could not read the result back: it then lives only on the open screen.
 */
export function keepBadgeResult(result: BadgeResult): boolean {
  const json = JSON.stringify(result);
  if (!parseBadgeResult(json)) return false;
  return leagueStorages().some(storage => {
    try {
      storage.setItem(storageKey(result), json);
      return true;
    } catch {
      return false;
    }
  });
}
export function forgetBadgeResult(result: Pick<BadgeResult, "runId" | "battleId">): void {
  for (const storage of leagueStorages()) {
    try {
      storage.removeItem(storageKey(result));
    } catch {
      /* Submitting it again returns the same result, and the save knows an applied battle. */
    }
  }
}
function storedBadgeResults(): BadgeResult[] {
  return leagueStorages().flatMap(storage => {
    try {
      return Object.keys(storage).flatMap(key => {
        if (!key.startsWith(PREFIX)) return [];
        const result = parseBadgeResult(storage.getItem(key));
        return result && storageKey(result) === key ? [result] : [];
      });
    } catch {
      return [];
    }
  });
}
export function isBadgeResultApplied(save: LeagueSaveEnvelope, battleId: string): boolean {
  const { appliedBadgeBattleIds, appliedBadgeLossIds } = save.league;
  return Boolean(
    appliedBadgeBattleIds?.includes(battleId) || appliedBadgeLossIds?.includes(battleId),
  );
}
/** Changes the given copy of the save, which must also hold the growth when it is written. */
export function markBadgeResultApplied(
  save: LeagueSaveEnvelope,
  { runId, battleId }: Pick<BadgeResult, "runId" | "battleId">,
  won: boolean,
): void {
  const { league } = save;
  if (won) {
    // The server lets a run win each of its eight badges once, so this list needs no limit.
    league.appliedBadgeBattleIds = [...(league.appliedBadgeBattleIds ?? []), battleId];
    return;
  }
  const losses = [...(league.appliedBadgeLossIds ?? []), battleId];
  league.appliedBadgeLossIds = losses.slice(-MAX_APPLIED_BADGE_BATTLES);
  // Without its ID a kept result would count as new. Its growth does not depend on this write: it
  // went into the save with its own commit, 64 losses ago.
  for (const dropped of losses.slice(0, -MAX_APPLIED_BADGE_BATTLES))
    forgetBadgeResult({ runId, battleId: dropped });
}
const ownsResult = (save: LeagueSaveEnvelope, result: BadgeResult) =>
  result.userId === save.userId && result.runId === save.runId;

/** Finished battles of this account and run whose growth this save does not contain, oldest first. */
export function pendingBadgeResults(save: LeagueSaveEnvelope): BadgeResult[] {
  return storedBadgeResults()
    .filter(result => ownsResult(save, result) && !isBadgeResultApplied(save, result.battleId))
    .sort((a, b) => a.finishedAtMs - b.finishedAtMs);
}
/**
 * Drops results of this account that are no longer needed: another run's, and those whose growth
 * the server save holds. Until the upload, choosing the server save in a conflict must still be
 * able to apply them. Another account's results stay for its next login.
 */
export function cleanBadgeResults(save: LeagueSaveEnvelope): void {
  for (const result of storedBadgeResults()) {
    if (result.userId !== save.userId) continue;
    if (!ownsResult(save, result) || (!save.dirty && isBadgeResultApplied(save, result.battleId)))
      forgetBadgeResult(result);
  }
}

const REFUSED_CODES: ReadonlySet<string> = new Set([
  "LEAGUE_BADGE_BATTLE_CLOSED",
  "LEAGUE_ENGINE_RETIRED",
  "LEAGUE_ENGINE_VERSION_MISMATCH",
  "LEAGUE_INPUT_REJECTED",
  // Only for other inputs than the judged ones: the same inputs get the stored result back.
  "LEAGUE_MATCH_ALREADY_JUDGED",
  "LEAGUE_RUN_NOT_ACTIVE",
  "LEAGUE_STATE_MISMATCH",
]);
/** The server will never accept this result, so submitting it again is pointless. */
export function isBadgeResultRefused(error: unknown): error is LeagueApiError {
  return error instanceof LeagueApiError && REFUSED_CODES.has(error.code);
}
/**
 * Waiting may not help here (e.g. the judge fails on this very battle), and a kept result holds back
 * the next gym battle, so the player may give it up. Signing in or waiting solves the other errors.
 * A lost connection is a retryable LeagueApiError too; anything else failed on this page itself.
 */
export function canDiscardBadgeResult(error: unknown, resubmits: number): boolean {
  if (!(error instanceof LeagueApiError)) return true;
  // The judge also answers this when this very battle times out or crashes it.
  if (error.code === "LEAGUE_JUDGE_UNAVAILABLE" && resubmits >= 2) return true;
  return !(error.retryable || error.status === 401 || error.status === 429);
}
