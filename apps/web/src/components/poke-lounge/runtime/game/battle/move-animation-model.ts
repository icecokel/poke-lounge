import type { BattlerFormChange } from "./battler-form-presentation";
import generated from "./move-animations.generated.json";
import { HIDDEN_TURN_LEAVE_AT, HIDDEN_TURN_RETURN_AT } from "./hidden-turn-presentation";
import {
  getBattleMessageDisplayMs,
  isAnnouncementCue,
  type BattleAnimationCue,
  type HiddenTurnChange,
} from "@poke-lounge/battle/battle-presentation";
export type { BattleAnimationCue } from "@poke-lounge/battle/battle-presentation";
export type EffectSide = "player" | "opponent";
export interface EffectPoint {
  x: number;
  y: number;
}
export interface AnimationBinding {
  resource: string;
  /** Native emitter callback (pret/pokeplatinum battle_particle_util.c sEmitterCallbackTable). */
  target: number;
  /** Script frame the emitter is created on. */
  at: number;
  /** Generic callback (17) target, position, axis and behavior modes. */
  generic?: number[];
  /** MoveEmitterA2B helper carrying this emitter: [func, start frame, frames, arc radius]. */
  mover?: number[];
}
/** One original helper call the renderer re-creates (Shake, MoveBattler, FadeBg, ...). */
export interface AnimationTrack {
  fn: number;
  at: number;
  frames: number;
  p: number[];
}
export interface AnimationProfile {
  emit: AnimationBinding[];
  shake: number;
  shakeCount: number;
  tint: number | null;
  slide: number[] | null;
  windup: string;
  functions: number[];
  tracks?: AnimationTrack[];
  scriptBytes: number;
  /** Length of the original script, in battle frames. */
  frames: number;
  /** Battle frame at which the defender is first hit, if the script hits it. */
  impactFrame: number | null;
}
export interface AnimationEmitter {
  frames: number[];
  count: number;
  radius: number;
  scale: number;
  aspect: number;
  delay: number;
  emitterLife: number;
  life: number;
  interval: number;
  alpha: number;
  rotation: number;
  velocity: number;
  scaleCurve: number[];
  alphaCurve: number[];
  textureStep: number;
  emission: number;
  rotate: boolean;
  gravity: boolean;
}
export const MOVE_ANIMATION_CATALOG: {
  version: number;
  frameRate: number;
  source: typeof generated.source;
  atlasSize: number;
  frames: { page: number; x: number; y: number; width: number; height: number }[];
  emitters: Record<string, AnimationEmitter>;
  moves: Record<string, AnimationProfile>;
  statuses: Record<string, AnimationProfile>;
  fallback: AnimationProfile;
} = generated;
export interface ActiveBattleEffect {
  key: number;
  cue: BattleAnimationCue;
  progress: number;
  /** Replaces the text of the cue once the animation is over: how an attack turned out. */
  resultMessage?: string;
  /** The user of Dig and the like leaves the field with this effect, or is back on it. */
  hiddenTurn?: HiddenTurnChange | null;
  /** Substitute or Transform changes a picture during this effect. */
  formChange?: BattlerFormChange | null;
}
/** Shows nothing, for a cue that is only a sentence. */
const NO_ANIMATION: AnimationProfile = {
  emit: [],
  shake: 0,
  shakeCount: 0,
  tint: null,
  slide: null,
  windup: "none",
  functions: [],
  scriptBytes: 0,
  frames: 0,
  impactFrame: null,
};
export function getMoveAnimationProfile(cue: BattleAnimationCue): AnimationProfile {
  if (isAnnouncementCue(cue)) return NO_ANIMATION;
  return (
    (cue.kind === "status"
      ? MOVE_ANIMATION_CATALOG.statuses[cue.status]
      : MOVE_ANIMATION_CATALOG.moves[cue.moveId]) ?? MOVE_ANIMATION_CATALOG.fallback
  );
}
/** One frame of the original battle animation; HeartGold runs its battles at 30 frames a second. */
export const ORIGINAL_BATTLE_FRAME_MS = 1000 / MOVE_ANIMATION_CATALOG.frameRate;
/**
 * Every move and status animation plays at 60% of its original length. All of its timings (script
 * waits, particle delays and lives, helper motions, the hit) shrink by the same factor, so the
 * animation keeps the original's proportions.
 */
