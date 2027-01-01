export { BATTLE_MESSAGE_AUTO_ADVANCE_MS } from "./timing";
import {
  ACTION_FAILURE_MESSAGE,
  BLACKOUT_MESSAGE_ENDINGS,
  CAPTURE_FAILURE_MESSAGES,
  HIDDEN_TARGET_BALL_MESSAGE,
  NO_PP_MESSAGE,
  RUN_FAILURE_MESSAGE,
  SWITCH_FAILURE_MESSAGE,
  TRAINER_BATTLE_BALL_MESSAGES,
  TRAINER_BATTLE_RUN_MESSAGE,
} from "./adventure/battle/battle-texts";
import { withTopicParticle } from "./battle-message-text";
import { GEN4_STATUSES, type Gen4ActionRequest, type Gen4Status } from "./gen4/types";
import { isRecord } from "./shared/is-record";

/**
 * How long each kind of battle message stays up, counted from the end of its animation.
 * The values lie midway between the former flat 300 ms and HeartGold at its fastest text speed.
 * They live here and not in timing.ts because that file is part of the league engine
 * fingerprint: changing it would void running challenges. The flat
 * BATTLE_MESSAGE_AUTO_ADVANCE_MS stays there, and its public path here, though nothing in this
 * repository reads it any more. This file, battle-logic.ts and ai-world.ts are not in the
 * fingerprint; CI compares every file that is (`pnpm check:engine-version-lock`).
 */
const BATTLE_MESSAGE_DISPLAY_MS = {
  move: 300,
  critical: 500,
  effectiveness: 500,
  noEffect: 600,
  condition: 600,
  faint: 1_350,
  experience: 1_250,
  level: 1_650,
  // Not in timing.ts: the league engine fingerprint locks that file.
  capture: 1_350,
  captureFailure: 1_250,
  refusal: 1_250,
  escape: 1_350,
  blackout: 1_350,
  plain: 500,
  // Never shown, so it adds no time for a player or an AI trainer; animations still finish first.
  silent: 0,
} as const;
type BattleMessageKind = keyof typeof BATTLE_MESSAGE_DISPLAY_MS;

/** While an animation holds a message back, its end is looked for this often. */
export const BATTLE_MESSAGE_ANIMATION_POLL_MS = 50;

/** Must equal the sentence the locked gen4/engine.ts queues: the message queue is searched for it. */
export function formatBattleFaintMessage(pokemonName: string): string {
  return `${withTopicParticle(pokemonName)} 쓰러졌다!`;
}

/** The names gen4/engine.ts gives the statuses in its sentences; its own table is not exported. */
const STATUS_MESSAGE_NAMES: Partial<Record<Gen4Status, string>> = {
  poisoned: "독",
  badlyPoisoned: "맹독",
  burned: "화상",
  paralyzed: "마비",
  asleep: "잠듦",
  frozen: "얼음",
};
const STATUS_CURE_ENDING = "의 상태이상이 회복되었다!";
/** Follows the name and its particle; the engine writes it instead of the cure sentence for sleep. */
const WAKE_UP_ENDING = " 눈을 떴다!";
const STATUS_MESSAGE = new RegExp(
  `(?:${Object.values(STATUS_MESSAGE_NAMES).join("|")}) 상태가 되었다!|${STATUS_CURE_ENDING}|${WAKE_UP_ENDING}`,
);

/**
 * The sentence for a status that has just started, or null for any other state. It must equal the
 * one the locked gen4/engine.ts writes, or a status is announced twice.
 */
export function formatStatusStartMessage(pokemonName: string, status: Gen4Status): string | null {
  const name = STATUS_MESSAGE_NAMES[status];
  return name ? `${withTopicParticle(pokemonName)} ${name} 상태가 되었다!` : null;
}

/**
 * The status a battle sentence gives this Pokémon, or null when it says nothing about it.
 * Battles store the Korean sentence and only translate it for display. A sentence missed here only
 * shifts the icon: late in a local battle (next animation or end of the turn), early in a server
 * battle (with the hit instead of the sentence).
 */
export function getAnnouncedStatus(message: string, pokemonName: string): Gen4Status | null {
  if (
    message === `${pokemonName}${STATUS_CURE_ENDING}` ||
    message === `${withTopicParticle(pokemonName)}${WAKE_UP_ENDING}`
  )
    return "normal";
  return (
    GEN4_STATUSES.find(status => formatStatusStartMessage(pokemonName, status) === message) ?? null
  );
}

