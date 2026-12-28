import type { BattleAnimationCue, HiddenTurnChange } from "@poke-lounge/battle/battle-presentation";

/**
 * When the user is gone and when it comes back, as shares of the move's animation. They are the
 * points at which getEffectActorMotion() in move-animation-model.ts has faded it out and starts to
 * fade it in again; both turns of the move play that same animation.
 */
const LEFT_AT = 0.23;
const RETURNS_AT = 0.39;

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
