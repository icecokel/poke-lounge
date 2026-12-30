import {
  BATTLE_MESSAGE_ANIMATION_POLL_MS,
  formatBattleFaintMessage,
  getAnnouncedStatus,
  getBattleCueDisplayMs,
  getBattleMessageDisplayMs,
  getHiddenTurnChange,
  hasStatusMessage,
  isHiddenAfterTurn,
  type BattlerForm,
} from "@poke-lounge/battle/battle-presentation";
import { BATTLE_HIT_TWEEN_MS, BATTLE_HP_DECREASE_TWEEN_MS } from "@poke-lounge/battle/timing";
import { playBattleHitSound } from "../battle/battle-audio";
import { createBattlerFormTracker } from "../battle/battler-form-presentation";
import {
  createAuthoritativeEffectSequence,
  createLocalEffectSequence,
  type BattleSendOut,
  type EffectHpTargets,
  type QueuedBattleStep,
} from "../battle/battle-effect-sequence";
import type { BattlePokemon, BattlePokemonStatus, BattleScreenState } from "../battle/battle-types";
import {
  animateBattleFaint,
  BATTLE_LEFT_FIELD_FRAME,
  getBattleFaintFrame,
  type BattleFaintFrame,
} from "../battle/faint-presentation";
import {
  getBattleEffectTiming,
  isEffectMessageDue,
  type ActiveBattleEffect,
} from "../battle/move-animation-model";
import { getRomHitFrame, ROM_HIT_DURATION_MS } from "../battle/rom-hit-animation";
import { BATTLE_SEND_OUT_ANIMATION_MS } from "../battle/send-out-presentation";
import { waitsForStatusMessage } from "../battle/status-presentation";
import { formatCannotActMessage, formatHpRestoredMessage } from "../i18n/runtime-game-localization";
import type { CompetitiveProjection } from "../network/local-preview-room";
import { animateRuntimeValue, clampUnit, type RuntimeAnimation } from "../runtime-animation";

type BattleHpSide = "player" | "opponent";
type BattleDisplayedHp = Record<BattleHpSide, number>;
type BattleDisplayedStatus = Record<BattleHpSide, BattlePokemonStatus>;
export const BATTLE_HP_SIDES = ["player", "opponent"] as const satisfies readonly BattleHpSide[];

interface BattleHitEffectState {
  progress: number;
  startedCount: number;
  tween: RuntimeAnimation | null;
}

interface BattleFaintState {
  side: BattleHpSide;
  elapsedMs: number;
  /** Server battles have no message queue, so the faint shows its own message. */
  message: string | null;
  tween: RuntimeAnimation | null;
}

type BattleHitEffects = Record<BattleHpSide, BattleHitEffectState>;

/** A Pokémon still on the field although the state already names the one replacing it. */
interface HeldCombatant {
  slotIndex: number;
  pokemon: BattlePokemon;
}

interface BattleSceneEffectsDependencies {
  getState(): BattleScreenState;
  getAuthoritativeProjection(): CompetitiveProjection | null;
  getSceneGeneration(): number;
  /** The Pokémon drawn on that side, which can be behind the final state of the turn. */
  getVisiblePokemon(side: BattleHpSide): BattlePokemon;
  /** The final HP of the turn, without growth that has not been reported yet. */
  getStateHp(side: BattleHpSide): number;
  /** The sentence about the Pokémon now drawn on that side. */
  getSendOutMessage(side: BattleHpSide): string;
  isSceneActive(): boolean;
  isSceneLifecycleCurrent(sceneGeneration: number): boolean;
  markPresentationDirty(): void;
  /** Every queued effect and faint of the shown state has finished. */
  onEffectsSettled(): void;
  prefersReducedMotion(): boolean;
  publishPresentation(): void;
  render(): void;
  scheduleMessageAutoAdvance(): void;
}

/** Owns the displayed HP and status, the hit reaction, fainting and the queue of effects. */
export class BattleSceneEffects {
  private displayedHp: BattleDisplayedHp = { player: 0, opponent: 0 };
  private displayedStatus: BattleDisplayedStatus = { player: "normal", opponent: "normal" };
  private readonly hpTweens: Partial<Record<BattleHpSide, RuntimeAnimation>> = {};
  private readonly statusCommitTweens: Partial<Record<BattleHpSide, RuntimeAnimation>> = {};
  private hitEffects: BattleHitEffects = createBattleHitEffects();
  private activeBattleEffect: ActiveBattleEffect | null = null;
  private battleEffectTween: RuntimeAnimation | null = null;
  private pendingBattleEffects: QueuedBattleStep[] = [];
  private entryThrowTween: RuntimeAnimation | null = null;
  private battleEffectSequence = 0;
  private seenAnimationTurn = 0;
  private effectHpTargets: EffectHpTargets | null = null;
  /** The sides whose Pokémon has been sent out so far in the turn being shown. */
  private sentOutSides = new Set<BattleHpSide>();
  private heldCombatants: Partial<Record<BattleHpSide, HeldCombatant>> = {};
  /** Set from the throw of the ball until the sentence has been up long enough. */
  private sendOutMessage: string | null = null;
  private authoritativeHitTargets = new Set<BattleHpSide>();
  private hpAnimationTargets: Partial<Record<BattleHpSide, number>> = {};
  private faint: BattleFaintState | null = null;
  private readonly leftField: Record<BattleHpSide, boolean> = { player: false, opponent: false };
  /** Off the field between the two turns of Dig and the like. */
  private hiddenSides: Record<BattleHpSide, boolean> = { player: false, opponent: false };
  private readonly forms = createBattlerFormTracker();
  /** Who has a doll or another form once the server's turn on screen is over. */
  private turnEndForms: Record<BattleHpSide, BattlerForm> | null = null;

