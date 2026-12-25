import { BATTLE_ENTRANCE_TWEEN_MS } from "@poke-lounge/battle/timing";
import type { BattleEvolutionTransition } from "@/features/poke-lounge/application/battle/plan-battle-progression";
import { BATTLE_LAYOUT, type BattleRect } from "../battle/battle-layout";
import type { BattleCaptureAttempt, BattlePokemon } from "../battle/battle-types";
import type { BattlePresentationState } from "../battle/battle-ui-store";
import { animateBattleBlackout } from "../battle/blackout-presentation";
import {
  CAPTURED_BALL_FADE_MS,
  resolveRomCaptureAnimationFrame,
  ROM_CAPTURE_ANIMATION_DURATION_MS,
} from "../battle/capture-presentation";
import { ROM_EVOLUTION_ANIMATION_DURATION_MS } from "../battle/evolution-presentation";
import { animateRuntimeValue, clampUnit, lerp, type RuntimeAnimation } from "../runtime-animation";

interface BattleSceneStageAnimationsDependencies {
  /** For animation ticks: the presentation is published once at the end of the frame. */
  markPresentationDirty(): void;
  render(): void;
}

/**
 * Owns the entrance, capture, evolution and blackout animations. A callback of a replaced tween is
 * ignored, and the shown state is always set before render() reads it.
 */
export class BattleSceneStageAnimations {
  private isEntrancePlaying = false;
  private currentEntranceProgress = 1;
  private entranceTween: RuntimeAnimation | null = null;
  private isCapturePlaying = false;
  private captureProgress = 1;
  private captureTween: RuntimeAnimation | null = null;
  private captureAttempt: BattleCaptureAttempt | null = null;
  private capturedBallAlpha = 1;
  private capturedBallFadeTween: RuntimeAnimation | null = null;
  private currentBlackoutProgress = 0;
  private blackoutTween: RuntimeAnimation | null = null;
  private isEvolutionPlaying = false;
  private evolutionProgress = 1;
  private evolutionTween: RuntimeAnimation | null = null;
  private evolutionTransition: BattleEvolutionTransition | null = null;

  constructor(private readonly dependencies: BattleSceneStageAnimationsDependencies) {}

  get entrancePlaying(): boolean {
    return this.isEntrancePlaying;
  }

  get entranceProgress(): number {
    return this.currentEntranceProgress;
  }

  get capturePlaying(): boolean {
    return this.isCapturePlaying;
  }

  get evolutionPlaying(): boolean {
    return this.isEvolutionPlaying;
  }

  get blackoutPlaying(): boolean {
    return this.blackoutTween !== null;
  }

  get blackoutProgress(): number {
    return this.currentBlackoutProgress;
  }

  /** The evolution on screen, or null while none is playing. */
  get activeEvolution(): (BattleEvolutionTransition & { progress: number }) | null {
    return this.isEvolutionPlaying && this.evolutionTransition
      ? { ...this.evolutionTransition, progress: this.evolutionProgress }
      : null;
  }

  isPlaying(): boolean {
    return (
      this.isEntrancePlaying ||
      this.isCapturePlaying ||
      this.isEvolutionPlaying ||
      this.blackoutTween !== null
    );
  }

  reset(): void {
    this.stop();
    this.currentEntranceProgress = 1;
    this.isEntrancePlaying = false;
    this.captureProgress = 1;
    this.isCapturePlaying = false;
    this.captureAttempt = null;
    this.capturedBallAlpha = 1;
    this.currentBlackoutProgress = 0;
    this.evolutionProgress = 1;
    this.isEvolutionPlaying = false;
    this.evolutionTransition = null;
  }

  /** Stops every tween and leaves the last frame as it is; reset() clears it for the next battle. */
  stop(): void {
    this.entranceTween?.stop();
    this.entranceTween = null;
    this.captureTween?.stop();
    this.captureTween = null;
    this.capturedBallFadeTween?.stop();
    this.capturedBallFadeTween = null;
    this.evolutionTween?.stop();
    this.evolutionTween = null;
    this.blackoutTween?.stop();
    this.blackoutTween = null;
  }

  playEntrance(): void {
    this.entranceTween?.stop();
    this.currentEntranceProgress = 0;
    this.isEntrancePlaying = true;

    const tween = animateRuntimeValue({
      duration: BATTLE_ENTRANCE_TWEEN_MS,
      ease: "cubic-out",
      onUpdate: progress => {
        if (this.entranceTween !== tween) {
          return;
        }

        this.currentEntranceProgress = progress;
        this.dependencies.markPresentationDirty();
      },
      onComplete: () => {
        if (this.entranceTween !== tween) {
          return;
        }

        this.currentEntranceProgress = 1;
        this.isEntrancePlaying = false;
        this.entranceTween = null;
        this.dependencies.render();
      },
    });
    this.entranceTween = tween;
    this.dependencies.render();
  }

  finishEntrance(): void {
    this.entranceTween?.stop();
    this.entranceTween = null;
    this.currentEntranceProgress = 1;
    this.isEntrancePlaying = false;
  }

