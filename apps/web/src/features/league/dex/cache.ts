import { getLeagueDex, type DexView } from "../api/dex";

// One account's dex for this page; cleared on login changes, captures, seen reports and saved evolutions.
let cached: DexView | null = null;
let inflight: Promise<DexView> | null = null;
let generation = 0;

export function peekLeagueDex(): DexView | null {
  return cached;
}

export function loadLeagueDex(): Promise<DexView> {
  if (cached) return Promise.resolve(cached);
  if (inflight) return inflight;
  const started = generation;
  const request = getLeagueDex().then(value => {
    if (started === generation) cached = value;
    return value;
  });
  inflight = request;
  const clear = () => {
    if (inflight === request) inflight = null;
  };
  request.then(clear, clear);
  return request;
}

/** The next open asks the server again. */
export function invalidateLeagueDex() {
  generation++;
  cached = null;
  inflight = null;
}

/** The server accepted a save with these species: ask again if one is not listed as caught. */
export function refreshLeagueDexCaught(speciesIds: readonly number[]) {
  const listed = cached?.entries;
  if (
    listed &&
    speciesIds.every(id =>
      listed.some(entry => entry.speciesId === id && entry.caughtAtMs !== null),
    )
  )
    return;
  invalidateLeagueDex();
}