  constructor(private readonly dependencies: BattleSceneEffectsDependencies) {}

  resetEffectSequence(): void {
    this.battleEffectSequence = 0;
  }

  markAnimationTurnSeen(turn: number): void {
    this.seenAnimationTurn = turn;
  }

  /** Must run before the controller replaces its state: the effects come from the difference. */
  prepareStateChange(nextState: BattleScreenState): QueuedBattleStep[] {
    const state = this.dependencies.getState();
    const projection = this.dependencies.getAuthoritativeProjection();
    if (!projection) {
      this.settleMessageStatuses(nextState);
      if (state.messageHpSnapshots?.[0] !== nextState.messageHpSnapshots?.[0])
        this.announceFormChange(nextState.messageQueue[0]);
    }
    const hasNewAuthoritativeTurn = projection && projection.currentTurn > this.seenAnimationTurn;
    const queuedEffects = projection
      ? hasNewAuthoritativeTurn
        ? createAuthoritativeEffectSequence(
            projection,
            state,
            { player: this.getShownSlot("player"), opponent: this.getShownSlot("opponent") },
            nextState,
          )
        : []
      : createLocalEffectSequence(state, nextState, this.displayedStatus);
    if (hasNewAuthoritativeTurn) {
      // After a skipped turn the HP on screen is too old to tell a lost turn from healing back to it,
      // and either side may have been sent out in that turn. So neither is said to have lost this one.
      const skippedTurn = projection.currentTurn > this.seenAnimationTurn + 1;
      this.sentOutSides = new Set(skippedTurn ? BATTLE_HP_SIDES : []);
      // Nor is it known who was hidden when this turn began; its end tells again.
      if (skippedTurn) this.hiddenSides = { player: false, opponent: false };
      // This turn can cut off the last one, whose end tells what its unshown part has changed.
      if (this.turnEndForms) this.forms.settle(this.turnEndForms);
      this.turnEndForms = readTurnEndForms(projection, nextState);
      if (skippedTurn && this.turnEndForms) this.forms.settle(this.turnEndForms);
      this.seenAnimationTurn = projection.currentTurn;
    }
    if (
      queuedEffects.length ||
      hasNewAuthoritativeTurn ||
      (!projection && state.messageHpSnapshots?.[0] !== nextState.messageHpSnapshots?.[0])
    ) {
      this.cancelBattleEffects();
    }
    return queuedEffects;
  }

  setAuthoritativeHitTargets(targets: readonly BattleHpSide[]): void {
    this.authoritativeHitTargets = new Set(targets);
  }

  /** Keeps the shown Pokémon on the field until its replacement is sent out by the queue. */
  holdCombatant(side: BattleHpSide, combatant: HeldCombatant): void {
    this.heldCombatants[side] = combatant;
  }

  getHeldCombatant(side: BattleHpSide): HeldCombatant | null {
    return this.heldCombatants[side] ?? null;
  }

  showSwitchedCombatant(side: BattleHpSide, hp: number, status: BattlePokemonStatus): void {
    delete this.heldCombatants[side];
    this.hpTweens[side]?.stop();
    delete this.hpTweens[side];
    this.displayedHp[side] = hp;
    this.displayedStatus[side] = status;
    this.leftField[side] = hp <= 0;
    this.hiddenSides[side] = false;
    this.forms.switchIn(side);
  }

  /** The battle is over: a doll or a copied form must not cover the evolved Pokémon. */
  clearForms(): void {
    this.forms.settle({
      player: { substitute: false, speciesId: null },
      opponent: { substitute: false, speciesId: null },
    });
  }

  getHiddenSides(): Readonly<Record<BattleHpSide, boolean>> {
    return this.hiddenSides;
  }

  /** What to draw for that side; one without HP is seen itself, without its doll, until it falls. */
  getShownForm(side: BattleHpSide): BattlerForm {
    const form = this.forms.getShown(side, this.activeBattleEffect);
    return this.getFaintFrame(side) || this.getDisplayedHpTarget(side) <= 0
      ? { ...form, substitute: false }
      : form;
  }

