import {
  canAttackHurtUser,
  canAttackInflictStatus,
  canStatusKnockOut,
  formatStatusStartMessage,
  parseResolvedTurnPresentation,
  removeUnshownBattleMessages,
  splitBattleCueMessage,
  type BattleAnimationCue,
} from "@poke-lounge/battle/battle-presentation";
import type { BattleScreenState, BattlePokemonStatus } from "./battle-types";
import { getRuntimePokemonMoveDetails } from "../data/game-data-json";
import type { CompetitiveProjection } from "../network/local-preview-room";
import { getPreviousCombatantPokemon } from "./authoritative-hp-feedback";

const BATTLE_SIDES = ["opponent", "player"] as const;
type BattleSide = (typeof BATTLE_SIDES)[number];
export type EffectHpTargets = Record<BattleSide, { hp: number; status: BattlePokemonStatus }>;
export interface QueuedBattleEffect {
  cue: BattleAnimationCue;
  targets?: Partial<EffectHpTargets>;
  /** Part of the previous attack, so a Pokémon it knocked out only faints after this effect. */
  beforeFaint?: boolean;
  /** What the server says after an attack, shown one by one once this effect is over. */
  resultMessages?: string[];
}
/** The HP and status are those the Pokémon brings onto the field, before the turn's attacks. */
export interface BattleSendOut {
  side: BattleSide;
  slotIndex: number;
  hp: number;
  status: BattlePokemonStatus;
}
export interface QueuedSendOut {
  sendOut: BattleSendOut;
}
export type QueuedBattleStep = QueuedBattleEffect | QueuedSendOut;

/** `shownSlots` are the Pokémon on screen, which can be behind `previous` after a cut-off turn. */
export function createAuthoritativeEffectSequence(
  projection: CompetitiveProjection,
  previous: BattleScreenState,
  shownSlots: Record<BattleSide, number>,
  next: BattleScreenState,
): QueuedBattleStep[] {
  const trace = parseResolvedTurnPresentation(
    projection.currentState.lastTurnPresentation,
    projection.playerIds,
    projection.currentTurn,
  );
  if (!trace) return [];
  const toSide = (id: string): BattleSide => (id === next.player.playerId ? "player" : "opponent");
  const hasPokemon = (side: BattleSide, slotIndex: number) =>
    next[side].party.some(slot => slot.slotIndex === slotIndex && slot.pokemon);
  const events = trace.events.flatMap(event => {
    const source = toSide(event.actorPlayerId),
      target = toSide(event.targetPlayerId);
    if (!hasPokemon(source, event.actorSlotIndex) || !hasPokemon(target, event.targetSlotIndex))
      return [];
    const slots: Partial<Record<BattleSide, number>> = {
      [target]: event.targetSlotIndex,
      [source]: event.actorSlotIndex,
    };
    const effectMessage = removeUnshownBattleMessages(event.effectMessage);
    const isAttack =
      event.kind === "move" && getRuntimePokemonMoveDetails(event.moveId)?.category !== "status";
    const effect: QueuedBattleEffect = {
      cue: {
        kind: event.kind,
        source,
        target,
        moveId: event.moveId,
        status: event.status,
        hit: event.hit,
        damage: event.damage,
        effectMessage: isAttack ? undefined : effectMessage,
      },
      targets: {
        [source]: { hp: event.actorHp, status: event.actorStatus },
        [target]: { hp: event.targetHp, status: event.targetStatus },
      },
      ...(isAttack && effectMessage
        ? { resultMessages: splitBattleCueMessage(effectMessage) }
        : {}),
    };
    return [{ slots, effect }];
  });
  const statusStarts = createStatusStartTracker(previous, next);
  const steps = events.map(({ slots, effect }, index) =>
    statusStarts.addToEvent(slots, effect, events[index - 1]?.effect, events.slice(index + 1)),
  );
  // The order of two switches at the same moment is unknown; a battle also opens like this.
  const sendOuts = BATTLE_SIDES.flatMap(side =>
    planSendOuts(
      events.map(({ slots }) => slots[side]),
      shownSlots[side],
      next[side].activePartySlotIndex,
    ).map(({ at, slotIndex }) => {
      const before = getPreviousCombatantPokemon(previous, next, side, slotIndex);
      const pokemon =
        // Nobody sends out a fainted Pokémon: the battle was restarted after a draw.
        before && before.currentHp > 0
          ? before
          : // Events naming an empty slot were dropped, so only the active Pokémon can be missing here.
            (next[side].party.find(slot => slot.slotIndex === slotIndex)?.pokemon ??
            next[side].pokemon);
      return {
        at,
        sendOut: { side, slotIndex, hp: pokemon.currentHp, status: pokemon.status },
      };
    }),
  );
  const sendOutsAt = (index: number): QueuedBattleStep[] =>
    sendOuts.filter(({ at }) => at === index).map(({ sendOut }) => ({ sendOut }));
  return placeStatusStarts([
    ...steps.flatMap((step, index) => [...sendOutsAt(index), ...step]),
    ...sendOutsAt(events.length),
    ...statusStarts.atTurnEnd(),
  ]);
}

