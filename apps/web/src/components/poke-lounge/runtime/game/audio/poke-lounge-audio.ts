import { isRecord } from "@/lib/is-record";
import {
  APPLE_MOBILE_BGM_FADE_DURATION_MS,
  BGM_CROSSFADE_DURATION_SECONDS,
} from "@poke-lounge/battle/timing";
import type {
  PokeLoungeAudioManifest,
  PokeLoungeAudioSource,
  PokeLoungeBgmId,
  PokeLoungeBgmManifestItem,
  PokeLoungeSfxId,
  PokeLoungeSfxManifestItem,
} from "./poke-lounge-audio.types";

export const POKE_LOUNGE_AUDIO_MANIFEST_PATH = "/assets/poke-lounge/audio/audio-manifest.json";
const MAX_PRELOADED_BYTES = 1_000_000;
const HTML_BGM_LOOP_POLL_MS = 100;
const AUDIO_LOAD_RETRY_COOLDOWN_MS = 5_000;
const POKE_LOUNGE_AUDIO_MANIFEST_VERSION = 2;
const POKE_LOUNGE_CRY_BASE_PATH = "/assets/poke-lounge/audio/cries";
const POKE_LOUNGE_CRY_SPECIES_COUNT = 493;
const POKE_LOUNGE_CRY_DEFAULT_VOLUME = 0.6;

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
const APPLE_MOBILE_UNLOCK_BGM_SRC = "/assets/poke-lounge/audio/bgm/field-day.mp3";

type PokeLoungeAudioItemId = PokeLoungeSfxId | PokeLoungeBgmId;
type PokeLoungeAudioManifestItem = PokeLoungeSfxManifestItem | PokeLoungeBgmManifestItem;

interface PokeLoungeBgmLoop {
  startSeconds: number;
  endSeconds: number;
}

interface ActivePokeLoungeBgm {
  id: PokeLoungeBgmId;
  baseVolume: number;
  loop: PokeLoungeBgmLoop | null;
  /** Web Audio clock time corresponding to position zero, including any resumed offset. */
  bufferOriginSeconds: number;
  audio: HTMLAudioElement | null;
  gain: GainNode | null;
  source: AudioBufferSourceNode | null;
}

export interface PokeLoungeAudioPreloadAsset {
  id: PokeLoungeAudioItemId;
  cacheKey: string;
  src: string;
}

let manifestPromise: Promise<PokeLoungeAudioManifest> | null = null;
let audioContext: AudioContext | null = null;
let masterGain: GainNode | null = null;
const unlockedAudioContexts = new WeakSet<AudioContext>();
let masterVolume = 1;
let playbackGeneration = 0;
let bgmRequestGeneration = 0;
let pendingBgmId: PokeLoungeBgmId | null = null;
let failedBgmRetry: { id: PokeLoungeBgmId; options: { volume?: number } } | null = null;
const bufferPromises = new Map<PokeLoungeAudioItemId, Promise<AudioBuffer | null>>();
const preloadedAudioBytes = new Map<PokeLoungeAudioItemId, ArrayBuffer>();
const htmlAudioElements = new Map<PokeLoungeAudioItemId, HTMLAudioElement>();
const htmlAudioGains = new WeakMap<HTMLAudioElement, GainNode>();
const htmlAudioSourceNodes = new WeakMap<HTMLAudioElement, MediaElementAudioSourceNode>();
const audioLoadFailedAtMs = new Map<PokeLoungeAudioItemId, number>();
const audioObjectUrls = new Map<PokeLoungeAudioItemId, string>();
const cryBufferPromises = new Map<number, Promise<AudioBuffer | null>>();
const activeBufferSources = new Set<AudioBufferSourceNode>();
const activeHtmlAudioElements = new Set<HTMLAudioElement>();
let appleMobileBgmAudio: HTMLAudioElement | null = null;
let htmlBgmLoopTimer: number | null = null;
let appleMobileBgmSource: string | null = null;
let appleMobileBgmPrimed = false;
let appleMobileBgmPrimeGeneration = 0;
let appleMobileBgmFadeGeneration = 0;
let activeBgm: ActivePokeLoungeBgm | null = null;
const bgmPositions = new Map<PokeLoungeBgmId, number>();

export function bindPokeLoungeAudioPrimeListeners(target: HTMLElement): () => void {
  const prime = () => {
    void primePokeLoungeAudio().then(function handleResolved() {
      const isAppleMobileBgmReady = !shouldPreferAppleMobileHtmlAudio() || appleMobileBgmPrimed;

      if ((!audioContext || audioContext.state === "running") && isAppleMobileBgmReady) {
        remove();
      }
    });
  };
  const remove = () => {
    target.removeEventListener("pointerdown", prime);
    target.removeEventListener("keydown", prime);
    target.removeEventListener("touchstart", prime);
  };

  target.addEventListener("pointerdown", prime, { passive: true });
  target.addEventListener("keydown", prime);
  target.addEventListener("touchstart", prime, { passive: true });

  return remove;
}