  /**
   * Takes over who is hidden after the turn, and who has a doll or another form. A local battle's
   * state holds the end of the turn from its first message on, so this waits until the last one is
   * gone. A server battle's state does so while its effects still play; playNextBattleEffect() asks
   * again after the last one.
   */
  syncFieldPresence(): void {
    if (this.activeBattleEffect || this.pendingBattleEffects.length || this.hasUnshownSendOut())
      return;
    const { gen4Requests, gen4Session, messageHpSnapshots } = this.dependencies.getState();
    if (messageHpSnapshots?.length) return;
    if (this.turnEndForms) this.forms.settle(this.turnEndForms);
    else this.forms.settleSession(gen4Session);
    this.hiddenSides = {
      player: isHiddenAfterTurn(gen4Requests?.[0], this.hiddenSides.player),
      opponent: isHiddenAfterTurn(gen4Requests?.[1], this.hiddenSides.opponent),
    };
  }

  playBattleEffects(queuedEffects: QueuedBattleStep[]): void {
    this.pendingBattleEffects = queuedEffects;
    if (this.isAuthoritative()) {
      this.cancelHpTweens();
      this.effectHpTargets = {
        player: { hp: this.displayedHp.player, status: this.displayedStatus.player },
        opponent: { hp: this.displayedHp.opponent, status: this.displayedStatus.opponent },
      };
    }
    this.playNextBattleEffect();
  }

  /** A battle opened on its result has no entrance, but drawing its Pokémon throws the balls. */
  playEntryThrow(): void {
    const tween = animateRuntimeValue({
      duration: BATTLE_SEND_OUT_ANIMATION_MS,
      onUpdate: () => {},
      onComplete: () => {
        // Leaving or restarting the battle runs cancelBattleEffects(), which stops and clears this.
        if (this.entryThrowTween !== tween) return;
        this.entryThrowTween = null;
        this.dependencies.render();
        this.dependencies.onEffectsSettled();
      },
    });
    this.entryThrowTween = tween;
  }

  /** Stops the HP, status and hit tweens; cancelBattleEffects() stops the effect queue. */
  cancelDisplayTweens(): void {
    this.cancelHpTweens();
    this.cancelStatusCommitTweens();
    this.cancelHitTweens();
  }

  isPlaying(): boolean {
    return (
      Boolean(this.activeBattleEffect) ||
      this.entryThrowTween !== null ||
      this.sendOutMessage !== null ||
      this.faint !== null ||
      this.isHpAnimationPlaying() ||
      this.isHitAnimationPlaying() ||
      this.isStatusCommitPlaying()
    );
  }

  getActiveEffect(): ActiveBattleEffect | null {
    return this.activeBattleEffect;
  }

  getEffectStartedCount(): number {
    return this.battleEffectSequence;
  }

  getDisplayedHp(side: BattleHpSide): number {
    return this.displayedHp[side];
  }

  getDisplayedStatus(side: BattleHpSide): BattlePokemonStatus {
    return this.displayedStatus[side];
  }

  /** Null while the Pokémon stands on the field, even at 0 HP before its faint begins. */
  getFaintFrame(side: BattleHpSide): BattleFaintFrame | null {
    if (this.leftField[side]) return BATTLE_LEFT_FIELD_FRAME;
    return this.faint?.side === side
      ? getBattleFaintFrame(this.faint.elapsedMs, this.dependencies.prefersReducedMotion())
      : null;
  }

  getFaintMessage(): string | null {
    return this.faint?.message ?? null;
  }

  getSendOutMessage(): string | null {
    return this.sendOutMessage;
  }

  /** The queued "fainted" message waits until the Pokémon and its HP box are gone. */
  isFaintMessageWaiting(): boolean {
    const message = this.dependencies.getState().messageQueue[0];
    return (
      !this.isAuthoritative() &&
      (this.faint !== null || this.isHpAnimationPlaying()) &&
      BATTLE_HP_SIDES.some(
        side => !this.leftField[side] && message === this.getFaintMessageOf(side),
      )
    );
  }

  /** The running turn still has to show a Pokémon fainting. */
  hasUnshownFaint(): boolean {
    const state = this.dependencies.getState();
    return (
      this.faint !== null ||
      // Only these two go on to the faint and onEffectsSettled(); a hit or status animation does not.
      ((this.activeBattleEffect !== null || this.isHpAnimationPlaying()) &&
        BATTLE_HP_SIDES.some(side => !this.leftField[side] && state[side].pokemon.currentHp <= 0))
    );
  }

  /** The running turn still has to send out a Pokémon, or is showing it. */
  hasUnshownSendOut(): boolean {
    return (
      this.entryThrowTween !== null ||
      this.sendOutMessage !== null ||
      this.pendingBattleEffects.some(step => "sendOut" in step)
    );
  }

  isHealing(side: BattleHpSide): boolean {
    return this.getDisplayedHpTarget(side) > this.displayedHp[side];
  }