export const BATTLE_ANIMATION_PLAYBACK_SCALE = 0.6;
/** One original battle frame as played here. */
export const BATTLE_ANIMATION_FRAME_MS = ORIGINAL_BATTLE_FRAME_MS * BATTLE_ANIMATION_PLAYBACK_SCALE;
/** Native particle systems hold at most this many live particles (pret/pokeplatinum particle_system.h). */
const MAX_LIVE_PARTICLES = 200;

/**
 * How long a move's animation lasts and when (as a share of that) the defender is hit, both taken
 * from the original script and played at BATTLE_ANIMATION_PLAYBACK_SCALE. Two-turn moves keep the
 * hit point their drawn approach needs.
 */
export function getBattleEffectTiming(cue: BattleAnimationCue) {
  const profile = getMoveAnimationProfile(cue);
  const durationMs = Math.max(1, profile.frames ?? 0) * BATTLE_ANIMATION_FRAME_MS;
  if (cue.kind === "move" && profile.windup !== "none" && profile.windup !== "charge")
    return { durationMs, impact: 0.52 };
  const impactMs =
    profile.impactFrame === null || profile.impactFrame === undefined
      ? durationMs * (cue.kind === "status" ? 0.1 : 0.3)
      : profile.impactFrame * BATTLE_ANIMATION_FRAME_MS;
  return { durationMs, impact: Math.min(0.95, impactMs / durationMs) };
}
/**
 * Whether a server battle goes on from "X's move!" to the cue's effectMessage. That is at 30% of the
 * animation, but no sooner than the move line's own display time: in a quarter of the animations,
 * 30% is too short to read the line. The end always counts, as the sentence has to be up while it
 * is held after the animation.
 */
export function isEffectMessageDue({ cue, progress }: ActiveBattleEffect): boolean {
  const { durationMs } = getBattleEffectTiming(cue);
  const moveLineMs = cue.kind === "move" ? getBattleMessageDisplayMs("", cue) : 0;
  return progress >= 1 || (progress >= 0.3 && progress * durationMs >= moveLineMs);
}
export function getEffectPhase(effect: ActiveBattleEffect): "windup" | "strike" | "recovery" {
  const { impact } = getBattleEffectTiming(effect.cue);
  return effect.progress < impact ? "windup" : effect.progress < 0.8 ? "strike" : "recovery";
}
const unit = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 1);
const mix = (a: number, b: number, p: number) => a + (b - a) * unit(p);
const curve = (values: number[], p: number) =>
  p < 0.5
    ? mix(values[0] ?? 1, values[1] ?? 1, p * 2)
    : mix(values[1] ?? 1, values[2] ?? 1, (p - 0.5) * 2);
const rgb555 = (color: number) =>
  `rgb(${[color & 31, (color >> 5) & 31, (color >> 10) & 31].map(c => Math.round((c * 255) / 31)).join(",")})`;
/** Original battle frames elapsed in the running effect. */
const effectFrame = (effect: ActiveBattleEffect) =>
  (unit(effect.progress) * getBattleEffectTiming(effect.cue).durationMs) /
  BATTLE_ANIMATION_FRAME_MS;