export async function primePokeLoungeAudio(): Promise<void> {
  if (typeof window === "undefined") {
    return;
  }

  const prefersAppleMobileHtmlAudio = shouldPreferAppleMobileHtmlAudio();
  if (prefersAppleMobileHtmlAudio) {
    primeAppleMobileBgmFromUserGesture();
  }

  const context = getAudioContext();
  if (context) {
    const resumePromise =
      context.state === "suspended"
        ? context.resume().catch(function handleRejected() {
            return undefined;
          })
        : Promise.resolve();
    startSilentAudioUnlock(context);
    await resumePromise;
    if (context.state === "running") {
      unlockedAudioContexts.add(context);
    }
  }

  const manifest = await loadAudioManifest().catch(function handleRejected() {
    return null;
  });
  if (!manifest) {
    return;
  }

  // iOS plays BGM through one HTML audio element, so decoding the tracks there only costs memory.
  const audioItems = prefersAppleMobileHtmlAudio
    ? [...manifest.sfx]
    : [...manifest.sfx, ...manifest.bgm];
  const totalBytes = audioItems.reduce(function reduceItems(sum, item) {
    return sum + item.sizeBytes;
  }, 0);
  if (context && totalBytes <= MAX_PRELOADED_BYTES) {
    await Promise.all(
      audioItems.map(function mapItem(item) {
        return loadAudioBuffer(item);
      }),
    ).catch(function handleRejected() {
      return undefined;
    });
  } else {
    audioItems.forEach(function visitItem(item) {
      getHtmlAudioElement(item);
    });
  }

  const failedRetry = failedBgmRetry;
  if (failedRetry) {
    failedBgmRetry = null;
    playPokeLoungeBgm(failedRetry.id, failedRetry.options);
  } else if (
    pendingBgmId === null &&
    activeBgm &&
    (!isActiveBgmPlaying() ||
      (!prefersAppleMobileHtmlAudio && context?.state === "running" && activeBgm.audio !== null))
  ) {
    playPokeLoungeBgm(activeBgm.id, { volume: activeBgm.baseVolume });
  }
}

export function playPokeLoungeSfx(id: PokeLoungeSfxId, options: { volume?: number } = {}): void {
  if (typeof window === "undefined") {
    return;
  }
  void playPokeLoungeSfxAsync(id, options, playbackGeneration);
}

/**
 * Cries are fetched one species at a time: 493 files are too many for the preloaded manifest,
 * and a battle only ever needs the few species that actually appear.
 */
export function playPokeLoungeCry(speciesId: number, options: { volume?: number } = {}): void {
  if (
    typeof window === "undefined" ||
    !Number.isInteger(speciesId) ||
    speciesId < 1 ||
    speciesId > POKE_LOUNGE_CRY_SPECIES_COUNT
  ) {
    return;
  }
  void playPokeLoungeCryAsync(
    speciesId,
    options.volume ?? POKE_LOUNGE_CRY_DEFAULT_VOLUME,
    playbackGeneration,
  ).catch(function handleRejected() {
    return undefined;
  });
}

export function playPokeLoungeBgm(id: PokeLoungeBgmId, options: { volume?: number } = {}): void {
  if (typeof window === "undefined") {
    return;
  }

  failedBgmRetry = null;
  const requestGeneration = (bgmRequestGeneration += 1);
  pendingBgmId = id;
  void playPokeLoungeBgmAsync(id, options, playbackGeneration, requestGeneration).catch(
    function handleRejected() {
      return undefined;
    },
  );
}

export function stopPokeLoungeBgm(id?: PokeLoungeBgmId): void {
  const shouldStopActiveBgm = Boolean(activeBgm && (!id || activeBgm.id === id));
  const shouldCancelPendingRequest = !id || pendingBgmId === id;
  if (!shouldStopActiveBgm && !shouldCancelPendingRequest) {
    return;
  }

  if (shouldCancelPendingRequest) {
    bgmRequestGeneration += 1;
    pendingBgmId = null;
  }
  if (!id || failedBgmRetry?.id === id) {
    failedBgmRetry = null;
  }

  if (shouldStopActiveBgm) {
    const bgm = detachActiveBgm();
    if (id && bgm?.source && audioContext?.state === "running") {
      fadeOutWebAudioBgm(bgm, audioContext);
    } else if (bgm) {
      stopActiveBgmPlayback(bgm);
    }
  }
}

export function stopAllPokeLoungeAudio(): void {
  playbackGeneration += 1;
  stopPokeLoungeBgm();
  bgmPositions.clear();

  for (const source of activeBufferSources) {
    source.onended = null;
    try {
      source.stop();
    } catch {
      // 이미 종료된 WebAudio 소스는 다시 중지할 수 없다.
    }
    source.disconnect();
  }
  activeBufferSources.clear();

  for (const audio of activeHtmlAudioElements) {
    stopHtmlAudioElement(audio);
    releaseHtmlAudioNodes(audio);
  }
  activeHtmlAudioElements.clear();

  for (const audio of htmlAudioElements.values()) {
    stopHtmlAudioElement(audio);
  }

  if (appleMobileBgmAudio) {
    stopHtmlAudioElement(appleMobileBgmAudio);
  }
  appleMobileBgmPrimeGeneration += 1;
  appleMobileBgmPrimed = false;
}