  showStateWithoutAnimation(): void {
    this.cancelBattleEffects();
    this.heldCombatants = {};
    this.cancelHpTweens();
    this.cancelStatusCommitTweens();
    this.resetHitEffects();
    this.syncDisplayedHpToState();
    this.syncDisplayedStatusToState();
    for (const side of BATTLE_HP_SIDES) this.leftField[side] = this.displayedHp[side] <= 0;
    this.hiddenSides = { player: false, opponent: false };
    this.forms.reset();
    const projection = this.dependencies.getAuthoritativeProjection();
    this.turnEndForms = projection
      ? readTurnEndForms(projection, this.dependencies.getState())
      : null;
    this.syncFieldPresence();
  }

  syncDisplayedHpTargets({ animateHpDecrease }: { animateHpDecrease: boolean }): void {
    const announced = this.isAuthoritative() ? null : this.findAnnouncedStatus();
    // The sleep icon follows its message; settleMessageStatuses() adds it.
    if (announced && announced.status !== "asleep")
      this.displayedStatus[announced.side] = announced.status;
    BATTLE_HP_SIDES.forEach(side => {
      const targetHp = this.getDisplayedHpTarget(side);
      const targetStatus = this.getDisplayedStatusTarget(side);
      const displayedHp = Number.isFinite(this.displayedHp[side])
        ? this.displayedHp[side]
        : targetHp;
      if (targetHp > 0) this.leftField[side] = false;
      const existingTween = this.hpTweens[side];
      const existingStatusCommitTween = this.statusCommitTweens[side];
      // A duplicate server projection must not restart a running hit/HP animation, and a move
      // animation shorter than the drain must not cut it off. The drain also sets the status.
      if (existingTween && this.hpAnimationTargets[side] === targetHp) return;
      this.hpAnimationTargets[side] = targetHp;

      if (existingTween) {
        delete this.hpTweens[side];
        existingTween.stop();
      }
      if (existingStatusCommitTween) {
        delete this.statusCommitTweens[side];
        existingStatusCommitTween.stop();
      }

      if (animateHpDecrease && targetHp !== displayedHp) {
        const attackHit = targetHp < displayedHp && this.shouldPlayAttackHitSound(side);
        const hitDelay = attackHit ? ROM_HIT_DURATION_MS : 0;
        if (attackHit) this.playHitAnimation(side);
        if (attackHit) {
          playBattleHitSound();
        }
        const tween = animateRuntimeValue({
          from: 0,
          to: 1,
          duration: BATTLE_HP_DECREASE_TWEEN_MS + hitDelay,
          ease: "linear",
          onUpdate: value => {
            if (this.hpTweens[side] !== tween) {
              return;
            }

            const hpProgress = clampUnit(
              (value * (BATTLE_HP_DECREASE_TWEEN_MS + hitDelay) - hitDelay) /
                BATTLE_HP_DECREASE_TWEEN_MS,
            );
            this.displayedHp[side] =
              displayedHp + (targetHp - displayedHp) * (1 - (1 - hpProgress) ** 3);
            this.dependencies.markPresentationDirty();
          },
          onComplete: () => {
            if (this.hpTweens[side] !== tween) {
              return;
            }

            this.displayedHp[side] = targetHp;
            // Read now: the sentence about a status can have appeared during the drain.
            this.displayedStatus[side] = this.getDisplayedStatusTarget(side);
            delete this.hpTweens[side];
            if (!this.activeBattleEffect) this.playDueFaint();
            this.dependencies.render();
          },
        });
        this.hpTweens[side] = tween;
        return;
      }

      this.displayedHp[side] = targetHp;
      if (animateHpDecrease && targetStatus !== this.displayedStatus[side]) {
        this.deferDisplayedStatus(side, targetStatus);
        return;
      }
      this.displayedStatus[side] = targetStatus;
    });
    if (!this.activeBattleEffect) this.playDueFaint();
  }

  cancelBattleEffects(): void {
    this.battleEffectTween?.stop();
    this.battleEffectTween = null;
    this.entryThrowTween?.stop();
    this.entryThrowTween = null;
    this.activeBattleEffect = null;
    this.sendOutMessage = null;
    // Held Pokémon need no reset: a server state waits for pending send-outs, a restart clears them.
    this.pendingBattleEffects = [];
    this.effectHpTargets = null;
    if (this.faint) {
      this.leftField[this.faint.side] = true;
      this.faint.tween?.stop();
      this.faint = null;
    }
  }

  getHitRenderEffect(side: BattleHpSide): { alpha: number; offsetX: number } {
    const effect = this.hitEffects[side];
    if (!effect.tween) return { alpha: 1, offsetX: 0 };
    return getRomHitFrame(
      effect.progress * ROM_HIT_DURATION_MS,
      this.dependencies.prefersReducedMotion(),
    );
  }

  private announceFormChange(message: string | undefined): void {
    this.forms.announce(message, {
      player: this.dependencies.getVisiblePokemon("player").name,
      opponent: this.dependencies.getVisiblePokemon("opponent").name,
    });
  }

  private getVisibleSpeciesIds(): Record<BattleHpSide, number> {
    return {
      player: this.dependencies.getVisiblePokemon("player").speciesId,
      opponent: this.dependencies.getVisiblePokemon("opponent").speciesId,
    };
  }

