import { ROM_SHA1 } from "./rom-constants";
/**
 * Extracts move-specific particle bindings and artwork from a locally supplied IPKK ROM.
 * Usage: ./apps/web/node_modules/.bin/tsx scripts/poke-lounge/extract-battle-animations.ts [rom.nds]
 * References (format descriptions only; no fetched scripts are redistributed):
 * - BluRosie/hg-engine armips/include/animscriptcmd.s
 * - pret/pokeplatinum lib/spl/include/{spl_resource,spl_texture}.h
 * Script sequencing, native callbacks and 3D projection are adapted by the web renderer;
 * this is NOT a Nintendo DS emulator or a claim of pixel-identical native callbacks.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AnimationRom,
  readNarc,
  readAnimationCommands,
  readSpa,
  encodePng,
  rgb555,
  tileSpaTexture,
  type AnimCommand,
  type SpaEmitter,
} from "./nds-animation-data";

process.chdir(fileURLToPath(new URL("../../", import.meta.url)));

const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));
const rom = new AnimationRom(
  readFileSync(process.argv[2] ?? resolve(repositoryRoot, "data/roms/포켓몬스터 하트골드(K).nds")),
);
if (rom.sha1 !== ROM_SHA1)
  throw new Error("Unverified ROM revision; check archive layouts before adding another hash");
const moveBytes = readNarc(rom.file("a/0/1/0")),
  commonBytes = readNarc(rom.file("a/0/6/1"));
const moves = moveBytes.map(readAnimationCommands),
  common = commonBytes.map(readAnimationCommands);
const resources = readNarc(rom.file("a/0/2/9")).map(readSpa);
if (moves.length !== 501 || common.length !== 50 || resources.length !== 486)
  throw new Error("Archive count mismatch");
const pngs: { width: number; height: number; rgba: Buffer }[] = [];
const textureIds = new Map<string, number>();
const emitters: Record<string, unknown> = {};
function texture(
  resourceId: number,
  index: number,
  color: number,
  tiles: SpaEmitter["tiles"],
): number {
  const texture = resources[resourceId]?.textures[index];
  if (!texture) throw new Error(`Missing texture ${resourceId}/${index}`);
  const source = tileSpaTexture(texture, tiles);
  const rgba = Buffer.from(source.rgba),
    rgb = rgb555(color);
  for (let i = 0; i < rgba.length; i += 4)
    for (let c = 0; c < 3; c++) rgba[i + c] = Math.round((rgba[i + c]! * rgb[c]!) / 255);
  const key = createHash("sha256")
    .update(`${source.width}x${source.height}:`)
    .update(rgba)
    .digest("hex");
  const existing = textureIds.get(key);
  if (existing !== undefined) return existing;
  const id = pngs.length;
  pngs.push({ ...source, rgba });
  textureIds.set(key, id);
  return id;
}
function addEmitter(resourceId: number, index: number): string | null {
  const e = resources[resourceId]?.emitters[index];
  if (!e) return null;
  const key = `${resourceId}:${index}`;
  if (emitters[key]) return key;
  const { flags, texture: tex, tiles, color, textureFrames, ...rest } = e;
  emitters[key] = {
    ...rest,
    emission: flags & 15,
    rotate: Boolean(flags & (1 << 12)),
    gravity: Boolean(flags & (1 << 24)),
    frames: (textureFrames.length ? textureFrames : [tex]).map(i =>
      texture(resourceId, i, color, tiles),
    ),
  };
  return key;
}
type Certainty = "exact" | "estimate" | "unknown";
interface HelperLength {
  frames: number;
  certainty: Certainty;
}
/**
 * Frames from a CallFunc until its counted anim task ends (activeAnimTasks back to 0), read from
 * the pret/pokeplatinum src/battle_anim helpers that HeartGold shares (script_func_tables.c order; params in macro order,
 * asm/macros/btlanimfunc.inc). "estimate" means the count rides on palette/sprite fade task order
 * (about ±1 frame), a NANR cell animation, random numbers or the attacker's side.
 * Helpers that start no counted task return 0.
 */