export function setPokeLoungeMasterVolume(nextVolume: number): void {
  masterVolume = clampVolume(nextVolume);

  if (masterGain) {
    masterGain.gain.value = masterVolume;
  }

  if (activeBgm?.audio && !htmlAudioGains.has(activeBgm.audio)) {
    if (activeBgm.audio === appleMobileBgmAudio) {
      appleMobileBgmFadeGeneration += 1;
    }
    activeBgm.audio.volume = resolveVolume(activeBgm.baseVolume, 1);
  }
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

export function registerPreloadedPokeLoungeAudio(
  manifest: PokeLoungeAudioManifest,
  buffers: ReadonlyMap<PokeLoungeAudioItemId, ArrayBuffer>,
): void {
  manifestPromise = Promise.resolve(manifest);
  preloadedAudioBytes.clear();
  clearAudioObjectUrls();

  for (const item of [...manifest.sfx, ...manifest.bgm]) {
    const buffer = buffers.get(item.id);
    if (buffer) {
      preloadedAudioBytes.set(item.id, buffer);
    }
  }

  for (const item of manifest.sfx) {
    bufferPromises.delete(item.id);
  }
  audioLoadFailedAtMs.clear();

  for (const audio of htmlAudioElements.values()) {
    if (activeBgm?.audio !== audio) {
      audio.pause();
      audio.removeAttribute("src");
    }
  }
  htmlAudioElements.clear();
}

async function playPokeLoungeSfxAsync(
  id: PokeLoungeSfxId,
  options: { volume?: number },
  generation: number,
): Promise<void> {
  const item = await getManifestItem(id);
  if (!item || generation !== playbackGeneration) {
    return;
  }

  const context = getAudioContext();
  if (context) {
    const played = await playWithWebAudio(context, item, options.volume, generation).catch(
      function handleRejected() {
        return false;
      },
    );
    if (played) {
      return;
    }
  }

  if (generation === playbackGeneration) {
    await playWithHtmlAudio(item, options.volume, generation).catch(function handleRejected() {
      return undefined;
    });
  }
}

async function playPokeLoungeCryAsync(
  speciesId: number,
  volume: number,
  generation: number,
): Promise<void> {
  const src = `${POKE_LOUNGE_CRY_BASE_PATH}/${speciesId}.mp3`;
  const context = getAudioContext();
  if (context?.state === "suspended") {
    await context.resume().catch(function handleRejected() {
      return undefined;
    });
  }

  if (context?.state === "running") {
    const buffer = await loadCryBuffer(speciesId, src);
    if (generation !== playbackGeneration) {
      return;
    }
    if (buffer) {
      const source = context.createBufferSource();
      const gain = context.createGain();
      gain.gain.value = clampVolume(volume);
      source.buffer = buffer;
      source.connect(gain);
      gain.connect(getMasterGain(context) ?? context.destination);
      activeBufferSources.add(source);
      source.onended = function callback() {
        activeBufferSources.delete(source);
        source.disconnect();
      };
      source.start();
      return;
    }
  }

  if (generation !== playbackGeneration) {
    return;
  }
  const audio = new Audio(src);
  audio.setAttribute("playsinline", "");
  setHtmlAudioElementVolume(audio, volume);
  activeHtmlAudioElements.add(audio);
  const release = function handleEvent() {
    activeHtmlAudioElements.delete(audio);
    releaseHtmlAudioNodes(audio);
  };
  audio.addEventListener("ended", release, { once: true });
  audio.addEventListener("error", release, { once: true });
  await audio.play().catch(release);
}

function loadCryBuffer(speciesId: number, src: string): Promise<AudioBuffer | null> {
  const cached = cryBufferPromises.get(speciesId);
  if (cached) {
    return cached;
  }

  const promise = fetch(src)
    .then(function handleResolved(response) {
      if (!response.ok) {
        throw new Error(`Failed to load Poke Lounge cry: ${src}`);
      }
      return response.arrayBuffer();
    })
    .then(decodeAudioData)
    .catch(function handleRejected() {
      // 실패는 캐시하지 않아 다음 등장 때 다시 받는다.
      cryBufferPromises.delete(speciesId);
      return null;
    });
  cryBufferPromises.set(speciesId, promise);

  return promise;
}

async function playPokeLoungeBgmAsync(
  id: PokeLoungeBgmId,
  options: { volume?: number },
  generation: number,
  requestGeneration: number,
): Promise<void> {
  const item = await getManifestBgmItem(id);
  if (!item || generation !== playbackGeneration || requestGeneration !== bgmRequestGeneration) {
    return;
  }

  if (shouldPreferAppleMobileHtmlAudio()) {
    await playAppleMobileHtmlBgm(item, options.volume, generation, requestGeneration);
    return;
  }

  const context = getAudioContext();
  if (context?.state === "suspended") {
    await context.resume().catch(function handleRejected() {
      return undefined;
    });
  }
  if (generation !== playbackGeneration || requestGeneration !== bgmRequestGeneration) {
    return;
  }

  if (activeBgm?.id === id && isActiveBgmPlaying()) {
    markBgmRequestCompleted(id, requestGeneration);
    return;
  }

  const baseVolume = options.volume ?? item.defaultVolume;
  if (context?.state === "running") {
    const buffer = await loadAudioBuffer(item);
    if (generation !== playbackGeneration || requestGeneration !== bgmRequestGeneration) {
      return;
    }

    if (buffer) {
      const previousBgm = detachActiveBgm();
      if (previousBgm?.audio) {
        stopActiveBgmPlayback(previousBgm);
      }
      if (previousBgm?.source) {
        fadeOutWebAudioBgm(previousBgm, context);
      }

      const source = context.createBufferSource();
      const gain = context.createGain();
      const loop = resolveBgmLoop(item);
      source.buffer = buffer;
      source.loop = true;
      if (loop && loop.endSeconds <= buffer.duration) {
        source.loopStart = loop.startSeconds;
        source.loopEnd = loop.endSeconds;
      }
      gain.gain.setValueAtTime(0, context.currentTime);
      gain.gain.linearRampToValueAtTime(
        clampVolume(baseVolume),
        context.currentTime + BGM_CROSSFADE_DURATION_SECONDS,
      );
      source.connect(gain);
      gain.connect(getMasterGain(context) ?? context.destination);
      activeBufferSources.add(source);
      const offset = (bgmPositions.get(id) ?? 0) % buffer.duration;
      const now = context.currentTime;
      activeBgm = {
        id,
        audio: null,
        baseVolume,
        loop,
        gain,
        source,
        bufferOriginSeconds: now - offset,
      };
      source.onended = function callback() {
        activeBufferSources.delete(source);
        source.disconnect();
        gain.disconnect();
        if (activeBgm?.source === source) {
          activeBgm = null;
        }
      };
      source.start(now, offset);
      markBgmRequestCompleted(id, requestGeneration);
      return;
    }

    // 버퍼를 받지 못했으면 요청을 걸어 둔 채 끝내지 않고 아래 HTML 오디오 경로로 재생한다.
    if (activeBgm?.id === id && activeBgm.audio && !activeBgm.audio.paused) {
      markBgmRequestCompleted(id, requestGeneration);
      return;
    }
  }

  const previousBgm = detachActiveBgm();
  if (previousBgm?.audio) {
    const didFadeOut = await fadeOutAppleMobileBgm(previousBgm, requestGeneration);
    if (!didFadeOut) {
      return;
    }
  } else if (previousBgm) {
    stopActiveBgmPlayback(previousBgm);
  }
  if (generation !== playbackGeneration || requestGeneration !== bgmRequestGeneration) {
    return;
  }

  const audio = getHtmlAudioElement(item);
  audio.loop = true;
  audio.currentTime = bgmPositions.get(id) ?? 0;
  setHtmlAudioElementVolume(audio, baseVolume);
  const nextBgm: ActivePokeLoungeBgm = {
    id,
    audio,
    bufferOriginSeconds: 0,
    baseVolume,
    loop: resolveBgmLoop(item),
    gain: htmlAudioGains.get(audio) ?? null,
    source: null,
  };
  activeBgm = nextBgm;
  watchHtmlBgmLoop();
  try {
    await audio.play();
  } catch (error) {
    if (activeBgm === nextBgm) {
      activeBgm = null;
      stopHtmlAudioElement(audio);
    }
    rememberFailedBgmRetry(id, options, generation, requestGeneration);
    throw error;
  }
  if (
    generation !== playbackGeneration ||
    requestGeneration !== bgmRequestGeneration ||
    activeBgm !== nextBgm
  ) {
    if (activeBgm === nextBgm) {
      activeBgm = null;
      stopHtmlAudioElement(audio);
    }
    return;
  }

  markBgmRequestCompleted(id, requestGeneration);
}

async function playAppleMobileHtmlBgm(
  item: PokeLoungeBgmManifestItem,
  requestedVolume: number | undefined,
  generation: number,
  requestGeneration: number,
): Promise<void> {
  if (activeBgm?.id === item.id && isActiveBgmPlaying()) {
    const currentAudio = activeBgm.audio;
    if (currentAudio && currentAudio === appleMobileBgmAudio) {
      // 단일 HTMLAudioElement를 쓰는 iOS 경로에서 이전 전환의 fade-out을 취소한다.
      appleMobileBgmFadeGeneration += 1;
      setHtmlAudioElementVolume(currentAudio, activeBgm.baseVolume);
    }
    markBgmRequestCompleted(item.id, requestGeneration);
    return;
  }

  const previousBgm = activeBgm;
  if (previousBgm?.audio === appleMobileBgmAudio) {
    const didFadeOut = await fadeOutAppleMobileBgm(previousBgm, requestGeneration);
    if (
      !didFadeOut ||
      generation !== playbackGeneration ||
      requestGeneration !== bgmRequestGeneration
    ) {
      return;
    }
    if (activeBgm === previousBgm) {
      activeBgm = null;
    }
  } else if (previousBgm) {
    if (activeBgm === previousBgm) {
      activeBgm = null;
    }
    stopActiveBgmPlayback(previousBgm);
  }
  if (generation !== playbackGeneration || requestGeneration !== bgmRequestGeneration) {
    return;
  }

  const audio = getAppleMobileBgmAudio(item.src);
  const baseVolume = requestedVolume ?? item.defaultVolume;
  audio.loop = true;
  audio.muted = false;
  audio.currentTime = bgmPositions.get(item.id) ?? 0;
  setHtmlAudioElementVolume(audio, 0);
  const nextBgm: ActivePokeLoungeBgm = {
    id: item.id,
    audio,
    bufferOriginSeconds: 0,
    baseVolume,
    loop: resolveBgmLoop(item),
    gain: htmlAudioGains.get(audio) ?? null,
    source: null,
  };
  activeBgm = nextBgm;
  watchHtmlBgmLoop();
  try {
    await audio.play();
  } catch (error) {
    if (activeBgm === nextBgm) {
      activeBgm = null;
      stopHtmlAudioElement(audio);
    }
    rememberFailedBgmRetry(item.id, { volume: requestedVolume }, generation, requestGeneration);
    throw error;
  }
  if (
    generation !== playbackGeneration ||
    requestGeneration !== bgmRequestGeneration ||
    activeBgm !== nextBgm
  ) {
    if (activeBgm === nextBgm) {
      activeBgm = null;
      stopHtmlAudioElement(audio);
    }
    return;
  }

  // Playing unmuted proves the element is unlocked. Unlocking it again on the next tap would
  // replace this track, which happened in gym battles: closing the field forgets the unlock.
  appleMobileBgmPrimed = true;
  markBgmRequestCompleted(item.id, requestGeneration);
  fadeInAppleMobileBgm(nextBgm);
}

async function fadeOutAppleMobileBgm(
  bgm: ActivePokeLoungeBgm,
  requestGeneration: number,
): Promise<boolean> {
  const audio = bgm.audio;
  if (!audio || audio.paused) {
    return true;
  }

  const fadeGeneration = (appleMobileBgmFadeGeneration += 1);
  const completed = await fadeAppleMobileBgmVolume(bgm, 0, fadeGeneration);
  if (requestGeneration !== bgmRequestGeneration || !completed) {
    return false;
  }

  rememberBgmPosition(bgm);
  stopHtmlAudioElement(audio);
  return true;
}

function resolveBgmLoop(item: PokeLoungeBgmManifestItem): PokeLoungeBgmLoop | null {
  const { loopStartMs, loopEndMs } = item;
  if (loopStartMs === undefined || loopEndMs === undefined) {
    return null;
  }
  return { startSeconds: loopStartMs / 1000, endSeconds: loopEndMs / 1000 };
}

/**
 * HTML audio has no loop points, so an element playing a looped track is wound back by one loop
 * length once it passes the loop end. The file carries the start of the next pass after that
 * point, which keeps the music identical however late the check runs; `audio.loop` stays on as
 * the fallback when the page is throttled long enough to reach the end of the file.
 */
function watchHtmlBgmLoop(): void {
  if (htmlBgmLoopTimer !== null || typeof window === "undefined") {
    return;
  }
  htmlBgmLoopTimer = window.setInterval(function handleInterval() {
    const bgm = activeBgm;
    if (!bgm?.audio || !bgm.loop) {
      if (htmlBgmLoopTimer !== null) {
        window.clearInterval(htmlBgmLoopTimer);
        htmlBgmLoopTimer = null;
      }
      return;
    }
    const { audio, loop } = bgm;
    if (!audio.paused && audio.currentTime >= loop.endSeconds && audio.duration > loop.endSeconds) {
      audio.currentTime -= loop.endSeconds - loop.startSeconds;
    }
  }, HTML_BGM_LOOP_POLL_MS);
}

function fadeInAppleMobileBgm(bgm: ActivePokeLoungeBgm): void {
  const fadeGeneration = (appleMobileBgmFadeGeneration += 1);
  const targetVolume = bgm.gain ? clampVolume(bgm.baseVolume) : resolveVolume(bgm.baseVolume, 1);

  void fadeAppleMobileBgmVolume(bgm, targetVolume, fadeGeneration);
}

function fadeAppleMobileBgmVolume(
  bgm: ActivePokeLoungeBgm,
  targetVolume: number,
  fadeGeneration: number,
): Promise<boolean> {
  const audio = bgm.audio;
  if (!audio) {
    return Promise.resolve(false);
  }

  const startVolume = bgm.gain?.gain.value ?? audio.volume;
  const startedAt = performance.now();

  return new Promise(function resolvePromise(resolve) {
    const update = (now: number) => {
      if (fadeGeneration !== appleMobileBgmFadeGeneration || audio.paused) {
        resolve(false);
        return;
      }

      const progress = Math.min(1, (now - startedAt) / APPLE_MOBILE_BGM_FADE_DURATION_MS);
      const volume = startVolume + (targetVolume - startVolume) * progress;
      if (bgm.gain) {
        bgm.gain.gain.value = volume;
      } else {
        audio.volume = volume;
      }
      if (progress === 1) {
        resolve(true);
        return;
      }

      requestAnimationFrame(update);
    };

    requestAnimationFrame(update);
  });
}

function markBgmRequestCompleted(id: PokeLoungeBgmId, requestGeneration: number): void {
  if (requestGeneration === bgmRequestGeneration && pendingBgmId === id) {
    pendingBgmId = null;
  }
}

function rememberFailedBgmRetry(
  id: PokeLoungeBgmId,
  options: { volume?: number },
  generation: number,
  requestGeneration: number,
): void {
  if (generation === playbackGeneration && requestGeneration === bgmRequestGeneration) {
    failedBgmRetry = { id, options: { ...options } };
  }
}

// Keep independent playheads across field and battle scenes, including consecutive matches.
function rememberBgmPosition(bgm: ActivePokeLoungeBgm): void {
  const { source, audio, loop } = bgm;
  let position = source ? source.context.currentTime - bgm.bufferOriginSeconds : audio?.currentTime;
  if (position === undefined || !Number.isFinite(position) || position < 0) return;

  if (loop && position >= loop.endSeconds) {
    const length = loop.endSeconds - loop.startSeconds;
    position = loop.startSeconds + ((position - loop.startSeconds) % length);
  }
  bgmPositions.set(bgm.id, position);
}

function detachActiveBgm(): ActivePokeLoungeBgm | null {
  const previousBgm = activeBgm;
  if (previousBgm) rememberBgmPosition(previousBgm);
  activeBgm = null;

  return previousBgm;
}

function fadeOutWebAudioBgm(bgm: ActivePokeLoungeBgm, context: AudioContext): void {
  if (!bgm.source) {
    return;
  }

  try {
    const now = context.currentTime;
    if (bgm.gain) {
      bgm.gain.gain.cancelScheduledValues(now);
      bgm.gain.gain.setValueAtTime(bgm.gain.gain.value, now);
      bgm.gain.gain.linearRampToValueAtTime(0, now + BGM_CROSSFADE_DURATION_SECONDS);
    }
    bgm.source.stop(now + BGM_CROSSFADE_DURATION_SECONDS);
  } catch {
    stopActiveBgmPlayback(bgm);
  }
}

function stopActiveBgmPlayback(bgm: ActivePokeLoungeBgm): void {
  if (bgm.source) {
    bgm.source.onended = null;
    try {
      bgm.source.stop();
    } catch {
      // 이미 종료된 WebAudio BGM 소스는 다시 중지할 수 없다.
    }
    activeBufferSources.delete(bgm.source);
    bgm.source.disconnect();
    bgm.gain?.disconnect();
  }
  if (bgm.audio) {
    if (bgm.audio === appleMobileBgmAudio) {
      appleMobileBgmFadeGeneration += 1;
    }
    stopHtmlAudioElement(bgm.audio);
  }
}

async function getManifestItem(id: PokeLoungeSfxId): Promise<PokeLoungeSfxManifestItem | null> {
  const manifest = await loadAudioManifest().catch(function handleRejected() {
    return null;
  });

  return (
    manifest?.sfx.find(function findItem(item) {
      return item.id === id;
    }) ?? null
  );
}

async function getManifestBgmItem(id: PokeLoungeBgmId): Promise<PokeLoungeBgmManifestItem | null> {
  const manifest = await loadAudioManifest().catch(function handleRejected() {
    return null;
  });

  return (
    manifest?.bgm.find(function findItem(item) {
      return item.id === id;
    }) ?? null
  );
}

function loadAudioManifest(): Promise<PokeLoungeAudioManifest> {
  if (manifestPromise) {
    return manifestPromise;
  }

  const promise = fetch(POKE_LOUNGE_AUDIO_MANIFEST_PATH, { cache: "no-cache" }).then(
    async function handleResolved(response) {
      if (!response.ok) {
        throw new Error(`Failed to load Poke Lounge audio manifest: ${response.status}`);
      }

      const manifest = parsePokeLoungeAudioManifest(await response.json());
      if (!manifest) {
        throw new Error("Failed to parse Poke Lounge audio manifest");
      }

      return manifest;
    },
  );
  manifestPromise = promise;
  // 실패한 요청을 계속 들고 있으면 이후 재생이 모두 무음이 되므로 다음 호출에서 다시 받는다.
  promise.catch(function handleRejected() {
    if (manifestPromise === promise) {
      manifestPromise = null;
    }
  });

  return promise;
}

async function playWithWebAudio(
  context: AudioContext,
  item: PokeLoungeSfxManifestItem,
  requestedVolume: number | undefined,
  generation: number,
): Promise<boolean> {
  if (context.state === "suspended") {
    await context.resume().catch(function handleRejected() {
      return undefined;
    });
  }

  if (context.state === "suspended") {
    return false;
  }

  const buffer = await loadAudioBuffer(item);
  if (!buffer || generation !== playbackGeneration) {
    return false;
  }

  const source = context.createBufferSource();
  const gain = context.createGain();
  gain.gain.value = clampVolume(requestedVolume ?? item.defaultVolume);
  source.buffer = buffer;
  source.connect(gain);
  gain.connect(getMasterGain(context) ?? context.destination);
  activeBufferSources.add(source);
  source.onended = function callback() {
    activeBufferSources.delete(source);
    source.disconnect();
  };
  source.start();

  return true;
}

function loadAudioBuffer(item: PokeLoungeAudioManifestItem): Promise<AudioBuffer | null> {
  const cached = bufferPromises.get(item.id);
  if (cached) {
    return cached;
  }

  const failedAtMs = audioLoadFailedAtMs.get(item.id);
  if (failedAtMs !== undefined && Date.now() - failedAtMs < AUDIO_LOAD_RETRY_COOLDOWN_MS) {
    return Promise.resolve(null);
  }

  const preloadedBytes = preloadedAudioBytes.get(item.id);
  const promise = preloadedBytes
    ? decodeAudioData(preloadedBytes.slice(0)).catch(function handleRejected() {
        return null;
      })
    : fetch(item.src, { cache: "no-cache" })
        .then(async function handleResolved(response) {
          if (!response.ok) {
            throw new Error(`Failed to load Poke Lounge audio asset: ${item.src}`);
          }

          return response.arrayBuffer();
        })
        .then(function handleResolved(arrayBuffer) {
          return decodeAudioData(arrayBuffer);
        })
        .catch(function handleRejected() {
          return null;
        });

  bufferPromises.set(item.id, promise);
  // 실패 결과는 캐시에서 빼서 잠시 뒤의 재생이 다시 시도하게 한다.
  void promise.then(function handleResolved(buffer) {
    if (bufferPromises.get(item.id) !== promise) {
      return;
    }
    if (buffer) {
      audioLoadFailedAtMs.delete(item.id);
    } else {
      bufferPromises.delete(item.id);
      audioLoadFailedAtMs.set(item.id, Date.now());
    }
  });

  return promise;
}

function isActiveBgmPlaying(): boolean {
  if (!activeBgm) {
    return false;
  }

  if (activeBgm.source) {
    return audioContext?.state === "running";
  }

  return activeBgm.audio ? !activeBgm.audio.paused : false;
}

function decodeAudioData(arrayBuffer: ArrayBuffer): Promise<AudioBuffer> {
  const context = getAudioContext();
  if (!context) {
    return Promise.reject(new Error("AudioContext is unavailable"));
  }

  return new Promise(function resolvePromise(resolve, reject) {
    const maybePromise = context.decodeAudioData(arrayBuffer, resolve, reject);

    if (maybePromise) {
      maybePromise.then(resolve, reject);
    }
  });
}

async function playWithHtmlAudio(
  item: PokeLoungeSfxManifestItem,
  requestedVolume: number | undefined,
  generation: number,
): Promise<void> {
  if (generation !== playbackGeneration) {
    return;
  }

  const audio = createHtmlAudioElement(item);
  setHtmlAudioElementVolume(audio, requestedVolume ?? item.defaultVolume);
  audio.currentTime = 0;
  activeHtmlAudioElements.add(audio);

  try {
    await audio.play();
    audio.addEventListener(
      "ended",
      function handleEvent() {
        activeHtmlAudioElements.delete(audio);
        releaseHtmlAudioNodes(audio);
      },
      { once: true },
    );
  } catch (error) {
    activeHtmlAudioElements.delete(audio);
    releaseHtmlAudioNodes(audio);
    throw error;
  }
}

/** 한 번 쓰고 버리는 효과음 요소가 AudioContext 그래프에 노드를 남기지 않게 한다. */
function releaseHtmlAudioNodes(audio: HTMLAudioElement): void {
  htmlAudioSourceNodes.get(audio)?.disconnect();
  htmlAudioGains.get(audio)?.disconnect();
  htmlAudioSourceNodes.delete(audio);
  htmlAudioGains.delete(audio);
}

function getHtmlAudioElement(item: PokeLoungeAudioManifestItem): HTMLAudioElement {
  const cached = htmlAudioElements.get(item.id);
  if (cached) {
    return cached;
  }

  const audio = createHtmlAudioElement(item);
  htmlAudioElements.set(item.id, audio);

  return audio;
}

function createHtmlAudioElement(item: PokeLoungeAudioManifestItem): HTMLAudioElement {
  const audio = new Audio(getPreloadedAudioSource(item));
  audio.preload = "auto";
  audio.setAttribute("playsinline", "");
  setHtmlAudioElementVolume(audio, item.defaultVolume);

  return audio;
}

function primeAppleMobileBgmFromUserGesture(): void {
  if (appleMobileBgmPrimed) {
    return;
  }

  const primeGeneration = (appleMobileBgmPrimeGeneration += 1);
  const audio = getAppleMobileBgmAudio(APPLE_MOBILE_UNLOCK_BGM_SRC);
  audio.loop = true;
  audio.muted = true;
  setHtmlAudioElementVolume(audio, 0);
  void audio
    .play()
    .then(function handleResolved() {
      if (primeGeneration === appleMobileBgmPrimeGeneration && !audio.paused) {
        appleMobileBgmPrimed = true;
      }
    })
    .catch(function handleRejected() {
      return undefined;
    });
}

function getAppleMobileBgmAudio(src: string): HTMLAudioElement {
  appleMobileBgmAudio ??= new Audio(src);

  if (appleMobileBgmSource !== src) {
    appleMobileBgmAudio.src = src;
    appleMobileBgmAudio.load();
    appleMobileBgmSource = src;
  }

  appleMobileBgmAudio.preload = "auto";
  appleMobileBgmAudio.setAttribute("playsinline", "");

  return appleMobileBgmAudio;
}

function startSilentAudioUnlock(context: AudioContext): void {
  if (unlockedAudioContexts.has(context)) {
    return;
  }

  try {
    const source = context.createBufferSource();
    source.buffer = context.createBuffer(1, 1, context.sampleRate);
    source.connect(context.destination);
    source.onended = function callback() {
      return source.disconnect();
    };
    source.start();
  } catch {
    // 일부 모바일 브라우저는 사용자 제스처 밖의 unlock source 생성을 거부한다.
  }
}

function getPreloadedAudioSource(item: PokeLoungeAudioManifestItem): string {
  const cachedObjectUrl = audioObjectUrls.get(item.id);
  if (cachedObjectUrl) {
    return cachedObjectUrl;
  }

  const bytes = preloadedAudioBytes.get(item.id);
  if (
    !bytes ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function" ||
    typeof Blob === "undefined"
  ) {
    return item.src;
  }

  const objectUrl = URL.createObjectURL(
    new Blob([bytes], { type: item.src.endsWith(".ogg") ? "audio/ogg" : "audio/mpeg" }),
  );
  audioObjectUrls.set(item.id, objectUrl);

  return objectUrl;
}

function clearAudioObjectUrls(): void {
  if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
    for (const objectUrl of audioObjectUrls.values()) {
      URL.revokeObjectURL(objectUrl);
    }
  }
  audioObjectUrls.clear();
}