type Role = "attacker" | "defender";
/** BATTLE_ANIM_* battler masks (pret/pokeplatinum constants/battle/battle_anim.h); singles only. */
function maskHits(mask: number, role: Role) {
  if (mask & (1 << 6)) return true;
  return role === "attacker" ? Boolean(mask & (1 << 1)) : Boolean(mask & ((1 << 3) | (1 << 5)));
}
function trackRoles(track: AnimationTrack): Role[] {
  const p = track.p;
  const mask =
    track.fn === 36
      ? (p[4] ?? 0)
      : track.fn === 57
        ? (p[3] ?? 0)
        : track.fn === 51 || track.fn === 52
          ? (p[2] ?? 0)
          : track.fn === 4 || track.fn === 50
            ? 1 << 1
            : (p[0] ?? 0);
  return (["attacker", "defender"] as const).filter(role => maskHits(mask, role));
}
const angle16 = (value: number) => {
  const a = ((value % 65536) + 65536) % 65536;
  return ((a > 32768 ? a - 65536 : a) * 360) / 65536;
};
interface TrackMotion {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  alpha: number;
  rotation: number;
  tint: string | null;
  active: boolean;
}
/** Re-creates the original helper motions on one battler at `frame` original frames. */
function getTrackMotion(
  tracks: AnimationTrack[],
  role: Role,
  frame: number,
  facing: 1 | -1,
): TrackMotion {
  const m: TrackMotion = {
    x: 0,
    y: 0,
    scaleX: 1,
    scaleY: 1,
    alpha: 1,
    rotation: 0,
    tint: null,
    active: false,
  };
  for (const track of tracks) {
    if (frame < track.at || !trackRoles(track).includes(role)) continue;
    m.active = true;
    const t = frame - track.at,
      p = track.p,
      v = (i: number) => p[i] ?? 0;
    const running = t < track.frames;
    switch (track.fn) {
      case 36: {
        // Shake: flips between ±extent every max(interval, 1) frames, 4 flips per amount.
        const flip = Math.floor(t / Math.max(1, v(2)));
        if (running && flip < 4 * v(3)) {
          const sign = flip % 2 === 0 ? 1 : -1;
          m.x += v(0) * sign;
          m.y += v(1) * sign;
        }
        break;
      }
      case 57: // MoveBattler: (dx, dy), mirrored for the enemy side, over `frames`; stays there
        m.x += v(1) * facing * unit(t / Math.max(1, v(0)));
        m.y += v(2) * facing * unit(t / Math.max(1, v(0)));
        break;
      case 51:
      case 52: // MoveBattlerX
        m.x += v(1) * facing * unit(t / Math.max(1, v(0)));
        break;
      case 42: {
        // ScaleBattlerSprite: start -> end over S frames, hold (first cycle), end -> start over R.
        if (!running) break;
        const hold = v(6) >>> 16,
          scale = Math.max(1, v(7) >>> 16),
          restore = Math.max(1, v(7) & 0xffff);
        const first = scale + hold + restore + 2;
        const q = t < first ? t : (t - first) % (scale + restore + 2);
        const h = t < first ? hold : 0;
        const k = q < scale ? q / scale : q < scale + h ? 1 : 1 - (q - scale - h) / restore;
        const ref = Math.max(1, v(5));
        m.scaleX *= mix(v(1), v(2), k) / ref;
        m.scaleY *= mix(v(3), v(4), k) / ref;
        break;
      }
      case 60: {
        // RevolveBattler: oval loops of `framesPerRev` frames.
        if (!running) break;
        const a = (t / Math.max(1, v(2))) * Math.PI * 2;
        m.x += Math.sin(a) * 16 * facing;
        m.y += (Math.cos(a) - 1) * 4;
        break;
      }
      case 4: {
        // RotateMon: start -> end angle over `frames`, then back.
        if (!running) break;
        const span = Math.max(1, v(2));
        const k = t < span ? t / span : 1 - (t - span) / span;
        m.rotation += mix(angle16(v(0)), angle16(v(1)), k) * facing;
        break;
      }
      case 34: {
        // FadeBattlerSprite: toward `color` by `alpha` steps of (step + 1) frames, and back.
        if (!running) break;
        const ramp = Math.max(1, v(4) * (Math.max(0, v(1)) + 1));
        const cycle = 2 * ramp + 4;
        const q = t < cycle + v(5) ? t : (t - cycle - v(5)) % cycle;
        const holdFrames = t < cycle + v(5) ? v(5) : 0;
        const level =
          q < ramp ? q / ramp : q < ramp + holdFrames ? 1 : 1 - (q - ramp - holdFrames) / ramp;
        if (level > 0.15) m.tint = rgb555(v(3));
        break;
      }
      case 40: // HideBattler: hidden from here until shown again
        m.alpha = v(1) ? 0 : 1;
        break;
      case 50: // BlinkAttacker: visibility flips every interval + 1 frames, 2 × count times
        if (running) {
          const flips = Math.floor(t / (v(1) + 1));
          if (flips < 2 * v(0) && flips % 2 === 0) m.alpha = 0;
        }
        break;
    }
  }
  return m;
}
/** Background palette fade (FadeBg) colour and strength at the effect's current frame. */
export function getEffectBackgroundFade(
  effect: ActiveBattleEffect | null | undefined,
  reducedMotion = false,
): { color: string; alpha: number } | null {
  if (!effect || effect.progress >= 1 || effect.progress < 0) return null;
  const tracks = (getMoveAnimationProfile(effect.cue).tracks ?? []).filter(t => t.fn === 33);
  const frame = effectFrame(effect);
  let fade: { color: string; alpha: number } | null = null;
  for (const track of tracks) {
    if (frame < track.at) break;
    const [, , start = 0, end = 0, color = 0] = track.p;
    const level = mix(start, end, (frame - track.at) / Math.max(1, track.frames));
    fade = { color: rgb555(color), alpha: Math.max(0, Math.min(16, level)) / 16 };
  }
  if (fade && reducedMotion) fade.alpha *= 0.5;
  return fade && fade.alpha > 0 ? fade : null;
}
export function getEffectActorMotion(
  effect: ActiveBattleEffect | null | undefined,
  side: EffectSide,
  origin: EffectPoint,
  target: EffectPoint,
  reducedMotion = false,
) {
  const neutral = {
    x: 0,
    y: 0,
    alpha: 1,
    scale: 1,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    tint: null as string | null,
  };
  if (!effect || reducedMotion || effect.progress >= 1 || effect.progress < 0) return neutral;
  const { cue } = effect,
    p = unit(effect.progress),
    profile = getMoveAnimationProfile(cue),
    timing = getBattleEffectTiming(cue);
  const facing = side === "player" ? 1 : -1;
  const tracks = profile.tracks ?? [];
  const frame = effectFrame(effect);
  if (cue.source === side) {
    if (isAnnouncementCue(cue)) return neutral;
    if (cue.kind === "status")
      return {
        ...neutral,
        x: cue.status === "paralyzed" ? Math.sin(p * Math.PI * 18) * 1.5 : 0,
        tint:
          cue.status === "poisoned" ? "#b568c7" : cue.status === "burned" ? "#f47d4c" : "#f6de72",
      };
    const kind = profile.windup;
    if (["air", "ground", "water", "shadow"].includes(kind)) {
      const displacement = kind === "air" ? -90 : kind === "shadow" ? 0 : 25;
      if (p < HIDDEN_TURN_LEAVE_AT)
        return {
          ...neutral,
          y: displacement * unit(p / HIDDEN_TURN_LEAVE_AT),
          alpha: 1 - unit((p - 0.14) / (HIDDEN_TURN_LEAVE_AT - 0.14)),
          scale: kind === "air" ? 1 : 1 - 0.55 * unit(p / HIDDEN_TURN_LEAVE_AT),
        };
      if (p < HIDDEN_TURN_RETURN_AT) return { ...neutral, y: displacement, alpha: 0, scale: 0.45 };
      if (p < timing.impact) {
        const q = unit((p - HIDDEN_TURN_RETURN_AT) / (timing.impact - HIDDEN_TURN_RETURN_AT));
        return {
          ...neutral,
          x: (target.x - origin.x) * q * 0.82,
          y:
            (target.y - origin.y) * q +
            (kind === "air" ? -85 * (1 - q) : kind === "shadow" ? 0 : 28 * (1 - q)),
          alpha: q,
          scale: 0.55 + 0.45 * q,
        };
      }
      if (p < 0.76) {
        const q = unit((p - timing.impact) / (0.76 - timing.impact));
        return {
          ...neutral,
          x: (target.x - origin.x) * 0.82 * (1 - q),
          y: (target.y - origin.y) * (1 - q),
          alpha: 1,
        };
      }
      return neutral;
    }
    const motion = getTrackMotion(tracks, "attacker", frame, facing);
    if (kind === "charge")
      return {
        ...neutral,
        ...motion,
        scale: 1 + 0.07 * Math.sin(Math.PI * unit(p / timing.impact)),
        tint: motion.tint ?? (p < timing.impact ? "#fff5a3" : null),
      };
    if (motion.active) {
      const { active: _active, ...rest } = motion;
      return { ...neutral, ...rest };
    }
    // Native callbacks the renderer cannot re-create (sprite copies, BG tricks) keep a readable
    // actor motion instead of standing still.
    if (profile.emit.length === 0)
      return {
        ...neutral,
        scale: 1 + 0.035 * Math.sin(p * Math.PI * 2),
        rotation: Math.sin(p * Math.PI * 4) * 4,
      };
    return neutral;
  }
  if (side === cue.target && cue.kind === "move" && cue.hit) {
    const motion = getTrackMotion(tracks, "defender", frame, facing);
    if (motion.active) {
      const { active: _active, ...rest } = motion;
      return { ...neutral, ...rest };
    }
    if (cue.damage > 0 && p >= timing.impact) {
      // Scripts without a defender helper still show the hit with a short shake.
      const shakeMs = 8 * BATTLE_ANIMATION_FRAME_MS;
      const q = unit(((p - timing.impact) * timing.durationMs) / shakeMs);
      return { ...neutral, x: Math.sin(q * Math.PI * 4) * 2 * (1 - q) };
    }
  }
  return neutral;
}
export interface EffectParticle {
  id: string;
  frame: number;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  alpha: number;
  /** Covers the whole field, like Surf's wave, and is drawn below the HP panels. */
  sheet?: boolean;
}

