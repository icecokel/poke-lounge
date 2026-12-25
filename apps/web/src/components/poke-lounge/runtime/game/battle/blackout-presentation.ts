import { animateRuntimeValue, type RuntimeAnimation } from "../runtime-animation";
import { ORIGINAL_BATTLE_FRAME_MS } from "./move-animation-model";

/** HeartGold turns the stage white in about 17 frames before the "눈앞이 하얘졌다!" message. */
const BLACKOUT_FADE_MS = 17 * ORIGINAL_BATTLE_FRAME_MS;

/** Fades the stage from 0 to 1 (white). The caller shows the message when it completes. */
export function animateBattleBlackout(
  callbacks: Pick<Parameters<typeof animateRuntimeValue>[0], "onUpdate" | "onComplete">,
): RuntimeAnimation {
  return animateRuntimeValue({ duration: BLACKOUT_FADE_MS, ...callbacks });
}

/** Reduced motion keeps the timing and drops the fade: the stage is white once it is over. */
export function getBattleBlackoutAlpha(progress: number, reducedMotion: boolean): number {
  return reducedMotion ? Math.floor(progress) : progress;
}