  private isAuthoritative(): boolean {
    return Boolean(this.dependencies.getAuthoritativeProjection());
  }

  private getShownSlot(side: BattleHpSide): number {
    return (
      this.heldCombatants[side]?.slotIndex ??
      this.dependencies.getState()[side].activePartySlotIndex
    );
  }

  private syncDisplayedHpToState(): void {
    this.displayedHp = {
      player: this.dependencies.getStateHp("player"),
      opponent: this.dependencies.getStateHp("opponent"),
    };
  }

  private syncDisplayedStatusToState(): void {
    this.displayedStatus = {
      player: this.getStateStatus("player"),
      opponent: this.getStateStatus("opponent"),
    };
  }

  private cancelHpTweens(): void {
    BATTLE_HP_SIDES.forEach(side => {
      const tween = this.hpTweens[side];
      delete this.hpTweens[side];
      tween?.stop();
    });
  }

  private cancelStatusCommitTweens(): void {
    BATTLE_HP_SIDES.forEach(side => {
      const tween = this.statusCommitTweens[side];
      delete this.statusCommitTweens[side];
      tween?.stop();
    });
  }

  /**
   * Closes the message that is about to be replaced. An icon still waiting for a sentence that
   * never came is corrected before the next animation, on a switch and at the end of the turn.
   */
  private settleMessageStatuses(nextState: BattleScreenState): void {
    const snapshot = this.dependencies.getState().messageHpSnapshots?.[0];
    const nextSnapshot = nextState.messageHpSnapshots?.[0];
    if (!snapshot || snapshot === nextSnapshot) return;
    const announced = this.findAnnouncedStatus();
    if (announced) this.displayedStatus[announced.side] = announced.status;
    if (
      nextSnapshot &&
      !nextSnapshot.animation &&
      nextSnapshot.playerPartySlotIndex === snapshot.playerPartySlotIndex &&
      nextSnapshot.opponentPartySlotIndex === snapshot.opponentPartySlotIndex
    )
      return;
    this.displayedStatus = { player: snapshot.playerStatus, opponent: snapshot.opponentStatus };
  }

  /** The status change reported by the message on screen. */
  private findAnnouncedStatus(): { side: BattleHpSide; status: BattlePokemonStatus } | null {
    const { messageQueue, messageHpSnapshots } = this.dependencies.getState();
    const message = messageQueue[0];
    const snapshot = messageHpSnapshots?.[0];
    if (!message || !snapshot) return null;
    const changes = BATTLE_HP_SIDES.flatMap(side => {
      const status = getAnnouncedStatus(message, this.dependencies.getVisiblePokemon(side).name);
      const target = side === "player" ? snapshot.playerStatus : snapshot.opponentStatus;
      // A cure can also be about a benched Pokémon of the same name.
      if (!status || (status === "normal" && target === this.displayedStatus[side])) return [];
      return [{ side, status, matches: status === target }];
    });
    if (changes.length <= 1) return changes[0] ?? null;
    // Both sides can use the same species; then the resulting status tells them apart. If both
    // have it, the side that does not show it yet is the one that changed.
    const matching = changes.filter(change => change.matches);
    return (
      matching.find(change => change.status !== this.displayedStatus[change.side]) ??
      matching[0] ??
      null
    );
  }

  private deferDisplayedStatus(side: BattleHpSide, targetStatus: BattlePokemonStatus): void {
    const tween = animateRuntimeValue({
      duration: BATTLE_HIT_TWEEN_MS,
      onUpdate: () => {},
      onComplete: () => {
        if (this.statusCommitTweens[side] !== tween) {
          return;
        }

        this.displayedStatus[side] = targetStatus;
        delete this.statusCommitTweens[side];
        this.dependencies.render();
      },
    });

    this.statusCommitTweens[side] = tween;
  }

  /**
   * Starts the faint of a Pokémon whose HP has drained. A local turn first shows its critical
   * and effectiveness messages, so the faint waits until its own message is the next one.
   * Without such a message in the queue (index -1) there is nothing to wait for.
   */
  private playDueFaint(): boolean {
    if (this.faint || this.isHpAnimationPlaying()) return false;
    const authoritative = this.isAuthoritative();
    const { messageQueue } = this.dependencies.getState();
    const side = BATTLE_HP_SIDES.find(
      side =>
        !this.leftField[side] &&
        this.displayedHp[side] <= 0 &&
        (authoritative || messageQueue.indexOf(this.getFaintMessageOf(side)) <= 0),
    );
    if (!side) return false;

    const generation = this.dependencies.getSceneGeneration();
    const faint: BattleFaintState = { side, elapsedMs: 0, message: null, tween: null };
    const isCurrent = () =>
      this.faint === faint && this.dependencies.isSceneLifecycleCurrent(generation);
    this.faint = faint;
    faint.tween = animateBattleFaint({
      speciesId: this.dependencies.getVisiblePokemon(side).speciesId,
      onUpdate: elapsedMs => {
        if (!isCurrent()) return;
        faint.elapsedMs = elapsedMs;
        this.dependencies.markPresentationDirty();
      },
      onComplete: () => {
        if (!isCurrent()) return;
        this.leftField[side] = true;
        if (!authoritative) {
          // The message timer of a local battle polls isPlaying() and goes on by itself
          // (scheduleBattleMessageAutoAdvance). Only server battles hold back a state.
          this.faint = null;
          this.dependencies.render();
          return;
        }
        faint.message = this.getFaintMessageOf(side);
        faint.tween = animateRuntimeValue({
          duration: getBattleMessageDisplayMs(faint.message),
          onUpdate: () => {},
          onComplete: () => {
            if (!isCurrent()) return;
            this.faint = null;
            this.playNextBattleEffect();
          },
        });
        this.dependencies.render();
      },
    });
    return true;
  }

