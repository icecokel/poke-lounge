import type { BattleUiStore } from "@/components/poke-lounge/runtime/game/battle/battle-ui-store";
import type { GameStateStore } from "@/features/poke-lounge/contracts/game-state";
import { LeagueApiError } from "../api/core";
import { DEX_SEEN_BATCH, isDexSpeciesId, reportLeagueDexSeen } from "../api/dex";
import { invalidateLeagueDex, peekLeagueDex } from "./cache";

// Wild encounters never reach the server, so the field reports what the trainer met. Saves and
// mints share the league's per-user request budget: reports go out in batches, at most every 15 s.
const STORAGE_KEY = "poke-lounge-league:v1:dex-seen";
const MIN_INTERVAL_MS = 15_000;
const MAX_BACKOFF_MS = 5 * 60_000;

interface QueuedSeen {
  speciesId: number;
  atMs: number;
}
interface StoredSeen {
  runId: string;
  queue: QueuedSeen[];
  sent: number[];
}

/**
 * Battle sprites are frames of per-range sheets keyed `battle-pokemon-<side>-<start>-<end>`,
 * one frame per species from <start>; this inverts `getBattlePokemonAssets`.
 */
export function speciesFromBattleSprite(sprite: { assetKey: string; frame: number } | undefined) {
  const match = sprite && /^battle-pokemon-(?:front|back)-(\d+)-(\d+)$/.exec(sprite.assetKey);
  if (!match || !Number.isInteger(sprite.frame) || sprite.frame < 0) return null;
  const start = Number(match[1]);
  const id = start + sprite.frame;
  return id <= Number(match[2]) && isDexSpeciesId(id) ? id : null;
}

function readStored(runId: string): StoredSeen {
  try {
    const value: unknown = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? "null");
    if (
      value &&
      typeof value === "object" &&
      (value as StoredSeen).runId === runId &&
      Array.isArray((value as StoredSeen).queue) &&
      Array.isArray((value as StoredSeen).sent)
    ) {
      const stored = value as StoredSeen;
      return {
        runId,
        queue: stored.queue.filter(
          item => item && isDexSpeciesId(item.speciesId) && typeof item.atMs === "number",
        ),
        sent: stored.sent.filter(isDexSpeciesId),
      };
    }
  } catch {
    // Blocked or corrupt storage: start over in memory.
  }
  return { runId, queue: [], sent: [] };
}

let active: { pending(): QueuedSeen[]; flush(): void } | null = null;

/** Species met in this tab that the server has not confirmed yet. */
export function pendingLeagueDexSeen(): readonly QueuedSeen[] {
  return active?.pending() ?? [];
}
/** Sends what is queued now if the 15 s budget allows (opening the dex). */
export function flushLeagueDexSeen() {
  active?.flush();
}