/** One still picture that the original stretches over the whole screen. */
const isFieldSheet = (e: AnimationEmitter) => e.count === 1 && e.scale > 4 && e.aspect > 2.5;
/** Wider and taller than any battle stage, around the point between the two battlers. */
const FIELD_SHEET_SIZE = { width: 480, height: 400 };

/**
 * Where a binding's emitter sits and where its particles head, from the native emitter callback.
 * `null` destination: particles stay around the anchor.
 */
function resolveBinding(
  effect: ActiveBattleEffect,
  binding: AnimationBinding,
  origin: EffectPoint,
  target: EffectPoint,
): { from: EffectPoint; to: EffectPoint | null; reachesDefender: boolean } {
  const middle = { x: (origin.x + target.x) / 2, y: (origin.y + target.y) / 2 };
  if (effect.cue.kind === "status") return { from: origin, to: null, reachesDefender: false };
  switch (binding.target) {
    case 0:
    case 22: // No callback: the emitter stays at its resource position (stage centre).
      return { from: middle, to: null, reachesDefender: false };
    case 3:
    case 19:
    case 21:
      return { from: origin, to: null, reachesDefender: false };
    case 17: {
      const [targetMode = 0, position = 0, axis = 0, behavior = 0] = binding.generic ?? [];
      if (!binding.generic) {
        // IPKK Dig relocates its generic emitter to the attacker with native code.
        if (effect.cue.moveId === 91) return { from: origin, to: null, reachesDefender: false };
        return { from: origin, to: target, reachesDefender: true };
      }
      // Target modes 1 and 3 run defender -> attacker; the rest attacker -> defender.
      const reversed = targetMode === 1 || targetMode === 3;
      const start = reversed ? target : origin,
        end = reversed ? origin : target;
      const anchor =
        position === 0 || position === 3
          ? middle
          : position === 12
            ? origin
            : position === 13
              ? target
              : position % 2 === 1
                ? start
                : end;
      const other = anchor === start ? end : anchor === end ? start : null;
      const to = axis !== 0 || behavior !== 0 ? other : null;
      return { from: anchor, to, reachesDefender: anchor === target || to === target };
    }
    default:
      return { from: target, to: null, reachesDefender: true };
  }
}