function helperLength(func: number, p: number[]): HelperLength {
  const v = (i: number) => p[i] ?? 0;
  const hi = (i: number) => v(i) >>> 16,
    lo = (i: number) => v(i) & 0xffff;
  const exact = (frames: number): HelperLength => ({ frames, certainty: "exact" });
  const estimate = (frames: number): HelperLength => ({ frames, certainty: "estimate" });
  const fixed: Record<number, HelperLength> = {
    1: exact(2), // AnimExample
    6: exact(41), // BulkUp
    7: exact(89), // DoubleTeam
    8: exact(15), // QuickAttack
    9: exact(58), // DrillPeck
    11: exact(14), // Confusion
    12: estimate(68), // AcidArmor
    13: estimate(33), // Growth
    14: exact(31), // Meditate
    15: exact(27), // Teleport
    16: estimate(43), // Flash
    17: exact(52), // NightShadeAttacker
    18: estimate(35), // NightShadeDefender
    19: exact(66), // Splash
    20: estimate(85), // Spite
    22: exact(71), // Minimize
    23: estimate(84), // FaintAttack
    24: estimate(179), // Earthquake
    25: exact(34), // PlayfulHops
    26: exact(22), // Nightmare
    28: exact(43), // Magnitude
    29: exact(33), // Return
    30: exact(90), // VitalThrow
    31: exact(42), // Swagger
    32: estimate(51), // Memento
    37: exact(55), // Extrasensory
    41: estimate(28), // FakeOutCurtain
    43: exact(10), // FakeOut
    47: exact(38), // MegahornAttacker
    48: exact(29), // MegahornDefender
    49: exact(32), // Surf
    55: estimate(155), // Camouflage
    56: exact(1), // Superpower
    58: exact(11), // Mimic
    59: exact(22), // ShadowPunch
    70: estimate(37), // RolePlay
    71: exact(49), // Snatch
    79: exact(158), // Sketch
    82: exact(37), // StatChangeHeal
    83: exact(37), // StatChangeMetal
  };
  if (fixed[func]) return fixed[func];
  // Surf/Muddy Water wave scroll, for an attacker on the player's side (the walked branch).
  const scrollSteps = () => Math.ceil((512 - (v(2) + 84)) / Math.max(1, Math.abs(v(4)))) + 1;
  switch (func) {
    case 0:
    case 2: // SoundExample: a 2-frame sound task, not an anim task
    case 3:
    case 40: // HideBattler
    case 62: // MoveBattlerToDefaultPos
    case 74: // SetBgGrayscale
      return exact(0);
    case 4: // RotateMon: there and back over `frames` each
      return exact(2 * v(2) + 3);
    case 5: // Strength: shrink, three red blinks, grow, snap back
      return estimate(v(2) + v(3) + 73);
    case 10: // Submission: revolutions × frames per revolution
      return exact(v(0) * v(1) + 1);
    case 27: // Flail: attacker swings, or a defender shake
      return exact(v(0) === 0 ? 33 : v(4) <= 0 ? 3 : 4 + (4 * v(4) - 1) * Math.max(1, v(3)));
    case 33: {
      // FadeBg: palette steps of 2 from start to end alpha, one per (delay + 1) frames
      const steps = Math.ceil(Math.abs(v(3) - v(2)) / 2);
      return estimate(steps === 0 ? 1 : (steps - 1) * (Math.max(0, v(1)) + 1) + 2);
    }
    case 34: // FadeBattlerSprite: `repeat` fades in and out of `alpha` steps, hold once
      return estimate(Math.max(1, v(2)) * (4 + 2 * v(4) * (Math.max(0, v(1)) + 1)) + v(5) + 1);
    case 35: // ScalePokemonSprite
      return exact(Math.max(1, lo(5)) * (hi(6) + lo(6) + 3) + 1);
    case 36: // Shake: 4 flips per amount, one flip every max(interval, 1) frames
      return exact(v(3) >= 1 ? 4 + (4 * v(3) - 1) * Math.max(1, v(2)) : 3);
    case 38: // AlphaFadePokemonSprite
      return exact(v(5) + 1);
    case 42: // ScaleBattlerSprite: cycles of scale + restore, hold on the first cycle only
      return exact(Math.max(1, lo(6)) * (Math.max(1, hi(7)) + Math.max(1, lo(7)) + 2) + hi(6));
    case 44: // ScrollCustomBg (Surf)
      return estimate(Math.max(scrollSteps() + 1, 13) + 13);
    case 45: // MuddyWater
      return estimate(Math.max(scrollSteps() + 1, 8) + 9);
    case 50: // BlinkAttacker
      return exact((2 * v(0) + 1) * (v(1) + 1));
    case 51: // MoveBattlerX
      return exact(v(0) + 3);
    case 52: // MoveBattlerX2 (first step runs inside the call)
    case 57: // MoveBattler (first step runs inside the call)
      return exact(v(0) + 1);
    case 53: // ShakeAndScaleAttacker
      return exact(v(2) + v(3) + v(4) + 5);
    case 60: // RevolveBattler: revolutions × frames per revolution
      return exact(v(1) * v(2) + 1);
    case 61: // MoveBattlerOffScreen
      return exact(v(1) + 2);
    case 63: // FadePokemonSprite
      return v(2) === 0
        ? { frames: 1, certainty: v(3) === v(4) ? "exact" : "unknown" }
        : exact(Math.max(1, v(1)) * Math.ceil(Math.abs(v(4) - v(3)) / Math.abs(v(2))) + 1);
    // Emitter movers keep running until the emitter's oldest particle dies; that tail is covered
    // by the emitter's own end, so only the motion is counted here.
    case 65: // MoveEmitterA2BLinear
      return estimate(v(3) + v(4) - hi(7) + 1);
    case 66: // MoveEmitterA2BParabolic (start delay is read but ignored)
      return estimate(v(4) - hi(7) + 1);
    case 67: // BattlerPartialDraw: depends on the species' sprite height; a full 80 px sprite
      return estimate((Math.floor(80 / Math.max(1, Math.abs(v(3)))) + 1) * Math.max(1, v(4)) + 1);
    case 68: // ShakeBg: (cycles + 1) shakes of 4 flips per amount
      return exact(
        v(3) === 0 ? v(4) + 2 : (v(4) + 1) * ((4 * v(3) - 1) * Math.max(1, v(2)) + 2) + 1,
      );
    case 69: // PixelatePokemonSprite
      return v(1) > 0
        ? exact(Math.ceil((15 - v(2)) / v(1)))
        : v(1) < 0
          ? exact(Math.ceil(v(2) / -v(1)))
          : { frames: 0, certainty: "unknown" };
    case 72: // RevolveEmitter
      return estimate(v(7));
    case 73: // MoveEmitterViewportTop
      return estimate(v(4) + v(3) - hi(5) + 1);
    case 75: // SetPokemonSpritePriority: no task for a missing partner in a single battle
      return exact(v(4) === 2 || v(4) === 3 ? 0 : Math.max(1, v(1)));
    case 76: // ScrollSwitchedBg
      return exact(Math.max(1, v(0)) + 1);
    case 77: // MoveBattlerOnOrOffScreen
      return exact(v(2) + 2);
    case 78: // RenderPokemonSprites: 0 means the default 3 frames
      return exact(v(0) === 0 ? 3 : v(0));
  }
  return { frames: 0, certainty: "unknown" };
}
/** Same, for AddSpriteWithFunc sprite functions (sBattleAnimSpriteFuncs order). */
function spriteLength(func: number, p: number[]): HelperLength {
  const exact = (frames: number): HelperLength => ({ frames, certainty: "exact" });
  const estimate = (frames: number): HelperLength => ({ frames, certainty: "estimate" });
  const table: Record<number, HelperLength> = {
    1: exact(117), // StringShot
    2: estimate(207), // Kinesis (Platinum NANR)
    3: exact(119), // Trick
    4: exact(49), // Metronome
    5: exact(59), // Constrict
    6: exact(41), // Bonemerang
    7: estimate(44), // ScaryFace
    8: estimate(107), // Foresight
    9: estimate(85), // LockOn
    10: exact(24), // Swagger
    11: estimate(123), // MeanLook (Platinum NANR)
    12: estimate(91), // Torment (Platinum NANR)
    13: estimate(98), // BatonPass (Platinum NANR)
    15: exact(53), // Grudge
    17: exact((p[2] ?? 0) + 1), // IcicleSpear
    18: estimate(57), // FakeOut (Platinum NANR)
    19: exact(61), // Taunt
    20: exact(57), // HelpingHand
    21: estimate(54), // Assist (random, 39-57)
    22: exact(40), // MetalClaw
    23: exact(124), // Ingrain
    24: exact(156), // FrenzyPlant
    25: estimate(92), // OffsetAndAnimate (Platinum NANR)
    26: exact(73), // FollowMe
  };
  return table[func] ?? { frames: 0, certainty: "unknown" };
}
/** Original helper calls the web renderer re-creates; frames are when they start and how long. */
const RENDERED_HELPERS = new Set([4, 33, 34, 36, 40, 42, 50, 51, 52, 57, 60]);
/**
 * Battle animation scripts advance once per game frame, and the game runs its battle at 30 frames a
 * second (pret/pokeheartgold src/main.c waits for two vblanks per main-loop pass). This walks one
 * script the way the native interpreter does (pret/pokeplatinum src/battle_anim/battle_anim_system.c) and returns when
 * each particle starts, when the defender is first shaken, and when the script's End returns —
 * End waits for every emitter, counted anim task and sound task (battle_anim_system.c:1005).
 *   Delay n: the next command runs n + 2 frames later (WaitForDelay needs a frame to hand back)
 *   LoadParticleSystem: a 2-frame delay, so 4 frames
 *   waits (anim tasks, emitters, background switch): poll once a frame
 *   emitter: starts after `delay` frames, emits every `interval` frames while younger than
 *     `emitterLife`, each particle lives `life` + 1 frames; it ends when it is past its life and
 *     has no particles (lib/spl/src/spl_manager.c EMITTER_SHOULD_TERMINATE)
 *   looped / delayed sound effect tasks: the last play; panned sound tasks end with the sound
 *     effect itself, whose length is not known, so they are not counted. Cries are not counted.
 *   End: one extra frame, then waits as above (plus up to 90 frames for sound effects, not known)
 */