/** Server battles join the sentences of one cue, so the text is searched, not compared. */
export function hasStatusMessage(effectMessage: string | undefined): boolean {
  return effectMessage !== undefined && STATUS_MESSAGE.test(effectMessage);
}

/**
 * HeartGold's effect codes of the attacks that can burn, freeze, paralyze or poison. An effect chance
 * alone also belongs to flinching or lowered stats. 233 is Fling, whose thrown item decides.
 */
const STATUS_ATTACK_EFFECT_CODES: ReadonlySet<number> = new Set([
  2, 4, 5, 6, 36, 77, 125, 152, 197, 200, 202, 209, 233, 253, 260, 262, 263, 273, 274, 275,
]);

/** Only orders the sentences of one attack; the engine alone decides whether a status starts. */
export function canAttackInflictStatus(effectCode: number): boolean {
  return STATUS_ATTACK_EFFECT_CODES.has(effectCode);
}

/** HeartGold's effect codes of the attacks that hurt their user when they hit; 254 is Struggle. */
const RECOIL_EFFECT_CODES: ReadonlySet<number> = new Set([48, 198, 253, 254, 262, 269]);
/** Jump Kick and High Jump Kick, which hurt their user when they miss. */
const CRASH_EFFECT_CODE = 45;

export function canAttackHurtUser(effectCode: number, hit: boolean): boolean {
  return hit ? RECOIL_EFFECT_CODES.has(effectCode) : effectCode === CRASH_EFFECT_CODE;
}

/**
 * A server battle does not send the cause of the damage, so this only picks a sentence, never a result.
 * The caller rules out what the Pokémon's own attack did to it. More than poison or a burn takes in a
 * turn is something else, too; bad poison grows every turn and has no such limit. Smaller damage is
 * put down to the status, as when the Pokémon survives.
 */
export function canStatusKnockOut(status: Gen4Status, damage: number, maxHp: number): boolean {
  if (damage <= 0) return false;
  if (status === "badlyPoisoned") return true;
  return (
    (status === "poisoned" || status === "burned") && damage <= Math.max(1, Math.floor(maxHp / 8))
  );
}

const REFUSAL_MESSAGES = [
  RUN_FAILURE_MESSAGE,
  TRAINER_BATTLE_RUN_MESSAGE,
  ...TRAINER_BATTLE_BALL_MESSAGES,
  HIDDEN_TARGET_BALL_MESSAGE,
  NO_PP_MESSAGE,
  SWITCH_FAILURE_MESSAGE,
  ACTION_FAILURE_MESSAGE,
];

export const STAT_CHANGE_MESSAGE =
  /(?:[이가] (?:크게 )?(?:올라갔다|떨어졌다)|[은는] 더 (?:올라가지|떨어지지) 않는다)!$/;

/**
 * The message queue holds plain sentences and the engine that writes most of them is locked, so
 * the kind is read from the text. That is safe in every language: battles always store the
 * Korean sentence and only translate it for display. The patterns cover each sentence that
 * gen4/engine.ts writes; the ones it words otherwise (healing, field effects) are plain on purpose.
 * They cannot drift apart unnoticed: changing the engine fails `pnpm check:engine-version-lock`.
 */
const BATTLE_MESSAGE_KINDS: readonly (readonly [BattleMessageKind, RegExp])[] = [
  // The engine reports these moments, but the original says nothing at them.
  [
    "silent",
    /(?:[은는] 다음 턴에 쉬어야 한다|: (?:날개쉬기|참기) 효과가 적용되었다|: (?:충전|헤롱헤롱|하품|악몽) 효과가 끝났다)!$/,
  ],
  ["critical", /^급소에 맞았다!$/],
  ["effectiveness", /^효과가 (?:굉장했다!|별로인 듯하다\.\.\.)$/],
  [
    "noEffect",
    /^(?:효과가 없다[!.]|공격이 빗나갔다!|하지만 실패했다!|그러나 아무 일도 일어나지 않았다!)$/,
  ],
  ["faint", /쓰러졌다!$/],
  ["experience", /경험치를 얻었다!$/],
  ["level", / 레벨 \d+(?:으로|로) 올랐다!$/],
  ["captureFailure", new RegExp(`^(?:${CAPTURE_FAILURE_MESSAGES.join("|")})$`)],
  ["capture", /^신난다-! .+ 붙잡았다!$/],
  ["escape", /^무사히 도망쳤다!$/],
  ["blackout", new RegExp(`(?:${BLACKOUT_MESSAGE_ENDINGS.join("|")})$`)],
  ["refusal", new RegExp(`^(?:${REFUSAL_MESSAGES.join("|")})$`)],
  ["condition", STAT_CHANGE_MESSAGE],
  [
    "condition",
    /(?:상태가 되었다|상태이상이 회복되었다|[은는] 눈을 떴다|: 혼란 효과가 (?:적용되었다|끝났다)|혼란에 (?:빠졌다|빠져 있다)|날씨가 바뀌었다|계속되고 있다|데미지|(?:움직일|행동할) 수 없다)!$/,
  ],
];