/** Original SPL textures, colors, scale/alpha curves and frame sequences; bounded 2D projection.
 * Every emission the original makes is drawn (up to the native live-particle limit), on the
 * original schedule scaled by BATTLE_ANIMATION_PLAYBACK_SCALE.
 * Particle motion intentionally uses no battle RNG and never changes the simulation state.
 */
export function getEffectParticles(
  effect: ActiveBattleEffect,
  origin: EffectPoint,
  target: EffectPoint,
  reducedMotion = false,
): EffectParticle[] {
  const profile = getMoveAnimationProfile(effect.cue);
  const particles: EffectParticle[] = [];
  if (effect.progress >= 1) return particles;
  const now = effectFrame(effect);
  const maxParticles = reducedMotion ? 8 : MAX_LIVE_PARTICLES;
  for (const [index, binding] of profile.emit.entries()) {
    const e = MOVE_ANIMATION_CATALOG.emitters[binding.resource];
    if (!e) continue;
    const resolved = binding.mover
      ? { from: origin, to: null, reachesDefender: true }
      : resolveBinding(effect, binding, origin, target);
    const { from, to, reachesDefender } = resolved;
    // An emitter carried by MoveEmitterA2B* sits where the helper had moved it when it emitted.
    const emitterAt = (frame: number): EffectPoint => {
      const [, at = 0, frames = 1, arc = 0] = binding.mover ?? [];
      if (!binding.mover) return from;
      const q = unit((frame - at) / Math.max(1, frames));
      const missed = effect.cue.kind === "move" && !effect.cue.hit;
      return {
        x: mix(origin.x, target.x, q),
        y: mix(origin.y, target.y + (missed ? -32 : 0), q) - Math.sin(Math.PI * q) * arc * 0.4,
      };
    };
    // A missed move never reaches the defender.
    if (reachesDefender && effect.cue.kind === "move" && !effect.cue.hit && !to && !binding.mover)
      continue;
    const interval = Math.max(1, e.interval),
      emitterLife = Math.max(1, e.emitterLife),
      life = Math.max(1, e.life) + 1;
    // The emitter starts `delay` frames after it is created and emits `count` particles (carrying
    // the fraction) every `interval` frames while younger than its life (lib/spl spl_emit.c).
    const start = binding.at + e.delay + 1;
    let carry = 0;
    for (let age = 0; age < emitterLife; age += interval) {
      const total = e.count + carry,
        emitted = Math.floor(total);
      carry = total - emitted;
      const born = start + age;
      const particleAge = (now - born) / life;
      if (particleAge < 0 || particleAge >= 1) continue;
      for (let n = 0; n < emitted; n++) {
        const p = unit(particleAge),
          angle = (age * 7 + n) * 2.399 + index * 1.7 + effect.cue.moveId * 0.13;
        const radius = Math.max(2, Math.min(26, e.radius * 6 + e.velocity * p * 8));
        const base = emitterAt(born);
        let x = base.x,
          y = base.y;
        if (to) {
          const q = unit(p * 1.8);
          const missed = effect.cue.kind === "move" && !effect.cue.hit && to === target;
          x = mix(from.x, to.x, q);
          y = mix(from.y, to.y + (missed ? -32 : 0), q);
        }
        if (!reducedMotion) {
          x += Math.cos(angle) * radius * (0.2 + p);
          y += Math.sin(angle) * radius * 0.6 * (0.2 + p);
          if (effect.cue.kind === "status") y -= p * 24;
          else if (e.gravity) y += p * p * 20;
        }
        const frames = e.frames;
        const frame = frames[Math.min(frames.length - 1, Math.floor(p * frames.length))];
        if (frame === undefined) continue;
        const image = MOVE_ANIMATION_CATALOG.frames[frame];
        if (!image) continue;
        const fade =
          (e.alpha / 31) *
          Math.max(0, Math.min(1, curve(e.alphaCurve, p))) *
          Math.min(1, (1 - p) * 5);
        if (isFieldSheet(e)) {
          particles.push({
            id: `${index}:${age}:${n}`,
            frame,
            x: (origin.x + target.x) / 2,
            y: (origin.y + target.y) / 2,
            ...FIELD_SHEET_SIZE,
            alpha: reducedMotion ? fade * 0.5 : fade,
            rotation: 0,
            sheet: true,
          });
          continue;
        }
        const scale = Math.max(0.2, Math.min(2.4, e.scale * curve(e.scaleCurve, p)));
        const width = Math.max(5, Math.min(50, image.width * scale)),
          height = (width * image.height) / image.width;
        particles.push({
          id: `${index}:${age}:${n}`,
          frame,
          x,
          y,
          width,
          height,
          alpha: reducedMotion ? 0.55 : fade,
          rotation: reducedMotion
            ? 0
            : e.rotate
              ? angle * 57.3 + ((p * e.rotation) / 65536) * 360
              : 0,
        });
        if (particles.length >= maxParticles) return particles;
      }
    }
  }
  return particles;
}
