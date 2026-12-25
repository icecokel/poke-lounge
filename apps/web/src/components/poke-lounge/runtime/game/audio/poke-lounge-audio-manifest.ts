import { isRecord } from "@/lib/is-record";
import type {
  PokeLoungeAudioManifest,
  PokeLoungeAudioSource,
  PokeLoungeBgmId,
  PokeLoungeBgmManifestItem,
  PokeLoungeSfxId,
  PokeLoungeSfxManifestItem,
} from "./poke-lounge-audio.types";

export const POKE_LOUNGE_AUDIO_MANIFEST_PATH = "/assets/poke-lounge/audio/audio-manifest.json";
const POKE_LOUNGE_AUDIO_MANIFEST_VERSION = 2;

const POKE_LOUNGE_SFX_IDS = [
  "button-confirm",
  "button-cancel",
  "battle-start",
  "battle-hit",
  "battle-transition",
  "pokemon-faint",
] as const satisfies readonly PokeLoungeSfxId[];
const POKE_LOUNGE_BGM_IDS = [
  "field-day",
  "wild-battle",
] as const satisfies readonly PokeLoungeBgmId[];

export type PokeLoungeAudioItemId = PokeLoungeSfxId | PokeLoungeBgmId;
export type PokeLoungeAudioManifestItem = PokeLoungeSfxManifestItem | PokeLoungeBgmManifestItem;

export interface PokeLoungeAudioPreloadAsset {
  id: PokeLoungeAudioItemId;
  cacheKey: string;
  src: string;
}

export function parsePokeLoungeAudioManifest(value: unknown): PokeLoungeAudioManifest | null {
  if (!isRecord(value) || value.version !== POKE_LOUNGE_AUDIO_MANIFEST_VERSION) {
    return null;
  }

  const { bgm, sfx } = value;
  if (
    !Array.isArray(sfx) ||
    !sfx.every(isPokeLoungeSfxManifestItem) ||
    !Array.isArray(bgm) ||
    !bgm.every(isPokeLoungeBgmManifestItem) ||
    !hasExactAudioItemIds(sfx, POKE_LOUNGE_SFX_IDS) ||
    !hasExactAudioItemIds(bgm, POKE_LOUNGE_BGM_IDS)
  ) {
    return null;
  }

  return { version: value.version, sfx, bgm };
}

export function getPokeLoungeAudioPreloadAssets(
  manifest: PokeLoungeAudioManifest,
): PokeLoungeAudioPreloadAsset[] {
  return [...manifest.sfx, ...manifest.bgm].map(function mapItem(item) {
    return {
      id: item.id,
      cacheKey: createPokeLoungeAudioPreloadCacheKey(item.id),
      src: item.src,
    };
  });
}

function createPokeLoungeAudioPreloadCacheKey(id: PokeLoungeAudioItemId): string {
  return `poke-lounge-audio-${id}`;
}

function isPokeLoungeSfxManifestItem(value: unknown): value is PokeLoungeSfxManifestItem {
  return (
    isPokeLoungeAudioManifestItem(value) &&
    POKE_LOUNGE_SFX_IDS.some(function testItem(id) {
      return id === value.id;
    })
  );
}

function isPokeLoungeBgmManifestItem(value: unknown): value is PokeLoungeBgmManifestItem {
  if (
    !isPokeLoungeAudioManifestItem(value) ||
    !POKE_LOUNGE_BGM_IDS.some(function testItem(id) {
      return id === value.id;
    })
  ) {
    return false;
  }
  const { loopStartMs, loopEndMs } = value as { loopStartMs?: unknown; loopEndMs?: unknown };
  if (loopStartMs === undefined && loopEndMs === undefined) {
    return true;
  }
  return (
    typeof loopStartMs === "number" &&
    typeof loopEndMs === "number" &&
    loopStartMs >= 0 &&
    loopStartMs < loopEndMs &&
    loopEndMs <= value.durationMs
  );
}

function isPokeLoungeAudioManifestItem(value: unknown): value is PokeLoungeAudioManifestItem {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.src === "string" &&
    Number.isFinite(value.durationMs) &&
    Number.isFinite(value.sizeBytes) &&
    Number.isFinite(value.defaultVolume) &&
    isPokeLoungeAudioSource(value.source)
  );
}

function isPokeLoungeAudioSource(value: unknown): value is PokeLoungeAudioSource {
  return isPokeLoungeCc0AudioSource(value) || isPokeLoungeRomAudioSource(value);
}

function isPokeLoungeCc0AudioSource(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.title === "string" &&
    typeof value.creator === "string" &&
    value.license === "CC0-1.0" &&
    typeof value.sourceUrl === "string" &&
    typeof value.sourceFile === "string"
  );
}

function isPokeLoungeRomAudioSource(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.sdatPath === "string" &&
    value.sdatPath.trim().length > 0 &&
    typeof value.sequenceIndex === "number" &&
    Number.isInteger(value.sequenceIndex) &&
    value.sequenceIndex >= 0 &&
    typeof value.sequenceName === "string" &&
    value.sequenceName.trim().length > 0
  );
}

function hasExactAudioItemIds(
  items: readonly PokeLoungeAudioManifestItem[],
  expectedIds: readonly PokeLoungeAudioItemId[],
): boolean {
  const itemIds = new Set(
    items.map(function mapItem(item) {
      return item.id;
    }),
  );

  return (
    itemIds.size === expectedIds.length &&
    expectedIds.every(function testItem(expectedId) {
      return itemIds.has(expectedId);
    })
  );
}