/**
 * The text of an attack also names the statuses that start after it. The step the tracker made for
 * one takes the place of its sentence, and the rest of the text follows that step. A status that is
 * already cured again has no step, so its sentence stays in the text.
 */
function placeStatusStarts(steps: readonly QueuedBattleStep[]): QueuedBattleStep[] {
  const placed = [...steps];
  // A step that is moved up is the next one looked at, with the sentences it takes over.
  for (let at = 0; at < placed.length; at += 1) {
    const step = placed[at]!;
    if (!("cue" in step) || !step.resultMessages) continue;
    const { resultMessages } = step;
    const nextMove = placed.findIndex(
      (later, index) => index > at && "cue" in later && later.cue.kind === "move",
    );
    const end = nextMove < 0 ? placed.length : nextMove;
    for (const [index, sentence] of resultMessages.entries()) {
      const startAt = placed.findIndex(
        (later, laterIndex) =>
          laterIndex > at &&
          laterIndex < end &&
          "cue" in later &&
          later.cue.effectMessage === sentence,
      );
      if (startAt < 0) continue;
      const [start] = placed.splice(startAt, 1);
      placed[at] = { ...step, resultMessages: resultMessages.slice(0, index) };
      placed.splice(at + 1, 0, { ...start!, resultMessages: resultMessages.slice(index + 1) });
      break;
    }
  }
  return placed;
}

/**
 * Only for a status move does the server's sentence come with the animation. A status started by an
 * attack, an Ability or the end of the turn is visible in the values the server sends, so it gets a
 * step of its own here, with the same sentence and the icon.
 */
function createStatusStartTracker(previous: BattleScreenState, next: BattleScreenState) {
  const known = new Map<string, EffectHpTargets[BattleSide]>();
  // After a reconnect the state on screen can be turns old, and a status in the first values may
  // have started in a turn nobody saw. Skipping only the replacement of a fainted Pokémon is fine.
  const skippedTurns = next.turn - previous.turn - 1;
  const knowsTurnStart =
    skippedTurns <= 0 ||
    (skippedTurns === 1 && BATTLE_SIDES.some(side => previous[side].pokemon.currentHp <= 0));
  /**
   * The server's own sentences, each of which stands for one status. A status move's text can run
   * on into the end of the turn and name a Pokémon the event says nothing about.
   */
  const announced: string[] = [];
  const takeAnnounced = (sentence: string) => {
    const index = announced.indexOf(sentence);
    if (index >= 0) announced.splice(index, 1);
    return index >= 0;
  };
  const getPokemon = (side: BattleSide, slotIndex: number) =>
    next[side].party.find(slot => slot.slotIndex === slotIndex)?.pokemon;
  const getKnown = (side: BattleSide, slotIndex: number): EffectHpTargets[BattleSide] | null => {
    const shown = known.get(`${side}:${slotIndex}`);
    if (shown) return shown;
    const pokemon = knowsTurnStart
      ? getPreviousCombatantPokemon(previous, next, side, slotIndex)
      : null;
    return pokemon ? { hp: pokemon.currentHp, status: pokemon.status } : null;
  };
  /** Returns the step for a status that is new since the last call and not announced yet. */
  const update = (
    side: BattleSide,
    slotIndex: number,
    target: EffectHpTargets[BattleSide],
  ): { before: EffectHpTargets[BattleSide]; start: QueuedBattleEffect } | null => {
    const before = getKnown(side, slotIndex);
    known.set(`${side}:${slotIndex}`, target);
    if (!before || before.status === target.status) return null;
    const effectMessage = formatStatusStartMessage(
      getPokemon(side, slotIndex)?.name ?? "",
      target.status,
    );
    if (!effectMessage || takeAnnounced(effectMessage)) return null;
    return {
      before,
      start: {
        cue: {
          kind: "status",
          source: side,
          target: side,
          moveId: 0,
          status: target.status,
          hit: false,
          damage: 0,
          effectMessage,
        },
        targets: { [side]: target },
      },
    };
  };
  return {
    addToEvent(
      slots: Partial<Record<BattleSide, number>>,
      effect: QueuedBattleEffect,
      previousEffect: QueuedBattleEffect | undefined,
      laterEvents: readonly {
        slots: Partial<Record<BattleSide, number>>;
        effect: QueuedBattleEffect;
      }[],
    ): QueuedBattleEffect[] {
      const cue = { ...effect.cue };
      const targetSlot = slots[cue.target];
      if (
        cue.kind === "status" &&
        cue.status === "fainted" &&
        targetSlot !== undefined &&
        // Poison and burns take HP at the end of the turn, after its last attack.
        !laterEvents.some(later => later.effect.cue.kind === "move") &&
        !(previousEffect?.cue.source === cue.target && hurtsItsUser(previousEffect.cue))
      ) {
        const before = getKnown(cue.target, targetSlot);
        const maxHp = getPokemon(cue.target, targetSlot)?.maxHp ?? 0;
        // The server sends the status after the damage, which hides the poison or burn behind it.
        if (before && canStatusKnockOut(before.status, cue.damage, maxHp))
          cue.status = before.status;
      }
      if (cue.effectMessage) announced.push(...splitBattleCueMessage(cue.effectMessage));
      const targets = { ...effect.targets };
      const startsBefore: QueuedBattleEffect[] = [];
      const startsAfter: QueuedBattleEffect[] = [];
      // Synchronize passes a status on to the other side, so the one who got it first comes first:
      // the attacked Pokémon, or the attacker when it only touched one with Static or the like.
      const inflicts = canInflictStatus(cue);
      for (const side of new Set(inflicts ? [cue.target, cue.source] : [cue.source, cue.target])) {
        const slotIndex = slots[side];
        const target = targets[side];
        if (slotIndex === undefined || !target) continue;
        const change = update(side, slotIndex, target);
        if (!change) continue;
        // Toxic Spikes work before the attack that first names the Pokémon. The end of the turn is
        // also added to the last attack, but then this Pokémon has no later event.
        const startedBeforeAttack =
          !inflicts &&
          side !== cue.source &&
          !effect.resultMessages?.includes(change.start.cue.effectMessage ?? "") &&
          !startsAfter.some(({ cue: { status } }) => status === target.status) &&
          laterEvents.some(later => later.slots[side] === slotIndex);
        if (cue.kind === "status" || startedBeforeAttack) {
          // Poison damage and the like already need the status they are about.
          const { hp } = change.before;
          startsBefore.push({ ...change.start, targets: { [side]: { ...target, hp } } });
        } else {
          // Only a Pokémon without a status gets one, so one that was asleep woke up to attack.
          targets[side] = { ...target, status: "normal" };
          startsAfter.push({ ...change.start, beforeFaint: true });
        }
      }
      return [...startsBefore, { ...effect, cue, targets }, ...startsAfter];
    },
    atTurnEnd(): QueuedBattleEffect[] {
      return BATTLE_SIDES.flatMap(side => {
        const slotIndex = next[side].activePartySlotIndex;
        const status = getPokemon(side, slotIndex)?.status;
        const hp =
          known.get(`${side}:${slotIndex}`)?.hp ??
          getPreviousCombatantPokemon(previous, next, side, slotIndex)?.currentHp;
        if (!status || hp === undefined) return [];
        return update(side, slotIndex, { hp, status })?.start ?? [];
      });
    },
  };
}