  playCapture(attempt: BattleCaptureAttempt): void {
    this.captureTween?.stop();
    this.capturedBallFadeTween?.stop();
    this.capturedBallFadeTween = null;
    this.capturedBallAlpha = 1;
    this.captureAttempt = attempt;
    this.captureProgress = 0;
    this.isCapturePlaying = true;

    const tween = animateRuntimeValue({
      duration: ROM_CAPTURE_ANIMATION_DURATION_MS,
      onUpdate: progress => {
        if (this.captureTween !== tween) {
          return;
        }

        this.captureProgress = progress;
        this.dependencies.markPresentationDirty();
      },
      onComplete: () => {
        if (this.captureTween !== tween) {
          return;
        }

        this.captureProgress = 1;
        this.isCapturePlaying = false;
        this.captureTween = null;
        this.dependencies.render();
      },
    });

    this.captureTween = tween;
    this.dependencies.render();
  }

  /** Runs once the "caught" message is done; the final confirmation does not wait for it. */
  fadeCapturedBall(): void {
    if (!this.captureAttempt?.caught || this.capturedBallFadeTween || this.capturedBallAlpha <= 0)
      return;
    const tween = animateRuntimeValue({
      duration: CAPTURED_BALL_FADE_MS,
      from: 1,
      to: 0,
      onUpdate: alpha => {
        if (this.capturedBallFadeTween !== tween) return;
        this.capturedBallAlpha = alpha;
        this.dependencies.markPresentationDirty();
      },
      onComplete: () => {
        if (this.capturedBallFadeTween === tween) this.capturedBallFadeTween = null;
      },
    });
    this.capturedBallFadeTween = tween;
  }

  playEvolution(fromPokemon: BattlePokemon, toPokemon: BattlePokemon): void {
    this.evolutionTween?.stop();
    this.evolutionTransition = { fromPokemon, toPokemon };
    this.evolutionProgress = 0;
    this.isEvolutionPlaying = true;

    const tween = animateRuntimeValue({
      duration: ROM_EVOLUTION_ANIMATION_DURATION_MS,
      onUpdate: progress => {
        if (this.evolutionTween !== tween) {
          return;
        }

        this.evolutionProgress = progress;
        this.dependencies.markPresentationDirty();
      },
      onComplete: () => {
        if (this.evolutionTween !== tween) {
          return;
        }

        this.evolutionProgress = 1;
        this.isEvolutionPlaying = false;
        this.evolutionTween = null;
        this.dependencies.render();
      },
    });

    this.evolutionTween = tween;
    this.dependencies.render();
  }

  /** The stage stays white until the battle is left. */
  playBlackout(): void {
    if (this.blackoutTween || this.currentBlackoutProgress >= 1) return;
    const tween = animateBattleBlackout({
      onUpdate: progress => {
        if (this.blackoutTween !== tween) return;
        this.currentBlackoutProgress = progress;
        this.dependencies.markPresentationDirty();
      },
      onComplete: () => {
        if (this.blackoutTween !== tween) return;
        this.blackoutTween = null;
        this.dependencies.render();
      },
    });
    this.blackoutTween = tween;
  }

  getCaptureOpponentRenderEffect(): { alpha: number; scale: number } {
    const attempt = this.captureAttempt;
    if (!attempt) return { alpha: 1, scale: 1 };
    const frame = resolveRomCaptureAnimationFrame(
      clampUnit(this.captureProgress),
      attempt.shakes,
      attempt.caught,
    );
    return { alpha: frame.opponentAlpha, scale: frame.opponentScale };
  }

  createCapturePresentation(targetBox: BattleRect): BattlePresentationState["capture"] {
    const attempt = this.captureAttempt;
    if (!attempt) {
      return null;
    }

    const progress = clampUnit(this.captureProgress);
    if ((!attempt.caught && progress >= 1) || this.capturedBallAlpha <= 0) {
      return null;
    }

    const frame = resolveRomCaptureAnimationFrame(progress, attempt.shakes, attempt.caught);
    const start = { x: 70, y: 126 };
    const impact = { x: targetBox.x, y: targetBox.y - 2 };
    // The sprite box sinks with the padding below each species, which could put the ball over the
    // player's HP box. The ground line is the same for every species.
    const groundY = BATTLE_LAYOUT.opponentSprite.y + BATTLE_LAYOUT.opponentSprite.height / 2 - 2;
    const landed = { x: targetBox.x, y: groundY };
    let ballX = landed.x;
    let ballY = landed.y;

    if (frame.stage === "throw") {
      const throwProgress = 1 - (1 - frame.stageProgress) ** 3;
      ballX = lerp(start.x, impact.x, throwProgress);
      ballY = lerp(start.y, impact.y, throwProgress) - Math.sin(frame.stageProgress * Math.PI) * 42;
    } else if (frame.stage === "absorb") {
      ballX = impact.x;
      ballY = impact.y;
    } else if (frame.stage === "fall") {
      const fallProgress = frame.stageProgress ** 2;
      ballX = lerp(impact.x, landed.x, fallProgress);
      ballY = lerp(impact.y, landed.y, fallProgress);
    } else {
      ballX += frame.shakeOffsetX;
      ballY += frame.bounceOffsetY + frame.shakeOffsetY;
    }

    return {
      ballAlpha: this.capturedBallAlpha,
      ballItemId: attempt.ballItemId,
      ballRotation: frame.ballRotation,
      ballX,
      ballY,
      caught: attempt.caught,
      resultProgress: frame.stage === "result" && progress < 1 ? frame.resultProgress : null,
      showBall: frame.showBall,
    };
  }
}
