import { LeagueApiError, leagueRequest } from "./core";

/** Species the server has recorded for this account; unseen species are not listed. */
export interface DexEntry {
  speciesId: number;
  seenAtMs: number;
  caughtAtMs: number | null;
}
export interface DexView {
  total: number;
  seen: number;
  caught: number;
  entries: DexEntry[];
}

export const DEX_TOTAL = 493;
/** Most species one seen report may carry. */
export const DEX_SEEN_BATCH = 20;

export function isDexSpeciesId(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= DEX_TOTAL;
}

function corrupt() {
  return new LeagueApiError(500, "LEAGUE_CORRUPT", undefined, false);
}

export async function getLeagueDex(signal?: AbortSignal): Promise<DexView> {
  const value = await leagueRequest<DexView>("/dex", { signal });
  if (!value || typeof value !== "object" || !Array.isArray(value.entries)) throw corrupt();
  const entries = value.entries.filter(
    entry =>
      entry &&
      isDexSpeciesId(entry.speciesId) &&
      typeof entry.seenAtMs === "number" &&
      (entry.caughtAtMs === null || typeof entry.caughtAtMs === "number"),
  );
  if (entries.length !== value.entries.length) throw corrupt();
  entries.sort((a, b) => a.speciesId - b.speciesId);
  return {
    total: DEX_TOTAL,
    seen: entries.length,
    caught: entries.filter(entry => entry.caughtAtMs !== null).length,
    entries,
  };
}

export const reportLeagueDexSeen = (
  runId: string,
  speciesIds: number[],
  options?: { keepalive?: boolean },
) =>
  leagueRequest<{ recorded: number }>("/dex/seen", {
    method: "POST",
    body: { runId, speciesIds },
    keepalive: options?.keepalive,
  });