/** For attacks only: a status move brings its status and the sentence itself. */
function canInflictStatus(cue: BattleAnimationCue): boolean {
  return cue.hit && canAttackInflictStatus(getEffectCode(cue));
}

/** The server sends recoil and the like right after the attack, without saying what it was. */
function hurtsItsUser(cue: BattleAnimationCue): boolean {
  return cue.kind === "move" && canAttackHurtUser(getEffectCode(cue), cue.hit);
}

function getEffectCode(cue: BattleAnimationCue): number {
  return getRuntimePokemonMoveDetails(cue.moveId)?.effectCode ?? 0;
}

/**
 * The server does not report a switch, but its events name the Pokémon on the field. A switch is
 * placed right after the last event of the Pokémon it replaces: at the start of the turn when that
 * one did nothing, and after the attack for Pursuit, Roar and Whirlwind.
 */
function planSendOuts(
  namedSlots: readonly (number | undefined)[],
  shownSlot: number,
  finalSlot: number,
): { at: number; slotIndex: number }[] {
  const sendOuts: { at: number; slotIndex: number }[] = [];
  let current = shownSlot;
  let at = 0;
  namedSlots.forEach((slotIndex, index) => {
    if (slotIndex === undefined) return;
    if (slotIndex !== current) sendOuts.push({ at, slotIndex });
    current = slotIndex;
    at = index + 1;
  });
  if (current !== finalSlot) sendOuts.push({ at, slotIndex: finalSlot });
  return sendOuts;
}

export function createLocalEffectSequence(
  previous: Pick<BattleScreenState, "messageHpSnapshots">,
  next: Pick<BattleScreenState, "messageHpSnapshots">,
  statuses: Record<"player" | "opponent", BattlePokemonStatus>,
): QueuedBattleEffect[] {
  const snapshot = next.messageHpSnapshots?.[0];
  if (!snapshot?.animation || snapshot === previous.messageHpSnapshots?.[0]) return [];
  const result: QueuedBattleEffect[] = [{ cue: snapshot.animation }];
  if (snapshot.animation.kind === "move") {
    for (const side of ["player", "opponent"] as const) {
      const status = side === "player" ? snapshot.playerStatus : snapshot.opponentStatus;
      if (
        status !== statuses[side] &&
        (status === "poisoned" || status === "burned" || status === "paralyzed")
      )
        result.push({
          cue: {
            kind: "status",
            source: side,
            target: side,
            moveId: 0,
            status,
            hit: false,
            damage: 0,
          },
        });
    }
  }
  return result;
}
