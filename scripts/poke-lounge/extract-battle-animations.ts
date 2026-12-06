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
function texture(resourceId: number, index: number, color: number): number {
  const source = resources[resourceId]?.textures[index];
  if (!source) throw new Error(`Missing texture ${resourceId}/${index}`);
  const rgba = Buffer.from(source.rgba),
    rgb = rgb555(color);
  for (let i = 0; i < rgba.length; i += 4)
    for (let c = 0; c < 3; c++) rgba[i + c] = Math.round((rgba[i + c]! * rgb[c]!) / 255);
  const key = createHash("sha256")
    .update(Buffer.from([source.width, source.height]))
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
  const { flags, texture: tex, color, textureFrames, ...rest } = e;
  emitters[key] = {
    ...rest,
    emission: flags & 15,
    rotate: Boolean(flags & (1 << 12)),
    gravity: Boolean(flags & (1 << 24)),
    frames: (textureFrames.length ? textureFrames : [tex]).map(i => texture(resourceId, i, color)),
  };
  return key;
}
/**
 * Battle animation scripts advance once per game frame, and the game runs its battle at 30 frames a
 * second (pret/pokeheartgold src/main.c waits for two vblanks per main-loop pass). This walks one
 * script the way the native interpreter does (pret/pokeplatinum src/battle_anim/battle_anim_system.c)
 * and returns when each particle starts, when the defender is first shaken, and when it ends.
 * Native helper task lengths come from pret/pokeplatinum src/battle_anim/script_funcs_3.c:
 *   36 Shake: 4 flips per amount, one flip every max(interval, 1) frames
 *   57 MoveBattler: exactly `frames` frames
 *   68 ShakeBg: as Shake
 *   33 FadeBg: one palette step per (delay + 1) frames from start to end value
 *   34 FadeBattlerSprite: fade in and out over `alpha` steps of max(step, 1) frames, hold, repeated
 * Other helper tasks are treated as instant; their length is not known.
 */
function walkScript(commands: AnimCommand[]) {
  const byWord = new Map(commands.map((c, index) => [c.word, index]));
  const slots = new Map<number, number>();
  const emits: { resource: string; target: number; at: number }[] = [];
  const functions: number[] = [];
  let shake = 0,
    shakeCount = 0,
    tint: number | null = null,
    slide: number[] | null = null;
  let time = 0,
    tasksEnd = 0,
    particlesEnd = 0,
    impact: number | null = null;
  const calls: number[] = [];
  const loops: { start: number; left: number }[] = [];
  const jump = (c: AnimCommand, arg: number) => byWord.get(c.word + 1 + arg + c.args[arg]!);
  let pc = 0,
    steps = 0;
  while (pc < commands.length && steps++ < 4000) {
    const c = commands[pc]!;
    let next = pc + 1;
    switch (c.op) {
      case 0:
        time += Math.max(0, c.args[0]!) + 1;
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
      // Branches: take the first target (the attacker on the player's side, no weather, no contest).
      case 13:
      case 64:
      case 70:
        next = jump(c, c.op === 64 ? 1 : 0) ?? next;
        break;
      case 4:
        next = commands.length;
        break;
      case 45: {
        const func = c.args[0]!,
          p = c.args.slice(2);
        functions.push(func);
        let length = 0;
        if (func === 36 || func === 68)
          length = Math.max(1, p[3] ?? 1) * 4 * Math.max(1, p[2] ?? 1);
        else if (func === 57) length = Math.max(0, p[0] ?? 0);
        else if (func === 33)
          length = (Math.abs((p[3] ?? 0) - (p[2] ?? 0)) + 1) * (Math.max(0, p[1] ?? 0) + 1);
        else if (func === 34)
          length =
            (2 * Math.max(1, p[4] ?? 1) * Math.max(1, p[1] ?? 1) + Math.max(0, p[5] ?? 0)) *
            Math.max(1, p[2] ?? 1);
        tasksEnd = Math.max(tasksEnd, time + length);
        if (func === 36 && p.length >= 5 && [264, 272, 288].includes(p[4]!)) {
          shake = Math.max(shake, Math.abs(p[0]!));
          shakeCount = Math.max(shakeCount, Math.abs(p[3]!));
          impact ??= time;
        }
        if (func === 34 && p.length >= 4) tint ??= p[3]!;
        if (func === 57 && !slide && p.length >= 3) slide = [p[1]!, p[2]!];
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
        const resource = addEmitter(resourceId, c.args[1]!);
        if (!resource) break;
        const e = emitters[resource] as { delay: number; emitterLife: number; life: number };
        particlesEnd = Math.max(particlesEnd, time + e.delay + Math.max(1, e.emitterLife) + e.life);
        if (!emits.some(x => x.resource === resource && x.target === target && x.at === time))
          emits.push({ resource, target, at: time });
        break;
      }
      case 50:
        time = Math.max(time, particlesEnd);
        break;
      case 51:
        slots.set(c.args[0]!, c.args[1]!);
        break;
    }
    pc = next;
  }
  const frames = Math.max(time, tasksEnd, particlesEnd, 1);
  // Without a shake, the defender is reached when the first particle lands on it.
  impact ??= emits.find(e => e.target === 4 || e.target === 20)?.at ?? null;
  return { emits, functions, shake, shakeCount, tint, slide, frames, impact };
}

function profile(commands: AnimCommand[], id: number, commonAnimation = false) {
  const walk = walkScript(commands);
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
    emit: walk.emits.slice(0, 24),
    shake: Math.min(walk.shake, 12),
    shakeCount: Math.min(walk.shakeCount, 8),
    tint: walk.tint,
    slide: walk.slide,
    windup: commonAnimation ? "none" : windup,
    functions: [...new Set(walk.functions)],
    /** Script length and first hit, in 30 Hz battle frames. */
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