function stopHtmlAudioElement(audio: HTMLAudioElement): void {
  audio.pause();
  try {
    audio.currentTime = 0;
  } catch {
    // 메타데이터가 준비되지 않은 오디오는 재생 위치를 변경할 수 없다.
  }
}

function setHtmlAudioElementVolume(audio: HTMLAudioElement, baseVolume: number): void {
  const gain = getHtmlAudioGain(audio);

  if (gain) {
    gain.gain.value = clampVolume(baseVolume);
    audio.volume = 1;
    return;
  }

  audio.volume = resolveVolume(baseVolume, 1);
}

function getHtmlAudioGain(audio: HTMLAudioElement): GainNode | null {
  const cached = htmlAudioGains.get(audio);
  if (cached) {
    return cached;
  }

  const context = getAudioContext();
  const gain = getMasterGain(context);
  if (!context || !gain) {
    return null;
  }
  // 멈춘 컨텍스트에 연결한 요소는 소리가 나지 않는다. 요소 음량을 직접 조절할 수 있는
  // 브라우저에서는 컨텍스트가 돌 때까지 연결을 미룬다. iOS는 요소 음량이 고정이라 그대로 둔다.
  if (context.state !== "running" && !shouldPreferAppleMobileHtmlAudio()) {
    return null;
  }

  try {
    const audioGain = context.createGain();
    const sourceNode = context.createMediaElementSource(audio);
    sourceNode.connect(audioGain);
    audioGain.connect(gain);
    htmlAudioGains.set(audio, audioGain);
    htmlAudioSourceNodes.set(audio, sourceNode);

    return audioGain;
  } catch {
    return null;
  }
}