  private getFaintMessageOf(side: BattleHpSide): string {
    return formatBattleFaintMessage(this.dependencies.getVisiblePokemon(side).name);
  }

  /** Server damage events omit the cause. Confusion can end a hidden move; poison need not.
   * Reveal only when the same Pokémon can choose again and has no attack left to show. */
  private hasReleasedHiddenMove(side: BattleHpSide): boolean {
    const request = this.dependencies.getState().gen4Requests?.[side === "player" ? 0 : 1];
    if (request?.kind !== "move" || isHiddenAfterTurn(request, true)) return false;
    return !this.pendingBattleEffects.some(step =>
      "sendOut" in step
        ? step.sendOut.side === side
        : step.cue.source === side && step.cue.kind === "move",
    );
  }

  private playNextBattleEffect(): void {
    const next = this.pendingBattleEffects[0];
    const isSameAttack = next !== undefined && "cue" in next && next.beforeFaint;
    // The previous effect stays active meanwhile, which keeps its message on screen.
    if (
      !isSameAttack &&
      this.isAuthoritative() &&
      this.dependencies.isSceneActive() &&
      this.playDueFaint()
    ) {
      this.dependencies.render();
      return;
    }
    const entry = this.pendingBattleEffects.shift();
    if (!entry || !this.dependencies.isSceneActive()) {
      this.battleEffectTween = null;
      this.effectHpTargets = null;
      this.authoritativeHitTargets.clear();
      if (!this.dependencies.isSceneActive()) {
        this.activeBattleEffect = null;
        return;
      }
      // A Pokémon that fainted by its own move only reaches 0 HP in the final state.
      this.syncDisplayedHpTargets({ animateHpDecrease: false });
      if (this.playDueFaint() && this.isAuthoritative()) {
        this.dependencies.render();
        return;
      }
      this.activeBattleEffect = null;
      this.syncFieldPresence();
      this.dependencies.render();
      this.dependencies.scheduleMessageAutoAdvance();
      if (!this.faint) this.dependencies.onEffectsSettled();
      return;
    }
    if ("sendOut" in entry) {
      this.playSendOut(entry.sendOut);
      return;
    }
    const source = entry.cue.source;
    const previousHp = this.effectHpTargets?.[source].hp;
    const nextHp = entry.targets?.[source]?.hp;
    const isStatusEvent =
      entry.cue.kind === "status" &&
      !entry.cue.effectMessage &&
      previousHp != null &&
      nextHp != null;
    const healed = isStatusEvent && nextHp > previousHp;
    // The engine reports a status event only for damage, healing and a lost turn, so one without an HP
    // change is a lost turn. One just sent out has none to lose: Healing Wish also reports full HP.
    const lostTurn =
      isStatusEvent &&
      nextHp === previousHp &&
      entry.cue.damage === 0 &&
      !this.sentOutSides.has(source);
    const { name } = this.dependencies.getVisiblePokemon(source);
    const cue = healed
      ? { ...entry.cue, status: "normal" as const, effectMessage: formatHpRestoredMessage(name) }
      : lostTurn
        ? { ...entry.cue, effectMessage: formatCannotActMessage(name, entry.cue.status) }
        : entry.cue;
    const interrupted =
      this.hiddenSides[source] &&
      this.isAuthoritative() &&
      (lostTurn || (isStatusEvent && cue.damage > 0 && this.hasReleasedHiddenMove(source)));
    const hiddenTurn = interrupted
      ? "return"
      : getHiddenTurnChange(
          cue,
          this.hiddenSides[source],
          // The queue of a server battle only holds notices; what the engine said is in the effect. An
          // attack, as all hidden moves are, has no effectMessage: createAuthoritativeEffectSequence()
          // puts all that follows "X's move!" in resultMessages. So the first place is empty for it, and
          // both lists have the same order.
          this.isAuthoritative()
            ? [cue.effectMessage ?? "", ...(entry.resultMessages ?? [])]
            : this.dependencies.getState().messageQueue,
        );
    if (hiddenTurn) this.hiddenSides[source] = hiddenTurn === "leave";
    const effect: ActiveBattleEffect = {
      key: ++this.battleEffectSequence,
      cue,
      progress: 0,
      hiddenTurn,
      formChange: this.forms.startEffect(cue, this.getVisibleSpeciesIds()),
    };
    this.activeBattleEffect = effect;
    const timing = getBattleEffectTiming(cue);
    const generation = this.dependencies.getSceneGeneration();
    let impacted = false;
    let effectMessageShown = false;
    // Attacks report no status in a server battle, so only a cue with the sentence waits for it.
    const statusWaits = this.isAuthoritative() && hasStatusMessage(entry.cue.effectMessage);
    const showCueStatus = (includeSleep: boolean) => {
      if (!this.effectHpTargets || !entry.targets) return;
      for (const side of BATTLE_HP_SIDES) {
        const status = entry.targets[side]?.status;
        // A faint shows with the HP drain, and sleep only after its message.
        if (!status || status === "fainted" || (status === "asleep" && !includeSleep)) continue;
        this.effectHpTargets[side] = { ...this.effectHpTargets[side], status };
        this.displayedStatus[side] = status;
      }
    };
    const tween = animateRuntimeValue({
      duration: timing.durationMs,
      onUpdate: progress => {
        if (
          this.battleEffectTween !== tween ||
          !this.dependencies.isSceneLifecycleCurrent(generation)
        )
          return;
        effect.progress = progress;
        if (!impacted && progress >= timing.impact) {
          impacted = true;
          if (this.effectHpTargets && entry.targets) {
            for (const side of BATTLE_HP_SIDES) {
              const target = entry.targets[side];
              if (!target) continue;
              const shown = this.effectHpTargets[side].status;
              this.effectHpTargets[side] =
                statusWaits && target.status !== "fainted" ? { ...target, status: shown } : target;
            }
          }
          this.authoritativeHitTargets.clear();
          if (
            this.isAuthoritative() &&
            entry.cue.kind === "move" &&
            entry.cue.hit &&
            entry.cue.damage > 0
          )
            this.authoritativeHitTargets.add(entry.cue.target);
          this.syncDisplayedHpTargets({ animateHpDecrease: true });
        }
        if (!effectMessageShown && entry.cue.effectMessage && isEffectMessageDue(effect)) {
          effectMessageShown = true;
          if (statusWaits) showCueStatus(false);
          this.dependencies.render();
        }
        this.dependencies.markPresentationDirty();
      },
      onComplete: () => {
        if (
          this.battleEffectTween !== tween ||
          !this.dependencies.isSceneLifecycleCurrent(generation)
        )
          return;
        const finish = () => {
          if (statusWaits) showCueStatus(true);
          this.battleEffectTween = null;
          this.playNextBattleEffect();
        };
        // A local battle's message queue keeps its own display time.
        if (!this.isAuthoritative()) return finish();
        // Nothing is timed twice: the sentences of a server turn are only in its cues, and the message
        // queue holds waiting notices and the result (authoritative-battle-adapter.ts).
        const resultMessages = [...(entry.resultMessages ?? [])];
        const holdMessage = () => {
          // The message stays up after the HP drain. Asking again, instead of waiting to be called,
          // goes on however the drain ended; a drain never lasts longer than its tween.
          const draining = BATTLE_HP_SIDES.some(side => this.hpTweens[side]);
          const hold = animateRuntimeValue({
            duration: draining
              ? BATTLE_MESSAGE_ANIMATION_POLL_MS
              : effect.resultMessage
                ? getBattleMessageDisplayMs(effect.resultMessage)
                : getBattleCueDisplayMs(cue),
            onUpdate: () => {},
            onComplete: () => {
              if (
                this.battleEffectTween !== hold ||
                !this.dependencies.isSceneLifecycleCurrent(generation)
              )
                return;
              if (draining) return holdMessage();
              const resultMessage = resultMessages.shift();
              if (!resultMessage) return finish();
              if (statusWaits) showCueStatus(true);
              // The effect stays active, so a faint or the next state still waits for these.
              effect.resultMessage = resultMessage;
              this.announceFormChange(resultMessage);
              holdMessage();
              this.dependencies.render();
            },
          });
          this.battleEffectTween = hold;
        };
        holdMessage();
      },
    });
    this.battleEffectTween = tween;
    this.dependencies.render();
  }