function getBattleMessageKind(message: string): BattleMessageKind {
  return BATTLE_MESSAGE_KINDS.find(([, pattern]) => pattern.test(message))?.[0] ?? "plain";
}

export function isBattleFaintMessage(message: string): boolean {
  return getBattleMessageKind(message) === "faint";
}

/**
 * The step still counts, but the previous message stays up instead of this one. There always is
 * one: the engine writes these only after another sentence of the same turn.
 */
export function isSilentBattleMessage(message: string): boolean {
  return getBattleMessageKind(message) === "silent";
}

/** `animation` is the cue stored with the message; a move cue marks the "X's move!" line. */
export function getBattleMessageDisplayMs(message: string, animation?: BattleAnimationCue): number {
  return BATTLE_MESSAGE_DISPLAY_MS[
    animation?.kind === "move" ? "move" : getBattleMessageKind(message)
  ];
}

/** Server battles join the messages of one cue into a single text. */
export function splitBattleCueMessage(effectMessage: string): string[] {
  return effectMessage.match(/\S.*?(?:[!.]+(?=\s|$)|$)/g) ?? [effectMessage];
}

/**
 * Commands are locked while a server turn plays in the 30 s of the next one, so a cue never stays
 * longer than the 1.5 s that every effect sentence used to. A move without a sentence now stays
 * 0.3 s: two moves play for about 3.6 s together, 9 s with the longest animations. Only status moves
 * carry sentences in their cue, two at most (gen4/canonical.ts). Those of an attack follow its cue
 * and stay for their own time each: usually one or two of half a second. A long text, such as a
 * critical hit that also raises five stats, takes about 4 s, so even two of those with the longest
 * animations end after about 17 s. Experience and levels come with the result.
 */
const BATTLE_CUE_MAX_DISPLAY_MS = 1_500;

export function getBattleCueDisplayMs(cue: BattleAnimationCue): number {
  if (!cue.effectMessage)
    return BATTLE_MESSAGE_DISPLAY_MS[cue.kind === "move" ? "move" : "condition"];
  const sentences = splitBattleCueMessage(cue.effectMessage);
  return Math.min(
    BATTLE_CUE_MAX_DISPLAY_MS,
    sentences.reduce((sum, sentence) => sum + getBattleMessageDisplayMs(sentence), 0),
  );
}

/** How gen4/engine.ts words every switch, by either side and always in Korean. */
const SEND_OUT_ENDING = ", 부탁해!";

/** The name of the Pokémon this sentence sends out, or null. */
export function getSentOutPokemonName(message: string): string | null {
  return message.endsWith(SEND_OUT_ENDING) ? message.slice(0, -SEND_OUT_ENDING.length) : null;
}

/**
 * Healing Wish and the like carry "X fainted!", which the faint itself shows once it has played.
 * Silent sentences go too, because a cue has no previous message to keep. Roar also carries the
 * switch it forces and what the new Pokémon did then, but that one is not out yet.
 */
export function removeUnshownBattleMessages(effectMessage: string | undefined): string | undefined {
  if (!effectMessage) return undefined;
  const sentences = splitBattleCueMessage(effectMessage);
  const sendOutIndex = sentences.findIndex(sentence => sentence.endsWith(SEND_OUT_ENDING));
  return (
    sentences
      .slice(0, sendOutIndex < 0 ? undefined : sendOutIndex)
      .filter(sentence => !isBattleFaintMessage(sentence) && !isSilentBattleMessage(sentence))
      .join(" ") || undefined
  );
}