function walkScript(commands: AnimCommand[]) {
  const byWord = new Map(commands.map((c, index) => [c.word, index]));
  const slots = new Map<number, number>();
  const emits: {
    resource: string;
    target: number;
    at: number;
    generic?: number[];
    mover?: number[];
  }[] = [];
  /** Emitter slots (context->emitters[]) that helper functions address by index. */
  const emitterSlots = new Map<number, (typeof emits)[number]>();
  let lastGeneric: (typeof emits)[number] | null = null;
  const functions: number[] = [];
  const tracks: { fn: number; at: number; frames: number; p: number[] }[] = [];
  const vars = Array<number>(10).fill(0);
  /** Which part of the script set the final length, and whether every length in it is known. */
  const causes = new Map<string, number>();
  const uncertain = new Set<string>();
  let shake = 0,
    shakeCount = 0,
    tint: number | null = null,
    slide: number[] | null = null;
  let time = 0,
    tasksEnd = 0,
    particlesEnd = 0,
    soundEnd = 0,
    bgEnd = 0,
    bgPartial = 0,
    impact: number | null = null;
  const task = (end: number, cause: string) => {
    if (end > tasksEnd) tasksEnd = end;
    causes.set(cause, Math.max(causes.get(cause) ?? 0, end));
  };
  const calls: number[] = [];
  const loops: { start: number; left: number }[] = [];
  const jump = (c: AnimCommand, arg: number) => byWord.get(c.word + 1 + arg + c.args[arg]!);
  // Background switch lengths (battle_anim_system.c BattleBgSwitch_*): blend steps alpha by 2 a
  // frame; a fade runs two 16-step palette fades (about 9 frames each).
  const bgSwitchLength = (param: number, restore: boolean) => {
    const mode = param & 0xffff;
    if (mode === 2) return { full: 1, partial: 1 };
    if (mode === 1) return { full: 20, partial: 10 };
    const blend = vars[5];
    const steps = blend === 1 ? 12 : blend === 2 ? 11 : 15;
    const full = (restore ? 4 : 2) + steps;
    return { full, partial: full };
  };
  let pc = 0,
    steps = 0;
  while (pc < commands.length && steps++ < 4000) {
    const c = commands[pc]!;
    let next = pc + 1;
    switch (c.op) {
      case 0:
        time += Math.max(0, c.args[0]!) + 2;
        break;
      case 1:
        time = Math.max(time, tasksEnd);
        break;
      case 2:
        loops.push({ start: next, left: Math.max(1, c.args[0]!) });
        break;
      case 3: {
        const loop = loops.at(-1);
        if (loop && --loop.left > 0) next = loop.start;
        else loops.pop();
        break;
      }
      case 10:
        calls.push(next);
        next = jump(c, 0) ?? next;
        break;
      case 11:
        next = calls.pop() ?? commands.length;
        break;
      case 12:
        if (c.args[0]! >= 0 && c.args[0]! < vars.length) vars[c.args[0]!] = c.args[1]!;
        break;
      // Branches: take the first target (the attacker on the player's side, no weather, no contest).
      case 13:
      case 64:
      case 70:
        next = jump(c, c.op === 64 ? 1 : 0) ?? next;
        break;
      case 16:
      case 18: {
        const length = bgSwitchLength(c.args[1]!, c.op === 18);
        bgEnd = time + length.full;
        bgPartial = time + length.partial;
        if ((c.args[1]! & 0xffff) === 1) uncertain.add("background fade");
        break;
      }
      case 19:
        time = Math.max(time, bgPartial);
        break;
      case 20:
        if (bgEnd > time) causes.set("background switch", bgEnd);
        time = Math.max(time, bgEnd);
        break;
      case 24:
      case 35:
      case 36:
        uncertain.add("panned sound");
        break;
      case 25: {
        const end = time + 1 + (Math.max(1, c.args[3]! & 0xff) - 1) * ((c.args[2]! & 0xff) + 1);
        soundEnd = Math.max(soundEnd, end);
        causes.set("looped sound", Math.max(causes.get("looped sound") ?? 0, end));
        break;
      }
      case 26: {
        const end = time + (c.args[2]! & 0xff) + 1;
        soundEnd = Math.max(soundEnd, end);
        causes.set("delayed sound", Math.max(causes.get("delayed sound") ?? 0, end));
        break;
      }
      case 65:
      case 66:
        uncertain.add("cry");
        break;
      case 4:
        time += 1;
        next = commands.length;
        break;
      case 45: {
        const func = c.args[0]!,
          p = c.args.slice(2);
        functions.push(func);
        const length = helperLength(func, p);
        if (length.certainty !== "exact") uncertain.add(`func ${func}`);
        task(time + length.frames, `func ${func}`);
        if (RENDERED_HELPERS.has(func) && length.frames > 0)
          tracks.push({ fn: func, at: time, frames: length.frames, p });
        else if (func === 40) tracks.push({ fn: func, at: time, frames: 0, p });
        // Emitter movers carry an emitter from the attacker to the defender:
        // [func, start frame, frames, arc radius] (script_funcs_3.c MoveEmitterA2B*).
        const moved = func === 65 || func === 66 ? emitterSlots.get(p[0] ?? 0) : undefined;
        if (moved && !moved.mover)
          moved.mover = [
            func,
            time + (func === 65 ? Math.max(0, p[3] ?? 0) : 0),
            Math.max(1, p[4] ?? 1),
            func === 66 ? (p[5] ?? 0) : 0,
          ];
        if (func === 36 && p.length >= 5 && [264, 288].includes(p[4]!)) {
          shake = Math.max(shake, Math.abs(p[0]!));
          shakeCount = Math.max(shakeCount, Math.abs(p[3]!));
          impact ??= time;
        }
        if (func === 34 && p.length >= 4) tint ??= p[3]!;
        if (func === 57 && !slide && p.length >= 3) slide = [p[1]!, p[2]!];
        break;
      }
      case 78: {
        const func = c.args[1]!,
          p = c.args.slice(9);
        functions.push(1000 + func);
        const length = spriteLength(func, p);
        if (length.certainty !== "exact") uncertain.add(`sprite ${func}`);
        task(time + length.frames, `sprite ${func}`);
        break;
      }
      case 46:
      case 47:
      case 48:
      case 49: {
        const resourceId = slots.get(c.args[0]!);
        if (resourceId === undefined) break;
        // Six-direction emitter tables: use the P>E definition; the renderer mirrors coordinates for E>P.
        const target = c.args.at(-1)!;
        // CreateEmitterEx names its slot first: (system, slot, resource, callback).
        const index = c.op === 47 ? c.args[2]! : c.args[1]!;
        const slot = c.op === 47 ? c.args[1]! : 0;
        const resource = addEmitter(resourceId, index);
        if (!resource) break;
        const e = resources[resourceId]!.emitters[index]!;
        const life = Math.max(1, e.emitterLife),
          interval = Math.max(1, e.interval);
        const lastEmission = Math.floor((life - 1) / interval) * interval;
        const end = time + e.delay + 1 + Math.max(life, lastEmission + e.life + 1);
        // Emitters that do not maintain themselves only end when the script frees them.
        if (!(e.flags & (1 << 14))) uncertain.add("emitter without self-termination");
        if (end > particlesEnd) particlesEnd = end;
        causes.set("emitter", Math.max(causes.get("emitter") ?? 0, end));
        const existing = emits.find(
          x => x.resource === resource && x.target === target && x.at === time,
        );
        const binding = existing ?? { resource, target, at: time };
        if (!existing) emits.push(binding);
        emitterSlots.set(slot, binding);
        // Callback 17 (generic) reads its target, position, axis and behavior modes from the
        // SetExtraParams that follows (pret/pokeplatinum generic_emitter_callback.c).
        lastGeneric = target === 17 ? binding : null;
        break;
      }
      case 55:
        if (lastGeneric && c.args[0] === 6 && !lastGeneric.generic)
          lastGeneric.generic = c.args.slice(2, 6);
        lastGeneric = null;
        break;
      case 50:
        time = Math.max(time, particlesEnd);
        break;
      case 51:
        slots.set(c.args[0]!, c.args[1]!);
        time += 4;
        break;
    }
    pc = next;
  }
  const frames = Math.max(time, tasksEnd, particlesEnd, soundEnd, 1);
  // Without a shake, the defender is reached when the first particle lands on it.
  impact ??= emits.find(e => e.target === 4 || e.target === 20)?.at ?? null;
  const longest = [...causes].sort((a, b) => b[1] - a[1])[0];
  return {
    emits,
    functions,
    tracks,
    shake,
    shakeCount,
    tint,
    slide,
    frames,
    impact,
    audit: {
      scriptFrames: time,
      longest: longest && longest[1] >= frames ? longest[0] : "script",
      uncertain: [...uncertain],
    },
  };
}

