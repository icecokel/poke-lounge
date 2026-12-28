import type { BattleAnimationCue, HiddenTurnChange } from "@poke-lounge/battle/battle-presentation";

/**
 * When the user is gone and when it comes back, as shares of the move's animation. They are the
 * points at which getEffectActorMotion() in move-animation-model.ts has faded it out and starts to
 * fade it in again; both turns of the move play that same animation.
 */
export const HIDDEN_TURN_LEAVE_AT = 0.23;
export const HIDDEN_TURN_RETURN_AT = 0.39;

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
      ? Number(effect.progress < HIDDEN_TURN_LEAVE_AT)
      : Number(effect.progress >= HIDDEN_TURN_RETURN_AT);
  return hidden ? 0 : 1;
}