/** Fly, Dig, Dive, Bounce and Shadow Force hide the user until the attack. */
const HIDDEN_TURN_MOVE_IDS: ReadonlySet<number> = new Set([19, 91, 291, 340, 467]);

/**
 * How gen4/engine.ts words the moments that decide this. It writes the first one right after the
 * move, and only on the turn that prepares it. A Power Herb then skips that turn. As with the kinds
 * above, `pnpm check:engine-version-lock` fails when the engine changes.
 */
const PREPARES = / 준비하고 있다!$/;
const SKIPS_PREPARING = /: 파워풀허브를 사용했다!$/;
/** A lost turn, or hitting itself in confusion, ends the move. Other damage does not. */
const LOSES_MOVE = /(?: 때문에 행동할 수 없다|에게 혼란 데미지)!$/;

export type HiddenTurnChange = "leave" | "return";

/**
 * What an effect does to its source's place on the field. `sentences` are the stored ones, before
 * translation: the effect's own ("X's move!" for a move), then those that follow it.
 */
export function getHiddenTurnChange(
  cue: BattleAnimationCue,
  hidden: boolean,
  [own = "", next = "", afterNext = ""]: readonly string[],
): HiddenTurnChange | null {
  if (cue.kind === "status") return hidden && LOSES_MOVE.test(own) ? "return" : null;
  if (
    HIDDEN_TURN_MOVE_IDS.has(cue.moveId) &&
    PREPARES.test(next) &&
    !SKIPS_PREPARING.test(afterNext)
  )
    return "leave";
  return hidden ? "return" : null;
}

/**
 * The engine's own answer once a turn has been shown. The request of a waiting side says nothing,
 * and a server state can come without requests; both leave the side as it was shown.
 */
export function isHiddenAfterTurn(
  request: Gen4ActionRequest | undefined,
  hidden: boolean,
): boolean {
  if (!request || request.kind === "wait") return hidden;
  return request.forcedMoveId !== null && HIDDEN_TURN_MOVE_IDS.has(request.forcedMoveId);
}

export const TRANSFORM_MOVE_ID = 144;
export const SUBSTITUTE_MOVE_ID = 164;
export const BATON_PASS_MOVE_ID = 226;
/** The simulator lets its damage pass the doll, which stays. */
export const CHATTER_MOVE_ID = 448;
const LAST_SPECIES_ID = 493;

/** How gen4/engine.ts words a Substitute that breaks; `pnpm check:engine-version-lock` guards it. */
const SUBSTITUTE_ENDING = ": 대타출동 효과가 끝났다!";

/** The name of the Pokémon whose Substitute this sentence reports as gone, or null. */
export function getBrokenSubstituteOwner(message: string): string | null {
  return message.endsWith(SUBSTITUTE_ENDING) ? message.slice(0, -SUBSTITUTE_ENDING.length) : null;
}

/** What stands on the field in place of the Pokémon's own picture. Its name and HP stay its own. */
export interface BattlerForm {
  /** The doll takes the hits, and the Pokémon only comes out for its own move. */
  substitute: boolean;
  /** The species it has transformed into. */
  speciesId: number | null;
}

/** Cosmetic, resolved-action telemetry. Never used to decide damage, PP, turn order or a winner. */
export type PresentationStatus = import("./gen4/types").Gen4Status;
export interface ResolvedAnimationEvent {
  kind: "move" | "status";
  actorPlayerId: string;
  targetPlayerId: string;
  actorSlotIndex: number;
  targetSlotIndex: number;
  moveId: number;
  status: PresentationStatus;
  hit: boolean;
  damage: number;
  actorHp: number;
  targetHp: number;
  actorStatus: PresentationStatus;
  targetStatus: PresentationStatus;
  effectMessage?: string;
}
export interface ResolvedTurnPresentation {
  turn: number;
  events: ResolvedAnimationEvent[];
  /** At the end of the turn, by player. A turn resolved before the server sent it has none. */
  forms?: Record<string, BattlerForm>;
}
export interface BattleAnimationCue {
  kind: "move" | "status";
  source: "player" | "opponent";
  target: "player" | "opponent";
  moveId: number;
  status: PresentationStatus;
  hit: boolean;
  damage: number;
  effectMessage?: string;
}

