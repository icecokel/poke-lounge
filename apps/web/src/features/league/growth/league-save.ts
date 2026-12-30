import type {
  GameStateStorage,
  LocalPlayersSaveState,
  PlayerPokemon,
} from "@/features/poke-lounge/contracts/game-state";
import { sanitizeLocalPlayersSaveState } from "@/components/poke-lounge/runtime/game/state/poke-lounge-save-snapshot";
import type { PokemonGender } from "@poke-lounge/battle/adventure/battle/pokemon-gender";
import { normalizeGen4Traits } from "@poke-lounge/battle/gen4/traits";
import { GEN4_STATUSES } from "@poke-lounge/battle/gen4/types";
import { isRecord } from "@/lib/is-record";
import { getPokemonIdentityKey } from "@/features/poke-lounge/domain/player/player-helpers";
import type { LeagueGrowthView } from "../contract";
import { localStorageUsage, reportLeagueSaveIssue } from "./save-diagnostics";

export interface LeagueSaveEnvelope {
  version: 1;
  runId: string;
  seasonId: number;
  userId: string;
  rev: number;
  serverRev: number;
  dirty: boolean;
  savedAtMs: number;
  /** Tab session that produced this content; equal IDs mean one linear save history. */
  writerId?: string;
  game: LocalPlayersSaveState;
  league: {
    monIds: Record<string, string>;
    pendingMints: Array<{
      localKey: string;
      speciesId: number;
      level: number;
      /** Seen in the wild battle; captures queued by older versions have none. */
      gender?: PokemonGender;
      requestKey: string;
      createdAtMs: number;
    }>;
    rejectedMints: string[];
    appliedTutorOfferIds?: string[];
    /**
     * Won gym battles whose growth is in this save, written together with that growth. The server
     * stores the save as sent, and versions that do not know this list pass it on unchanged.
     */
    appliedBadgeBattleIds?: string[];
    /**
     * The latest lost or drawn ones, passed on in the same way. A separate list, so that many
     * losses never push out a win.
     */
    appliedBadgeLossIds?: string[];
    badges: number;
    growth: LeagueGrowthView;
  };
}
/** Species of the party and box Pokémon the server issued for this run. */
export function ownedLeagueSpecies({ game, league }: LeagueSaveEnvelope): number[] {
  const owned = Object.values(game.playersById)
    .flatMap(player => [...player.party.map(slot => slot.pokemon), ...player.pokemonBox])
    .filter(pokemon => pokemon && league.monIds[getPokemonIdentityKey(pokemon) ?? ""]);
  return [...new Set(owned.map(pokemon => pokemon!.speciesId))];
}
const PREFIX = "poke-lounge-league:v1:run:";
const WRITER_KEY = "poke-lounge-league:v1:writer";
const WRITER_ID = /^[A-Za-z0-9-]{8,64}$/;
/** Far more than can wait for one upload: a run wins eight badges, losses have no natural limit. */
export const MAX_APPLIED_BADGE_BATTLES = 64;
export const LEAGUE_UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
let memoryWriterId: string | null = null;
/** Stable for a browser tab (survives reloads), different for another tab or device. */
export function leagueSaveWriterId(): string {
  try {
    const existing = window.sessionStorage.getItem(WRITER_KEY);
    if (existing && WRITER_ID.test(existing)) return existing;
    const created = crypto.randomUUID();
    window.sessionStorage.setItem(WRITER_KEY, created);
    return created;
  } catch {
    memoryWriterId ??= crypto.randomUUID();
    return memoryWriterId;
  }
}
export function leagueStorages(): Storage[] {
  const result: Storage[] = [];
  try {
    result.push(window.localStorage);
  } catch {
    /* Use session storage when local storage is blocked. */
  }
  try {
    result.push(window.sessionStorage);
  } catch {
    /* Keep the active in-memory save. */
  }
  return result;
}
function sanitizeLeagueGame(value: unknown): LocalPlayersSaveState | null {
  if (!isRecord(value) || !isRecord(value.playersById)) return null;
  // The shared legacy sanitizer supports fewer statuses and omits Gen4 traits.
  const compatiblePokemon = (pokemon: unknown) =>
    isRecord(pokemon) && GEN4_STATUSES.includes(pokemon.status as PlayerPokemon["status"] & string)
      ? { ...pokemon, status: "normal" }
      : pokemon;
  const playersById = Object.fromEntries(
    Object.entries(value.playersById).map(([id, player]) => [
      id,
      isRecord(player)
        ? {
            ...player,
            party: Array.isArray(player.party)
              ? player.party.map(slot =>
                  isRecord(slot) ? { ...slot, pokemon: compatiblePokemon(slot.pokemon) } : slot,
                )
              : player.party,
            pokemonBox: Array.isArray(player.pokemonBox)
              ? player.pokemonBox.map(compatiblePokemon)
              : player.pokemonBox,
          }
        : player,
    ]),
  );
  const game = sanitizeLocalPlayersSaveState({ ...value, playersById });
  if (!game) return null;
  const original = value as unknown as LocalPlayersSaveState;
  const restore = (pokemon: PlayerPokemon, source: PlayerPokemon): PlayerPokemon => ({
    ...pokemon,
    ...normalizeGen4Traits(pokemon.speciesId, {
      natureId: source.natureId,
      abilityId: source.abilityId,
      heldItemId: source.heldItemId,
      effortValues: source.effortValues,
      happiness: source.happiness,
      statusTurns: Number.isFinite(source.statusTurns) ? source.statusTurns : undefined,
    }),
    ...(source.status === undefined ? {} : { status: source.status }),
    ...Object.fromEntries(
      ["attack", "defense", "speed"].flatMap(key => {
        const stat = source[key as "attack" | "defense" | "speed"];
        return Number.isSafeInteger(stat) && stat! >= 0 ? [[key, stat]] : [];
      }),
    ),
  });
  for (const [id, player] of Object.entries(game.playersById)) {
    const source = original.playersById[id]!;
    player.party = player.party.map((slot, i) => ({
      ...slot,
      pokemon: slot.pokemon ? restore(slot.pokemon, source.party[i]!.pokemon!) : null,
    }));
    player.pokemonBox = player.pokemonBox.map((pokemon, i) =>
      restore(pokemon, source.pokemonBox[i]!),
    );
  }
  return game;
}
/** These IDs only prevent applying a battle twice, so a damaged list must not cost the save. */
function readBattleIds(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const ids = value.filter((id): id is string => typeof id === "string");
  return [...new Set(ids)].slice(-MAX_APPLIED_BADGE_BATTLES);
}
export function parseLeagueSave(
  value: unknown,
  runId: string,
  userId?: string,
): LeagueSaveEnvelope | null {
  if (!value || typeof value !== "object") return null;
  const save = value as LeagueSaveEnvelope;
  const game = sanitizeLeagueGame(save.game);
  if (
    save.version !== 1 ||
    save.runId !== runId ||
    (userId !== undefined && save.userId !== userId) ||
    !Number.isInteger(save.seasonId) ||
    !Number.isSafeInteger(save.rev) ||
    save.rev < 0 ||
    !Number.isSafeInteger(save.serverRev) ||
    save.serverRev < 0 ||
    typeof save.dirty !== "boolean" ||
    !Number.isFinite(save.savedAtMs) ||
    !game ||
    !save.league ||
    typeof save.league.monIds !== "object" ||
    !save.league.monIds ||
    !Array.isArray(save.league.pendingMints) ||
    !Array.isArray(save.league.rejectedMints) ||
    save.league.growth?.rulesVersion !== 1 ||
    !Number.isInteger(save.league.growth.expMultiplierPermille) ||
    save.league.growth.expMultiplierPermille < 1000 ||
    save.league.growth.expMultiplierPermille > 20000
  )
    return null;
  // The tutor teaches one move every two hours with no cap, so this list has no length limit.
  const applied = save.league.appliedTutorOfferIds;
  if (
    applied !== undefined &&
    (!Array.isArray(applied) ||
      new Set(applied).size !== applied.length ||
      applied.some(id => typeof id !== "string" || !LEAGUE_UUID.test(id)))
  )
    return null;
  const { writerId, ...rest } = save;
  return {
    ...rest,
    game,
    league: {
      ...save.league,
      appliedBadgeBattleIds: readBattleIds(save.league.appliedBadgeBattleIds),
      appliedBadgeLossIds: readBattleIds(save.league.appliedBadgeLossIds),
    },
    ...(typeof writerId === "string" && WRITER_ID.test(writerId) ? { writerId } : {}),
  };
}
export function readLeagueSave(runId: string, userId?: string): LeagueSaveEnvelope | null {
  const candidates = leagueStorages().flatMap(storage => {
    try {
      const save = parseLeagueSave(
        JSON.parse(storage.getItem(PREFIX + runId) ?? "null"),
        runId,
        userId,
      );
      return save ? [save] : [];
    } catch {
      return [];
    }
  });
  return candidates.sort((a, b) => b.savedAtMs - a.savedAtMs)[0] ?? null;
}
export function writeLeagueSave(save: LeagueSaveEnvelope): boolean {
  const available = leagueStorages();
  let firstError: unknown;
  for (const storage of available) {
    try {
      storage.setItem(PREFIX + save.runId, JSON.stringify(save));
    } catch (error) {
      firstError ??= error;
      /* Try the next storage. */
      continue;
    }
    if (firstError !== undefined) reportStorageFailure("LEAGUE_SAVE_STORAGE_FALLBACK", firstError);
    for (const stale of available) {
      if (stale === storage) continue;
      try {
        stale.removeItem(PREFIX + save.runId);
      } catch {
        /* The latest copy was saved; reading still selects the newest timestamp. */
      }
    }
    return true;
  }
  reportStorageFailure("LEAGUE_SAVE_STORAGE_FAILED", firstError);
  return false;
}
function reportStorageFailure(code: string, error: unknown) {
  const usage = localStorageUsage();
  reportLeagueSaveIssue(code, {
    error: error instanceof Error ? error.name : typeof error,
    keys: usage?.keys,
    chars: usage?.chars,
  });
}
export function cleanLeagueSaves(currentRunId: string | null): void {
  for (const storage of leagueStorages()) {
    try {
      for (const key of Object.keys(storage))
        if (key.startsWith(PREFIX) && key !== PREFIX + currentRunId) storage.removeItem(key);
    } catch {
      /* Storage may be blocked. */
    }
  }
}
export interface LeagueSaveStorage extends GameStateStorage {
  getEnvelope(): LeagueSaveEnvelope;
  updateLeague(update: (league: LeagueSaveEnvelope["league"]) => void): void;
  /** Changes players and league data together, as one write and one new revision. */
  commit(change: (save: LeagueSaveEnvelope) => void): void;
  replace(save: LeagueSaveEnvelope, checkpoint?: boolean): void;
  acknowledge(rev: number, uploadedRevision: number): void;
  /** Adopts a newer server revision as the base without changing the local content. */
  rebase(serverRev: number): void;
  subscribe(listener: (checkpoint: boolean) => void): () => void;
}
function checkpointSignature(game: LocalPlayersSaveState): string {
  return JSON.stringify(
    Object.values(game.playersById).map(({ position: _position, ...player }) => player),
  );
}
export function createLeagueSaveStorage(initial: LeagueSaveEnvelope): LeagueSaveStorage {
  let save = structuredClone(initial);
  let signature = checkpointSignature(save.game);
  const listeners = new Set<(checkpoint: boolean) => void>();
  const publish = (checkpoint: boolean, change = true) => {
    save = {
      ...save,
      ...(change
        ? { rev: save.rev + 1, dirty: true, savedAtMs: Date.now(), writerId: leagueSaveWriterId() }
        : {}),
    };
    writeLeagueSave(save);
    listeners.forEach(listener => listener(checkpoint));
  };
  return {
    getEnvelope: () => save,
    loadLocalPlayers: () => save.game,
    saveLocalPlayers(game) {
      const clean = sanitizeLeagueGame(game);
      if (!clean) return;
      const next = checkpointSignature(clean);
      save = { ...save, game: clean };
      publish(next !== signature);
      signature = next;
    },
    clear() {
      cleanLeagueSaves(null);
    },
    updateLeague(update) {
      const league = structuredClone(save.league);
      update(league);
      save = { ...save, league };
      publish(true);
    },
    commit(change) {
      const next = structuredClone(save);
      change(next);
      // The caller may go on using the objects it put in.
      save = structuredClone(next);
      signature = checkpointSignature(save.game);
      publish(true);
    },
    replace(next, checkpoint = false) {
      save = structuredClone(next);
      signature = checkpointSignature(save.game);
      publish(checkpoint, false);
    },
    acknowledge(rev, uploadedRevision) {
      save = { ...save, serverRev: rev, dirty: save.rev !== uploadedRevision };
      publish(false, false);
    },
    rebase(serverRev) {
      save = { ...save, serverRev, dirty: true };
      publish(true, false);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