const audit: Record<string, unknown> = {};
function profile(commands: AnimCommand[], id: number, commonAnimation = false) {
  const walk = walkScript(commands);
  if (!commonAnimation) audit[id] = { frames: walk.frames, impact: walk.impact, ...walk.audit };
  const windup = [19, 91, 291, 340, 467].includes(id)
    ? id === 19 || id === 340
      ? "air"
      : id === 91
        ? "ground"
        : id === 291
          ? "water"
          : "shadow"
    : [13, 76, 130, 143, 553].includes(id)
      ? "charge"
      : "none";
  return {
    emit: walk.emits,
    shake: Math.min(walk.shake, 12),
    shakeCount: Math.min(walk.shakeCount, 8),
    tint: walk.tint,
    slide: walk.slide,
    windup: commonAnimation ? "none" : windup,
    functions: [...new Set(walk.functions)],
    /** Original helper calls the renderer re-creates (Shake, MoveBattler, FadeBg, ...). */
    tracks: walk.tracks,
    /** Script length (End returns) and first hit, in 30 Hz battle frames. */
    frames: walk.frames,
    impactFrame: walk.impact,
    scriptBytes: (commands.at(-1)?.word ?? 0) * 4 + 4,
  };
}
const moveProfiles = Object.fromEntries(
  moves.slice(1, 471).map((commands, index) => [index + 1, profile(commands, index + 1)]),
);
// IPKK common archive indexes verified against particle IDs and native tint commands:
// 2: SPA27 emitter7 purple; 3: SPA27 emitter2 red; 5: SPA115 emitter1 black/yellow.
const statusProfiles = Object.fromEntries(
  Object.entries({ poisoned: 2, burned: 3, paralyzed: 5 }).map(([status, index]) => [
    status,
    { ...profile(common[index]!, index, true), scriptIndex: index },
  ]),
);
// Safe missing-asset fallback also uses the ROM's common impact texture, not an unrelated move's effect.
const fallback = profile(moves[33]!, 33);
const ATLAS = 1024;
let page = 0,
  x = 1,
  y = 1,
  rowHeight = 0;