/** The engine words it like this; a server battle's cue gets the same sentence from its client. */
const HP_RESTORED_ENDING = "의 HP가 회복되었다!";

/** A cue that only says something, such as being confused: nothing hits or heals the Pokémon. */
export function isAnnouncementCue(cue: BattleAnimationCue): boolean {
  return (
    cue.kind === "status" &&
    cue.status === "normal" &&
    cue.damage === 0 &&
    cue.effectMessage !== undefined &&
    !cue.effectMessage.endsWith(HP_RESTORED_ENDING)
  );
}

/** Optional visual data is bounded and may be discarded without rejecting valid battle state. */
export function parseResolvedTurnPresentation(
  value: unknown,
  playerIds: readonly string[],
  currentTurn: number,
): ResolvedTurnPresentation | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const v = value as Record<string, unknown>;
  if (v.turn !== currentTurn - 1 || !Array.isArray(v.events) || v.events.length > 64)
    return undefined;
  const result: ResolvedAnimationEvent[] = [];
  for (const input of v.events) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
    const e = input as Record<string, unknown>;
    if (
      (e.kind !== "move" && e.kind !== "status") ||
      !playerIds.includes(e.actorPlayerId as string) ||
      !playerIds.includes(e.targetPlayerId as string) ||
      !GEN4_STATUSES.includes(e.status as Gen4Status) ||
      !GEN4_STATUSES.includes(e.actorStatus as Gen4Status) ||
      !GEN4_STATUSES.includes(e.targetStatus as Gen4Status) ||
      typeof e.hit !== "boolean"
    )
      return undefined;
    for (const [key, max] of [
      ["actorSlotIndex", 5],
      ["targetSlotIndex", 5],
      ["moveId", 470],
      ["damage", 65535],
      ["actorHp", 65535],
      ["targetHp", 65535],
    ] as const)
      if (!Number.isSafeInteger(e[key]) || (e[key] as number) < 0 || (e[key] as number) > max)
        return undefined;
    if (
      (e.kind === "move" &&
        (e.moveId === 0 ||
          e.status !== "normal" ||
          (e.actorPlayerId === e.targetPlayerId && e.actorSlotIndex !== e.targetSlotIndex))) ||
      (e.kind === "status" &&
        (e.moveId !== 0 ||
          !GEN4_STATUSES.includes(e.status as Gen4Status) ||
          e.actorPlayerId !== e.targetPlayerId))
    )
      return undefined;
    if (
      e.effectMessage !== undefined &&
      (typeof e.effectMessage !== "string" || e.effectMessage.length > 160)
    )
      return undefined;
    result.push({
      kind: e.kind,
      actorPlayerId: e.actorPlayerId as string,
      targetPlayerId: e.targetPlayerId as string,
      actorSlotIndex: e.actorSlotIndex as number,
      targetSlotIndex: e.targetSlotIndex as number,
      moveId: e.moveId as number,
      status: e.status as PresentationStatus,
      hit: e.hit,
      damage: e.damage as number,
      actorHp: e.actorHp as number,
      targetHp: e.targetHp as number,
      actorStatus: e.actorStatus as PresentationStatus,
      targetStatus: e.targetStatus as PresentationStatus,
      ...(e.effectMessage ? { effectMessage: e.effectMessage as string } : {}),
    });
  }
  const forms = parseBattlerForms(v.forms, playerIds);
  return { turn: v.turn as number, events: result, ...(forms ? { forms } : {}) };
}

function parseBattlerForms(
  value: unknown,
  playerIds: readonly string[],
): Record<string, BattlerForm> | undefined {
  if (!isRecord(value)) return undefined;
  const forms: [string, BattlerForm][] = [];
  for (const playerId of playerIds) {
    const form = Object.hasOwn(value, playerId) ? value[playerId] : undefined;
    if (!isRecord(form) || typeof form.substitute !== "boolean") return undefined;
    const { substitute, speciesId } = form;
    if (speciesId === null) forms.push([playerId, { substitute, speciesId }]);
    else if (
      typeof speciesId === "number" &&
      Number.isSafeInteger(speciesId) &&
      speciesId >= 1 &&
      speciesId <= LAST_SPECIES_ID
    )
      forms.push([playerId, { substitute, speciesId }]);
    else return undefined;
  }
  return Object.fromEntries(forms);
}
