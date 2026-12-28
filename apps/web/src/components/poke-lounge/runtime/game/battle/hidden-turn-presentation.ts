import type { BattleAnimationCue } from "@poke-lounge/battle/battle-presentation";
import type { Gen4ActionRequest } from "@poke-lounge/battle/gen4/types";

/** Fly, Dig, Dive and Shadow Force: their user is off the field until it attacks. */
const HIDDEN_TURN_MOVE_IDS: ReadonlySet<number> = new Set([19, 91, 291, 467]);
/**
 * When the user is gone and when it comes back, as shares of the move's animation. They are the
 * points at which getEffectActorMotion() in move-animation-model.ts has faded it out and starts to
 * fade it in again; both turns of the move play that same animation.
 */
const LEFT_AT = 0.23;
const RETURNS_AT = 0.39;

export type HiddenTurnChange = "leave" | "return";

/**
 * How gen4/engine.ts words the moments that decide this. Battles store these Korean sentences in
 * every language and only translate them for display. The engine writes the first one right after
 * the move, and only on the turn that prepares it. A Power Herb then skips that turn.
 */
const PREPARES = / 준비하고 있다!$/;
const SKIPS_PREPARING = /: 파워풀허브를 사용했다!$/;
/** A lost turn, or hitting itself in confusion, ends the move. Other damage does not. */
const LOSES_MOVE = /(?: 때문에 행동할 수 없다|에게 혼란 데미지)!$/;

/**
 * What an effect does to its source's place on the field. `sentences` are the stored ones, before
 * translation: the effect's own, then those that follow it.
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

/**
 * `hidden` is the state after the running effect. Only a move has a moment to leave or return at; a
 * lost turn shows the Pokémon at once. This only cuts, so it also suits reduced motion.
 */
export function getHiddenTurnAlpha(
  effect: {
    cue: BattleAnimationCue;
    progress: number;
    hiddenTurn?: HiddenTurnChange | null;
  } | null,
  side: BattleAnimationCue["source"],
  hidden: boolean,
): number {
  if (effect?.hiddenTurn && effect.cue.kind === "move" && effect.cue.source === side)
    return effect.hiddenTurn === "leave"
      ? Number(effect.progress < LEFT_AT)
      : Number(effect.progress >= RETURNS_AT);
  return hidden ? 0 : 1;
}