function getAudioContext(): AudioContext | null {
  if (audioContext) {
    return audioContext;
  }

  if (typeof window === "undefined") {
    return null;
  }

  const AudioContextConstructor =
    window.AudioContext ??
    (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

  if (!AudioContextConstructor) {
    return null;
  }

  audioContext = new AudioContextConstructor();

  return audioContext;
}

function shouldPreferAppleMobileHtmlAudio(): boolean {
  if (typeof navigator === "undefined") {
    return false;
  }

  const userAgent = navigator.userAgent ?? "";
  const platform = navigator.platform ?? "";

  return (
    /\b(iPad|iPhone|iPod)\b/i.test(userAgent) ||
    /\b(iPad|iPhone|iPod)\b/i.test(platform) ||
    (platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function getMasterGain(context = getAudioContext()): GainNode | null {
  if (!context) {
    return null;
  }

  if (!masterGain) {
    masterGain = context.createGain();
    masterGain.gain.value = masterVolume;
    masterGain.connect(context.destination);
  }

  return masterGain;
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) {
    return 0.5;
  }

  return Math.min(1, Math.max(0, value));
}

function resolveVolume(requestedVolume: number | undefined, defaultVolume: number): number {
  return clampVolume((requestedVolume ?? defaultVolume) * masterVolume);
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
