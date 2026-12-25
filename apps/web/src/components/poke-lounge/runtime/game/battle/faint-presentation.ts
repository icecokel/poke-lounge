import { animateRuntimeValue, clampUnit, type RuntimeAnimation } from "../runtime-animation";
import { playPokemonFaintCry, playPokemonFaintSound } from "./battle-audio";
import { ORIGINAL_BATTLE_FRAME_MS } from "./move-animation-model";

/**
 * The original waits for each cry to end. The cries here load on demand and may be muted, so
 * every faint waits the same time instead: about the median length of the 493 cries.
 * Not in timing.ts: that file is part of the league engine fingerprint, so changing it would
 * void running challenges.
 */
const FAINT_CRY_MS = 850;
/** HeartGold drops the sprite 8 px a frame, at most 10 frames, cut off at its foot line. */
const FAINT_SINK_MS = 10 * ORIGINAL_BATTLE_FRAME_MS;
/** The HP box then slides off the screen in 7 frames. */
const FAINT_PANEL_EXIT_MS = 7 * ORIGINAL_BATTLE_FRAME_MS;
/** About 1.4 seconds; with its message, 2.8 of the 30 seconds the server gives for a turn. */
const FAINT_DURATION_MS = FAINT_CRY_MS + FAINT_SINK_MS + FAINT_PANEL_EXIT_MS;

/** Both run from 0 (standing) to 1 (gone); at 1 the sprite or HP box is not drawn at all. */
export interface BattleFaintFrame {
  sink: number;
  panelExit: number;
}

export const BATTLE_LEFT_FIELD_FRAME: BattleFaintFrame = { sink: 1, panelExit: 1 };

export function getBattleFaintFrame(elapsedMs: number, reducedMotion: boolean): BattleFaintFrame {
  const sink = clampUnit((elapsedMs - FAINT_CRY_MS) / FAINT_SINK_MS);
  const panelExit = clampUnit((elapsedMs - FAINT_CRY_MS - FAINT_SINK_MS) / FAINT_PANEL_EXIT_MS);
  // Reduced motion keeps the timing and drops the movement.
  return reducedMotion
    ? { sink: Math.floor(sink), panelExit: Math.floor(panelExit) }
    : { sink, panelExit };
}

/** Cry, sink, HP box exit. The caller shows the "fainted" message when it completes. */
export function animateBattleFaint({
  speciesId,
  onUpdate,
  onComplete,
}: {
  speciesId: number;
  onUpdate(elapsedMs: number): void;
  onComplete(): void;
}): RuntimeAnimation {
  let sinking = false;
  playPokemonFaintCry(speciesId);
  return animateRuntimeValue({
    duration: FAINT_DURATION_MS,
    to: FAINT_DURATION_MS,
    onUpdate(elapsedMs) {
      if (!sinking && elapsedMs >= FAINT_CRY_MS) {
        sinking = true;
        playPokemonFaintSound();
      }
      onUpdate(elapsedMs);
    },
    onComplete,
  });
}