const pages: Buffer[] = [Buffer.alloc(ATLAS * ATLAS * 4)];
const frames = pngs.map(png => {
  // Wrapping to a new row or page cannot make room for a texture larger than a whole page.
  if (png.width + 2 > ATLAS || png.height + 2 > ATLAS)
    throw new Error(`Effect texture ${png.width}x${png.height} does not fit in a ${ATLAS} px page`);
  if (x + png.width + 1 > ATLAS) {
    x = 1;
    y += rowHeight + 2;
    rowHeight = 0;
  }
  if (y + png.height + 1 > ATLAS) {
    page++;
    pages.push(Buffer.alloc(ATLAS * ATLAS * 4));
    x = 1;
    y = 1;
    rowHeight = 0;
  }
  for (let row = 0; row < png.height; row++)
    png.rgba.copy(
      pages[page]!,
      ((y + row) * ATLAS + x) * 4,
      row * png.width * 4,
      (row + 1) * png.width * 4,
    );
  const result = { page, x, y, width: png.width, height: png.height };
  x += png.width + 2;
  rowHeight = Math.max(rowHeight, png.height);
  return result;
});
const dest = resolve(repositoryRoot, "apps/web/public/assets/poke-lounge/battle-effects");
mkdirSync(dest, { recursive: true });
pages.forEach((bytes, index) =>
  writeFileSync(`${dest}/particles-${index}.png`, encodePng(ATLAS, ATLAS, bytes)),
);
const catalog = {
  version: 2,
  /** Battle animation frames per second in the original game. */
  frameRate: 30,
  source: {
    gameCode: "IPKK",
    sha1: rom.sha1,
    moveArchive: "a/0/1/0",
    particleArchive: "a/0/2/9",
    statusArchive: "a/0/6/1",
    parsedScripts: moves.length + common.length,
    moveCount: 470,
    particleResources: resources.length,
  },
  atlasSize: ATLAS,
  frames,
  emitters,
  moves: moveProfiles,
  statuses: statusProfiles,
  fallback,
};
writeFileSync(
  resolve(
    repositoryRoot,
    "apps/web/src/components/poke-lounge/runtime/game/battle/move-animations.generated.json",
  ),
  JSON.stringify(catalog) + "\n",
);
console.log(
  JSON.stringify(
    {
      ...catalog.source,
      atlasPages: pages.length,
      uniqueTextures: frames.length,
      usedEmitters: Object.keys(emitters).length,
      movesWithEmitters: Object.values(moveProfiles).filter(p => p.emit.length > 0).length,
    },
    null,
    2,
  ),
);
// ANIM_AUDIT=<file> also writes each move's length, what set it and which parts are estimates.
if (process.env.ANIM_AUDIT) writeFileSync(process.env.ANIM_AUDIT, JSON.stringify(audit));