  /**
   * battle-screen.tsx keys the Pokémon by its slot, so drawing the new one starts the ball throw, a
   * CSS animation of fixed length. Two send-outs take about 2.3 of the 30 seconds for a turn.
   */
  private playSendOut({ side, slotIndex, hp, status }: BattleSendOut): void {
    const combatant = this.dependencies.getState()[side];
    this.activeBattleEffect = null;
    this.showSwitchedCombatant(side, hp, status);
    // Roar can also drag out a Pokémon that had only just been sent out.
    const replacedLater =
      slotIndex !== combatant.activePartySlotIndex &&
      combatant.party.find(slot => slot.slotIndex === slotIndex)?.pokemon;
    if (replacedLater) this.holdCombatant(side, { slotIndex, pokemon: replacedLater });
    if (this.effectHpTargets) this.effectHpTargets[side] = { hp, status };
    this.sentOutSides.add(side);

    const generation = this.dependencies.getSceneGeneration();
    const message = this.dependencies.getSendOutMessage(side);
    this.sendOutMessage = message;
    const tween = animateRuntimeValue({
      duration: BATTLE_SEND_OUT_ANIMATION_MS + getBattleMessageDisplayMs(message),
      onUpdate: () => {},
      onComplete: () => {
        if (
          this.battleEffectTween !== tween ||
          !this.dependencies.isSceneLifecycleCurrent(generation)
        )
          return;
        this.sendOutMessage = null;
        this.battleEffectTween = null;
        this.playNextBattleEffect();
      },
    });
    this.battleEffectTween = tween;
    this.dependencies.render();
  }