export function startLeagueSeenReporter({
  runId,
  battle,
  store,
}: {
  runId: string;
  battle: BattleUiStore;
  store: GameStateStore;
}) {
  const state = readStored(runId);
  const known = new Set<number>(state.sent);
  let stopped = false;
  let busy = false;
  let lastAttemptAt = 0;
  let backoffMs = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastOpponent: string | null = null;

  function persist() {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // The in-memory queue still reports while this tab stays open.
    }
  }
  function alreadyKnown(speciesId: number) {
    if (known.has(speciesId)) return true;
    if (peekLeagueDex()?.entries.some(entry => entry.speciesId === speciesId)) return true;
    const player = store.getCurrentLocalPlayer();
    return (
      player.party.some(slot => slot.pokemon?.speciesId === speciesId) ||
      player.pokemonBox.some(pokemon => pokemon.speciesId === speciesId)
    );
  }
  function enqueue(speciesId: number) {
    if (alreadyKnown(speciesId) || state.queue.some(item => item.speciesId === speciesId)) return;
    state.queue.push({ speciesId, atMs: Date.now() });
    persist();
  }
  function schedule(delayMs: number) {
    if (stopped || timer || !state.queue.length) return;
    timer = setTimeout(
      () => {
        timer = undefined;
        flush();
      },
      Math.max(0, delayMs),
    );
  }
  function flush(keepalive = false) {
    if (stopped || busy || !state.queue.length) return;
    // A battle's opponents are reported together once it ends.
    if (!keepalive && battle.getSnapshot().presentation) return;
    const wait = Math.max(MIN_INTERVAL_MS, backoffMs) - (Date.now() - lastAttemptAt);
    if (wait > 0) {
      schedule(wait);
      return;
    }
    // Species the server listed since they were queued need no report.
    const before = state.queue.length;
    state.queue = state.queue.filter(item => !alreadyKnown(item.speciesId));
    if (state.queue.length !== before) persist();
    const batch = state.queue.slice(0, DEX_SEEN_BATCH).map(item => item.speciesId);
    if (!batch.length) return;
    busy = true;
    lastAttemptAt = Date.now();
    reportLeagueDexSeen(runId, batch, { keepalive })
      .then(
        () => {
          backoffMs = 0;
          for (const speciesId of batch) known.add(speciesId);
          state.sent = [...known];
          state.queue = state.queue.filter(item => !batch.includes(item.speciesId));
          persist();
          invalidateLeagueDex();
        },
        (error: unknown) => {
          if (
            error instanceof LeagueApiError &&
            error.status >= 400 &&
            error.status < 500 &&
            error.status !== 429 &&
            error.status !== 404 &&
            error.status !== 401
          ) {
            // The server refused these ids outright; retrying them would only spend the budget.
            state.queue = state.queue.filter(item => !batch.includes(item.speciesId));
            persist();
            return;
          }
          const retryAfter = error instanceof LeagueApiError ? (error.retryAfterMs ?? 0) : 0;
          backoffMs = Math.min(
            MAX_BACKOFF_MS,
            Math.max(retryAfter, backoffMs ? backoffMs * 2 : 30_000),
          );
        },
      )
      .finally(() => {
        busy = false;
        schedule(Math.max(MIN_INTERVAL_MS, backoffMs) - (Date.now() - lastAttemptAt));
      });
  }

  function observe() {
    const presentation = battle.getSnapshot().presentation;
    if (!presentation) {
      if (lastOpponent !== null) {
        lastOpponent = null;
        flush();
      }
      return;
    }
    if (presentation.battleKind !== "wild" && presentation.battleKind !== "trainer") return;
    // The species is read when an opponent is sent out, not on later sprite changes
    // (Transform copies the trainer's own Pokémon).
    const opponent = `${presentation.battleKind}:${presentation.opponent.name}`;
    if (opponent === lastOpponent) return;
    lastOpponent = opponent;
    const speciesId = speciesFromBattleSprite(presentation.opponent.sprite?.sprite);
    if (speciesId !== null) enqueue(speciesId);
  }
  const onHidden = () => {
    if (document.visibilityState === "hidden") flush(true);
  };
  const onPageHide = () => flush(true);
  const onOnline = () => {
    backoffMs = 0;
    flush();
  };
  const unsubscribe = battle.subscribe(observe);
  document.addEventListener("visibilitychange", onHidden);
  window.addEventListener("pagehide", onPageHide);
  window.addEventListener("online", onOnline);
  const handle = {
    pending: () => state.queue.slice(),
    flush: () => flush(),
  };
  active = handle;
  observe();
  // A queue left by an earlier visit in this tab goes out once the budget allows.
  schedule(MIN_INTERVAL_MS);
  return () => {
    // Leaving the field sends what is left, if the budget allows; the rest waits in this tab.
    flush(true);
    stopped = true;
    if (timer) clearTimeout(timer);
    unsubscribe();
    document.removeEventListener("visibilitychange", onHidden);
    window.removeEventListener("pagehide", onPageHide);
    window.removeEventListener("online", onOnline);
    if (active === handle) active = null;
  };
}