  private resetHitEffects(): void {
    this.cancelHitTweens();
    this.hitEffects = createBattleHitEffects();
  }

  private cancelHitTweens(): void {
    BATTLE_HP_SIDES.forEach(side => {
      const hitEffect = this.hitEffects[side];
      const tween = hitEffect?.tween;

      if (hitEffect) {
        hitEffect.tween = null;
      }
      tween?.stop();
    });
  }

  private playHitAnimation(side: BattleHpSide): void {
    const hitEffect = this.hitEffects[side];

    hitEffect.tween?.stop();
    hitEffect.progress = 0;
    hitEffect.startedCount += 1;

    const tween = animateRuntimeValue({
      duration: ROM_HIT_DURATION_MS,
      ease: "linear",
      onUpdate: progress => {
        if (hitEffect.tween !== tween) {
          return;
        }

        hitEffect.progress = progress;
        this.dependencies.markPresentationDirty();
      },
      onComplete: () => {
        if (hitEffect.tween !== tween) {
          return;
        }

        hitEffect.progress = 0;
        hitEffect.tween = null;
        this.dependencies.publishPresentation();
      },
    });

    hitEffect.tween = tween;
  }

  private getStateStatus(side: BattleHpSide): BattlePokemonStatus {
    return side === "player"
      ? this.dependencies.getState().player.pokemon.status
      : this.dependencies.getState().opponent.pokemon.status;
  }

  private getDisplayedHpTarget(side: BattleHpSide): number {
    if (this.effectHpTargets)
      return Math.max(
        0,
        Math.min(this.dependencies.getVisiblePokemon(side).maxHp, this.effectHpTargets[side].hp),
      );
    const messageHpSnapshot = this.dependencies.getState().messageHpSnapshots?.[0];

    if (!messageHpSnapshot) {
      return this.dependencies.getStateHp(side);
    }

    return side === "player"
      ? messageHpSnapshot.playerCurrentHp
      : messageHpSnapshot.opponentCurrentHp;
  }

  private getDisplayedStatusTarget(side: BattleHpSide): BattlePokemonStatus {
    if (this.effectHpTargets) return this.effectHpTargets[side].status;
    const messageHpSnapshot = this.dependencies.getState().messageHpSnapshots?.[0];

    if (!messageHpSnapshot) {
      return this.getStateStatus(side);
    }

    const status =
      side === "player" ? messageHpSnapshot.playerStatus : messageHpSnapshot.opponentStatus;
    const shown = this.displayedStatus[side];
    return waitsForStatusMessage(shown, status, messageHpSnapshot.animation) ? shown : status;
  }

  private shouldPlayAttackHitSound(side: BattleHpSide): boolean {
    const attackHitTarget = this.dependencies.getState().messageHpSnapshots?.[0]?.attackHitTarget;

    return attackHitTarget === side || this.authoritativeHitTargets.has(side);
  }

  private isHpAnimationPlaying(): boolean {
    return BATTLE_HP_SIDES.some(side => {
      return Boolean(this.hpTweens[side]);
    });
  }

  private isStatusCommitPlaying(): boolean {
    return BATTLE_HP_SIDES.some(side => {
      return Boolean(this.statusCommitTweens[side]);
    });
  }

  private isHitAnimationPlaying(): boolean {
    if (this.activeBattleEffect) return true;
    return BATTLE_HP_SIDES.some(side => {
      return Boolean(this.hitEffects[side].tween);
    });
  }
}

function createBattleHitEffects(): BattleHitEffects {
  return {
    opponent: {
      progress: 0,
      startedCount: 0,
      tween: null,
    },
    player: {
      progress: 0,
      startedCount: 0,
      tween: null,
    },
  };
}

function readTurnEndForms(
  { currentState }: CompetitiveProjection,
  { player, opponent }: BattleScreenState,
): Record<BattleHpSide, BattlerForm> | null {
  const forms = currentState.lastTurnPresentation?.forms;
  const own = forms?.[player.playerId];
  const other = forms?.[opponent.playerId];
  return own && other ? { player: own, opponent: other } : null;
}
