import { recordPlayStep } from "@/lib/client-diagnostics";
import {
  applyPlayerInput,
  getPlayerChoices,
  startLeagueMatch,
  type LeagueMatchInit,
  type LeagueMatchProgress,
} from "@poke-lounge/battle/league/match";
import { BATTLE_END_CONFIRM_MESSAGE } from "@poke-lounge/battle/adventure/battle/battle-logic";
import {
  createBlackoutMessages,
  isBlackoutMessage,
  TRAINER_BATTLE_RUN_MESSAGE,
} from "@poke-lounge/battle/adventure/battle/battle-texts";
import { getAutomaticFightAction, isGen4MoveUsable } from "@poke-lounge/battle/gen4/request";
import { toHpSnapshot } from "@poke-lounge/battle/gen4/adventure";
import type { Gen4Party } from "@poke-lounge/battle/gen4/types";
import { BATTLE_ENTRANCE_TWEEN_MS, BATTLE_HP_DECREASE_TWEEN_MS } from "@poke-lounge/battle/timing";
import {
  BATTLE_MESSAGE_ANIMATION_POLL_MS,
  getAnnouncedStatus,
  getBattleMessageDisplayMs,
  getHiddenTurnChange,
  isBattleFaintMessage,
  isHiddenAfterTurn,
  isSilentBattleMessage,
} from "@poke-lounge/battle/battle-presentation";
import { getRuntimePokemonMoveDetails } from "@/components/poke-lounge/runtime/game/data/game-data-json";
import {
  createBattleCryTracker,
  playBattleCancelSound,
  playBattleConfirmSound,
  playBattleHitSound,
  playBattleTransitionSound,
  playWildBattleBgm,
  stopWildBattleBgm,
} from "@/components/poke-lounge/runtime/game/battle/battle-audio";
import { getBattlePokemonAssets } from "@/components/poke-lounge/runtime/game/battle/battle-pokemon-assets";
import {
  createBattlerFormTracker,
  getBattlerFormSprite,
} from "@/components/poke-lounge/runtime/game/battle/battler-form-presentation";
import { getBattleExperienceProgress } from "@/components/poke-lounge/runtime/game/battle/battle-experience";
import {
  animateBattleFaint,
  BATTLE_LEFT_FIELD_FRAME,
  getBattleFaintFrame,
} from "@/components/poke-lounge/runtime/game/battle/faint-presentation";
import { waitsForStatusMessage } from "@/components/poke-lounge/runtime/game/battle/status-presentation";
import {
  animateBattleBlackout,
  getBattleBlackoutAlpha,
} from "@/components/poke-lounge/runtime/game/battle/blackout-presentation";
import { getBattleIntroDurationMs } from "@/components/poke-lounge/runtime/game/battle/battle-intro";
import {
  getRomHitFrame,
  ROM_HIT_DURATION_MS,
} from "@/components/poke-lounge/runtime/game/battle/rom-hit-animation";
import {
  createLocalEffectSequence,
  type QueuedBattleEffect,
} from "@/components/poke-lounge/runtime/game/battle/battle-effect-sequence";
import { ROM_EVOLUTION_ANIMATION_DURATION_MS } from "@/components/poke-lounge/runtime/game/battle/evolution-presentation";
import {
  getBattleEffectTiming,
  type ActiveBattleEffect,
} from "@/components/poke-lounge/runtime/game/battle/move-animation-model";
import {
  applyBattleEffectMotion,
  createEvolutionPresentation,
  getVisibleBoundsAlignedBattleSpriteRenderBox,
} from "@/components/poke-lounge/runtime/game/scenes/battle-scene";
import { hasPokeLoungeMobileFullscreenScene } from "@/components/poke-lounge/runtime/game/ui/mobile-ui-capability";
import {
  animateRuntimeValue,
  clampUnit,
  lerp,
  scheduleRuntimeTask,
  type RuntimeAnimation,
} from "@/components/poke-lounge/runtime/game/runtime-animation";
import {
  formatOwnSendOutMessage,
  formatTrainerSendOutMessage,
  localizePokemonName,
} from "@/components/poke-lounge/runtime/game/i18n/runtime-game-localization";
import { BATTLE_LAYOUT } from "@/components/poke-lounge/runtime/game/battle/battle-layout";
import { moveBattlePartySelection } from "@/components/poke-lounge/runtime/game/battle/battle-party-select";
import {
  getBattleMoveSelection,
  moveGridSelection,
  type InputDirection,
} from "@/components/poke-lounge/runtime/game/input/direction-input";
import { moveBattlePadCommandSelection } from "@/features/poke-lounge/presentation/battle/command-pad-model";
import { formatBattleOutcomeMessage } from "@/features/poke-lounge/presentation/battle/result-message";
import type { RuntimeKeyboard } from "@/components/poke-lounge/runtime/game/runtime-input";
import type {
  BattleCombatantPresentation,
  BattleEvolutionPresentation,
  BattleUiStore,
} from "@/components/poke-lounge/runtime/game/battle/battle-ui-store";
import type {
  MobileBattleUiAction,
  MobileBattleUiState,
} from "@/components/poke-lounge/runtime/game/ui/mobile-battle-ui";
import type {
  LeagueBattleEnding,
  LeagueBattleEndingStep,
  LeagueJudgedBattleProps,
  LeagueLocale,
} from "../contract";

type Phase = "command" | "move-select" | "party-select" | "resolving" | "ended";
const SIDES = [0, 1] as const;
type Side = (typeof SIDES)[number];
const SIDE_NAMES = ["player", "opponent"] as const;
type HpChange = { side: Side; from: number; to: number };
const COMMANDS = ["fight", "pokemon", "bag", "run"] as const;
/**
 * The engine logs the player's Pokémon first; in the original the opponent sends out first.
 * Display only: the result is measured from the inputs and the final parties, never from steps.
 */
function withOpponentSentOutFirst(progress: LeagueMatchProgress): LeagueMatchProgress {
  const [own, other, ...rest] = progress.steps;
  if (own?.event !== "switch-in" || other?.event !== "switch-in") return progress;
  return { ...progress, steps: [other, own, ...rest] };
}
export function createJudgedBattleController({
  init,
  locale,
  store,
  opponentName,
  growthPlayer,
  playerName,
  onFinished,
  onError,
}: {
  init: LeagueMatchInit;
  locale: LeagueLocale;
  store: BattleUiStore;
  opponentName: string;
  growthPlayer?: LeagueJudgedBattleProps["growthPlayer"];
  playerName?: LeagueJudgedBattleProps["playerName"];
  onFinished: LeagueJudgedBattleProps["onFinished"];
  onError(error: unknown): void;
}) {
  let progress = withOpponentSentOutFirst(startLeagueMatch(init));
  let visible: [Gen4Party, Gen4Party] = structuredClone(progress.frame.parties);
  let phase: Phase = "command";
  let message: string | null = null;
  let helpOpen = false;
  let selectedCommand = 0;
  const selectedMoveBySlot = new Map<number, number>();
  let selectedParty = 0;
  let stepIndex = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let transitionTimer: RuntimeAnimation | undefined;
  let entranceTween: RuntimeAnimation | undefined;
  let hpTween: RuntimeAnimation | undefined;
  let faintTween: RuntimeAnimation | undefined;
  let faint: { side: Side; elapsedMs: number } | null = null;
  let effectTween: RuntimeAnimation | undefined;
  let effect: ActiveBattleEffect | null = null;
  let effectCount = 0;
  let evolutionTween: RuntimeAnimation | undefined;
  let evolution: BattleEvolutionPresentation | null = null;
  /** How much of the active Pokémon's growth the messages after the battle have reported. */
  let reportedGrowth: "none" | "experience" | "all" = "none";
  let blackoutTween: RuntimeAnimation | undefined;
  let blackoutProgress = 0;
  let ending: LeagueBattleEnding | undefined;
  let entranceProgress = 0;
  let hitSide: Side | undefined;
  let hitElapsed = ROM_HIT_DURATION_MS;
  let disposed = false;
  let finished = false;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const displayedHp = SIDES.map(side => activeMember(side).currentHp!);
  const displayedStatus = SIDES.map(side => activeMember(side).status ?? "normal");
  /** The sleep icon appears once its message has been shown. */
  let fallingAsleep: Side | null = null;
  const leftField = SIDES.map(side => displayedHp[side] <= 0);
  /**
   * Off the field between the two turns of Dig and the like. Nobody is at first: startLeagueMatch()
   * always creates a new battle, also after leaving one, and its first steps are the send-outs.
   */
  const hiddenSides: [boolean, boolean] = [false, false];
  const forms = createBattlerFormTracker();
  const cries = createBattleCryTracker();
  function activeMember(side: Side) {
    const party = visible[side];
    return party.members.find(m => m.slotIndex === party.activeSlotIndex)!;
  }
  function getShownSpeciesIds() {
    return { player: activeMember(0).speciesId, opponent: activeMember(1).speciesId };
  }
  function getSelectedMoveIndex() {
    return selectedMoveBySlot.get(progress.frame.parties[0].activeSlotIndex) ?? 0;
  }
  function selectAvailableMove(selectable: readonly boolean[], direction?: InputDirection) {
    const index = getBattleMoveSelection(getSelectedMoveIndex(), selectable, direction);
    selectedMoveBySlot.set(progress.frame.parties[0].activeSlotIndex, index);
  }
  function isAnimating() {
    return Boolean(
      transitionTimer ||
      entranceTween ||
      hpTween ||
      faintTween ||
      effectTween ||
      evolutionTween ||
      blackoutTween,
    );
  }
  /** The player confirms a learned move and the end of the battle. */
  function needsConfirmation() {
    const step = ending?.steps[stepIndex - 1];
    return Boolean(step?.learnedMove) || step?.text === BATTLE_END_CONFIRM_MESSAGE;
  }
  function combatant(side: Side): BattleCombatantPresentation {
    const member = activeMember(side);
    const rect = side === 0 ? BATTLE_LAYOUT.playerSprite : BATTLE_LAYOUT.opponentSprite;
    const ownSprite = getBattlePokemonAssets(member.speciesId)[side === 0 ? "back" : "front"];
    const form = forms.getShown(SIDE_NAMES[side], effect);
    const { sprite, bounds } = getBattlerFormSprite(
      SIDE_NAMES[side],
      ownSprite,
      // One without HP is seen itself, without its doll, until it falls.
      member.currentHp === 0 ? { ...form, substitute: false } : form,
    );
    const box = getVisibleBoundsAlignedBattleSpriteRenderBox(rect, bounds);
    const entranceOffset = Math.round((1 - entranceProgress) * 18);
    const hit = getRomHitFrame(
      hitSide === side ? hitElapsed : ROM_HIT_DURATION_MS,
      reducedMotion.matches,
    );
    return {
      activeSlotIndex: member.slotIndex,
      currentHp: member.currentHp!,
      displayedHp: displayedHp[side],
      faint: leftField[side]
        ? BATTLE_LEFT_FIELD_FRAME
        : faint?.side === side
          ? getBattleFaintFrame(faint.elapsedMs, reducedMotion.matches)
          : null,
      healing: member.currentHp! > displayedHp[side],
      maxHp: member.maxHp!,
      level: member.level,
      gender: member.gender,
      name: member.name,
      displayName:
        side === 0
          ? (playerName ?? growthPlayer?.displayName ?? localizePokemonName(member.name, locale))
          : opponentName,
      experience: side === 0 ? getShownExperience(member.slotIndex) : undefined,
      status: displayedStatus[side],
      ownSprite,
      sprite: {
        ...box,
        x: box.x + (side === 0 ? -entranceOffset : entranceOffset) + hit.offsetX,
        sprite,
        alpha: (0.35 + entranceProgress * 0.65) * hit.alpha,
        tint: null,
      },
    };
  }
  /** The bar fills within the old level first; the rest shows with the level message. */
  function getShownExperience(slotIndex: number) {
    const find = (player: LeagueBattleEnding["player"]) =>
      player?.party.find(slot => slot.slotIndex === slotIndex)?.pokemon;
    const after = find(ending?.player);
    const before = find(growthPlayer) ?? after;
    if (!before) return undefined;
    if (!after || reportedGrowth === "none") return getBattleExperienceProgress(before);
    return getBattleExperienceProgress(
      reportedGrowth === "all" ? after : { ...before, experience: after.experience },
    );
  }
  function combatants() {
    const presentation = {
      entrance: { active: Boolean(entranceTween), progress: entranceProgress },
      player: combatant(0),
      opponent: combatant(1),
      effect,
      effectStartedCount: effectCount,
      blackout: getBattleBlackoutAlpha(blackoutProgress, reducedMotion.matches),
      evolution,
    };
    applyBattleEffectMotion(presentation, effect, reducedMotion.matches, {
      player: hiddenSides[0],
      opponent: hiddenSides[1],
    });
    return presentation;
  }
  function publishAnimationFrame() {
    const { presentation } = store.getSnapshot();
    if (presentation) store.publishPresentation({ ...presentation, ...combatants() });
  }
  function publish() {
    if (disposed) return;
    for (const side of [1, 0] as const) {
      const member = activeMember(side);
      cries.update(
        side === 0 ? "player" : "opponent",
        `${member.slotIndex}:${member.speciesId}`,
        member.currentHp! > 0 ? member.speciesId : null,
      );
    }
    const choices = getPlayerChoices(progress);
    const controls: MobileBattleUiState = {
      selectionKey: `${progress.inputs.length}:${phase}`,
      phase,
      message,
      canSubmitAction: !message && !finished && !isAnimating(),
      requiresConfirmation: needsConfirmation(),
      isAuthoritative: true,
      refusesRun: true,
      canCapture: false,
      isHelpOpen: helpOpen,
      isInputLocked: finished || isAnimating(),
      canGoBack:
        !message &&
        choices.kind === "move" &&
        (phase === "move-select" || phase === "party-select"),
      isForcedPartySwitch: choices.kind === "switch",
      moveReplacement: null,
      learnedMove: ending && message ? ending.steps[stepIndex - 1]?.learnedMove : null,
      commands: COMMANDS.map((id, i) => ({
        id,
        selected: i === selectedCommand,
      })),
      moves:
        choices.kind === "move"
          ? choices.moves.map((move, index) => {
              const details = getRuntimePokemonMoveDetails(move.moveId);
              return {
                id: move.moveId,
                index,
                name: details?.name ?? `#${move.moveId}`,
                pp: move.pp,
                maxPp: move.maxPp,
                type: details?.typeName ?? "",
                power: details?.power ?? 0,
                accuracy: details?.accuracy ?? 0,
                category: details?.category ?? "status",
                effectCode: details?.effectCode ?? 0,
                effectChance: details?.effectChance ?? 0,
                effectNotice: null,
                selected: index === getSelectedMoveIndex(),
                disabled: !isGen4MoveUsable(move),
              };
            })
          : [],
      party: progress.frame.parties[0].members.map(member => ({
        slotIndex: member.slotIndex,
        gender: member.gender,
        name: member.name,
        level: member.level,
        currentHp: member.currentHp!,
        maxHp: member.maxHp!,
        status: member.status ?? "normal",
        selected: member.slotIndex === selectedParty,
        isCurrent: member.slotIndex === progress.frame.parties[0].activeSlotIndex,
        isFainted: member.currentHp! <= 0,
        isEmpty: false,
        canSwitch: choices.kind !== "none" && choices.switchSlots.includes(member.slotIndex),
        sprite: getBattlePokemonAssets(member.speciesId).front,
      })),
    };
    const slots = visible[1].members.map(member => {
      const active = member.slotIndex === visible[1].activeSlotIndex;
      const fainted = (active ? displayedHp[1] : member.currentHp!) <= 0;
      return { slotIndex: member.slotIndex, fainted, active: active && !fainted };
    });
    store.publish({
      controls,
      presentation: {
        phase,
        message,
        // A trainer's Pokémon would be sent out again when the stage returns from an evolution,
        // which only a won battle can show.
        battleKind: ending?.won ? "wild" : "trainer",
        authoritative: { connectionStatus: "connected", inputPending: false, spectating: false },
        help: { open: helpOpen, inputMode: "keyboard" },
        ...combatants(),
        capture: null,
        opponentParty: {
          slots,
          total: slots.length,
          remaining: slots.filter(s => !s.fainted).length,
        },
      },
    });
  }
  function animateHp(
    changes: HpChange[],
    attackHitTarget: ReturnType<typeof toHpSnapshot>["attackHitTarget"],
    showStatus: (side: Side) => void,
    onDrained?: () => void,
  ) {
    if (!changes.length) {
      onDrained?.();
      return;
    }
    hitSide = changes.find(
      ({ side, from, to }) => to < from && attackHitTarget === (side === 0 ? "player" : "opponent"),
    )?.side;
    hitElapsed = 0;
    const duration =
      BATTLE_HP_DECREASE_TWEEN_MS + (hitSide === undefined ? 0 : ROM_HIT_DURATION_MS);
    if (hitSide !== undefined) playBattleHitSound();
    hpTween = animateRuntimeValue({
      duration,
      to: duration,
      onUpdate(elapsed) {
        hitElapsed = elapsed;
        for (const { side, from, to } of changes) {
          const delay = side === hitSide ? ROM_HIT_DURATION_MS : 0;
          const complete = elapsed >= delay + BATTLE_HP_DECREASE_TWEEN_MS;
          const progress = complete
            ? 1
            : clampUnit((elapsed - delay) / BATTLE_HP_DECREASE_TWEEN_MS);
          if (complete) showStatus(side);
          displayedHp[side] = lerp(from, to, 1 - (1 - progress) ** 3);
        }
        publishAnimationFrame();
      },
      onComplete() {
        hpTween = undefined;
        hitSide = undefined;
        onDrained?.();
        publish();
      },
    });
  }
  /** Both sides can have the same species out, so the engine's record names the side. */
  function getSendOutMessage(side: Side) {
    const { name } = activeMember(side);
    return side === 0
      ? formatOwnSendOutMessage(name)
      : formatTrainerSendOutMessage(opponentName, name);
  }
  /** The "fainted" message appears only when the Pokémon and its HP box are gone. */
  function playFaint(side: Side, text: string) {
    const state = { side, elapsedMs: 0 };
    faint = state;
    faintTween = animateBattleFaint({
      speciesId: activeMember(side).speciesId,
      onUpdate(elapsedMs) {
        state.elapsedMs = elapsedMs;
        publishAnimationFrame();
      },
      onComplete() {
        leftField[side] = true;
        faint = null;
        faintTween = undefined;
        message = text;
        publish();
      },
    });
  }
  /** The stage stays white until the battle is left. */
  function playBlackout(text: string) {
    blackoutTween = animateBattleBlackout({
      onUpdate(progress) {
        blackoutProgress = progress;
        publishAnimationFrame();
      },
      onComplete() {
        blackoutTween = undefined;
        message = text;
        publish();
      },
    });
  }
  function playEffects([next, ...rest]: QueuedBattleEffect[], onImpact?: () => void) {
    if (!next) {
      effect = null;
      effectTween = undefined;
      publish();
      return;
    }
    const { durationMs, impact } = getBattleEffectTiming(next.cue);
    const key = ++effectCount;
    let impacted = false;
    const source = next.cue.source === "player" ? 0 : 1;
    const hiddenTurn = getHiddenTurnChange(
      next.cue,
      hiddenSides[source],
      // nextMessage() has already moved on to the step after the one being shown.
      progress.steps.slice(stepIndex - 1).map(step => step.text),
    );
    if (hiddenTurn) hiddenSides[source] = hiddenTurn === "leave";
    const formChange = forms.startEffect(next.cue, getShownSpeciesIds());
    effect = { key, cue: next.cue, progress: 0, hiddenTurn, formChange };
    effectTween = animateRuntimeValue({
      duration: durationMs,
      onUpdate(progress) {
        effect = { key, cue: next.cue, progress, hiddenTurn, formChange };
        if (!impacted && progress >= impact) {
          impacted = true;
          onImpact?.();
        }
        publishAnimationFrame();
      },
      onComplete: () => playEffects(rest),
    });
  }
  function scheduleNextMessage(displayMs: number) {
    const isHeld = () => isAnimating() || hasPokeLoungeMobileFullscreenScene(document);
    // The display time starts when the message's animation ends, not when the message appears.
    const held = isHeld();
    timer = setTimeout(
      () => {
        if (held || isHeld()) scheduleNextMessage(displayMs);
        else nextMessage();
      },
      held ? BATTLE_MESSAGE_ANIMATION_POLL_MS : displayMs,
    );
  }
  function nextMessage() {
    if (disposed) return;
    clearTimeout(timer);
    if (ending) {
      nextEndingMessage(ending);
      return;
    }
    if (fallingAsleep !== null) displayedStatus[fallingAsleep] = "asleep";
    fallingAsleep = null;
    const step = progress.steps[stepIndex++];
    if (step) {
      const hp = toHpSnapshot(step);
      // An icon still waiting for a sentence that never came is corrected before the next
      // animation and on a switch; the end of the turn below does the same.
      if (
        hp.animation ||
        hp.playerPartySlotIndex !== visible[0].activeSlotIndex ||
        hp.opponentPartySlotIndex !== visible[1].activeSlotIndex
      )
        for (const side of SIDES) displayedStatus[side] = activeMember(side).status ?? "normal";
      const changes: HpChange[] = [];
      const statuses: Side[] = [];
      for (const side of SIDES) {
        const previousSlot = visible[side].activeSlotIndex;
        const slot = side === 0 ? hp.playerPartySlotIndex : hp.opponentPartySlotIndex;
        visible[side].activeSlotIndex = slot ?? visible[side].activeSlotIndex;
        const member = visible[side].members.find(m => m.slotIndex === slot);
        if (member) {
          const targetHp = side === 0 ? hp.playerCurrentHp : hp.opponentCurrentHp;
          member.status = side === 0 ? hp.playerStatus : hp.opponentStatus;
          if (previousSlot === slot) {
            if (targetHp !== displayedHp[side])
              changes.push({ side, from: displayedHp[side], to: targetHp });
            else statuses.push(side);
          } else {
            displayedHp[side] = targetHp;
            displayedStatus[side] = member.status;
            leftField[side] = targetHp <= 0;
            hiddenSides[side] = false;
            forms.switchIn(SIDE_NAMES[side]);
          }
          member.currentHp = targetHp;
        }
      }
      // The engine writes a faint step with the fainted side as its actor (gen4/engine.ts, "faint").
      const faintSide =
        isBattleFaintMessage(step.text) && !leftField[step.actorSide] ? step.actorSide : null;
      // Until the faint has played, the previous message stays up.
      if (faintSide === null && !isSilentBattleMessage(step.text))
        message = step.event === "switch-in" ? getSendOutMessage(step.actorSide) : step.text;
      forms.announce(step.text, {
        player: activeMember(0).name,
        opponent: activeMember(1).name,
      });
      phase = "resolving";
      const effects = createLocalEffectSequence(
        {},
        { messageHpSnapshots: [hp] },
        { player: displayedStatus[0], opponent: displayedStatus[1] },
      );
      // Status and cure steps have the affected side as their actor (gen4/engine.ts).
      const announced = getAnnouncedStatus(step.text, activeMember(step.actorSide).name);
      // A cure can also be about a benched Pokémon of the same name.
      const curesBenched =
        announced === "normal" &&
        activeMember(step.actorSide).status === displayedStatus[step.actorSide];
      if (announced === "asleep") fallingAsleep = step.actorSide;
      else if (announced && !curesBenched) displayedStatus[step.actorSide] = announced;
      const showStatus = (side: Side) => {
        const status = activeMember(side).status ?? "normal";
        if (!waitsForStatusMessage(displayedStatus[side], status, hp.animation))
          displayedStatus[side] = status;
      };
      const applyResult = () => {
        for (const side of statuses) showStatus(side);
        animateHp(changes, hp.attackHitTarget, showStatus, () => {
          if (faintSide !== null) playFaint(faintSide, step.text);
        });
      };
      if (effects.length) playEffects(effects, applyResult);
      else applyResult();
      publish();
      scheduleNextMessage(getBattleMessageDisplayMs(step.text, hp.animation));
      return;
    }
    visible = structuredClone(progress.frame.parties);
    for (const side of SIDES) {
      const member = activeMember(side);
      displayedHp[side] = member.currentHp!;
      displayedStatus[side] = member.status ?? "normal";
      leftField[side] = displayedHp[side] <= 0;
      hiddenSides[side] = isHiddenAfterTurn(progress.frame.requests[side], hiddenSides[side]);
    }
    forms.settleSession(progress.frame.session);
    message = null;
    if (progress.outcome !== null) {
      // A drawn match can leave Pokémon standing; its result screen names the draw.
      const blackedOut =
        progress.outcome !== "won" &&
        progress.frame.parties[0].members.every(m => m.currentHp! <= 0);
      // The result is submitted after the last message, so leaving during these restarts the match,
      // the same as leaving at any earlier point of it.
      if (playerName !== undefined && blackedOut) {
        ending = {
          won: false,
          steps: createBlackoutMessages(playerName).map(text => ({ text })),
          onDone: reportFinished,
        };
        stepIndex = 0;
        nextEndingMessage(ending);
        return;
      }
      phase = "ended";
      finished = true;
      publish();
      reportFinished();
      return;
    }
    phase = getPlayerChoices(progress).kind === "switch" ? "party-select" : "command";
    publish();
  }
  function reportFinished() {
    recordPlayStep("battle.end", String(progress.outcome));
    onFinished({
      progress,
      leadSlot: init.leadSlot,
    });
  }
  /** The active Pokémon changes form only after its evolution has played. */
  function showGrownPokemon(slotIndex: number, speciesId: number) {
    const member = activeMember(0);
    const pokemon = ending?.player?.party.find(slot => slot.slotIndex === slotIndex)?.pokemon;
    if (!pokemon || member.slotIndex !== slotIndex || pokemon.speciesId !== speciesId) return;
    member.speciesId = pokemon.speciesId;
    // The battle is over: a doll or a copied form must not cover the evolved Pokémon.
    forms.reset();
    member.name = pokemon.name;
    member.maxHp = pokemon.maxHp ?? member.maxHp;
    member.currentHp = pokemon.currentHp ?? member.currentHp;
    displayedHp[0] = member.currentHp!;
  }
  /**
   * Display only: the steps carry the settled level and maximum HP. Room battles have no steps and
   * read the moment from their messages (growth-presentation.ts).
   */
  function showReportedGrowth({ slotIndex, level }: NonNullable<LeagueBattleEndingStep["growth"]>) {
    const member = activeMember(0);
    if (member.slotIndex !== slotIndex) return;
    reportedGrowth = level ? "all" : "experience";
    if (!level) return;
    const gainedHp = Math.max(0, level.maxHp - member.maxHp!);
    member.level = level.value;
    member.maxHp = level.maxHp;
    if (member.currentHp! > 0)
      member.currentHp = Math.min(level.maxHp, member.currentHp! + gainedHp);
    displayedHp[0] = member.currentHp!;
  }
  function nextEndingMessage({ steps, onDone }: LeagueBattleEnding) {
    const step = steps[stepIndex++];
    if (!step) {
      finished = true;
      phase = "ended";
      message = null;
      publish();
      onDone();
      return;
    }
    if (step.growth) showReportedGrowth(step.growth);
    // Until the stage is white, the previous message stays up.
    if (isBlackoutMessage(step.text)) playBlackout(step.text);
    else message = step.outcome ? formatBattleOutcomeMessage(step.outcome) : step.text;
    phase = "resolving";
    if (step.evolution) {
      const { slotIndex, fromSpeciesId, toSpeciesId } = step.evolution;
      const from = getBattlePokemonAssets(fromSpeciesId).front;
      const to = getBattlePokemonAssets(toSpeciesId).front;
      evolution = createEvolutionPresentation(from, to, 0);
      evolutionTween = animateRuntimeValue({
        duration: ROM_EVOLUTION_ANIMATION_DURATION_MS,
        onUpdate(progress) {
          evolution = createEvolutionPresentation(from, to, progress);
          publishAnimationFrame();
        },
        onComplete() {
          evolution = null;
          evolutionTween = undefined;
          showGrownPokemon(slotIndex, toSpeciesId);
          publish();
        },
      });
    }
    publish();
    if (!needsConfirmation()) scheduleNextMessage(getBattleMessageDisplayMs(step.text));
  }
  function handle(action: MobileBattleUiAction) {
    if (disposed || finished || isAnimating()) return;
    if (action.type === "confirm-message") {
      if (message) {
        playBattleConfirmSound();
        nextMessage();
      }
      return;
    }
    if (phase === "resolving") return;
    if (action.type === "toggle-help") {
      if (helpOpen) playBattleCancelSound();
      else playBattleConfirmSound();
      helpOpen = !helpOpen;
      publish();
      return;
    }
    if (helpOpen) return;
    const choices = getPlayerChoices(progress);
    if (action.type === "go-back" && choices.kind === "move") {
      recordPlayStep("battle.back", phase);
      playBattleCancelSound();
      phase = "command";
      publish();
      return;
    }
    let isAutomaticMove = false;
    if (action.type === "select-command" && phase === "command" && choices.kind === "move") {
      if (!COMMANDS[action.index]) return;
      // "Fight" precedes every move; the move step already says so.
      if (action.index !== 0) recordPlayStep("battle.command", action.index);
      selectedCommand = action.index;
      if (action.index === 0) {
        phase = "move-select";
        isAutomaticMove = getAutomaticFightAction(progress.frame.requests[0])?.kind === "move";
        if (!isAutomaticMove) selectAvailableMove(choices.moves.map(isGen4MoveUsable));
      } else if (action.index === 1) phase = "party-select";
      else if (COMMANDS[action.index] === "run") {
        // Not a match input: the refusal spends no turn and stays out of the submitted replay.
        // All steps of this turn are already shown, so the next message returns to the commands.
        playBattleConfirmSound();
        phase = "resolving";
        message = TRAINER_BATTLE_RUN_MESSAGE;
        publish();
        scheduleNextMessage(getBattleMessageDisplayMs(message));
        return;
      }
      if (isAutomaticMove) {
        // The league replay records the same numeric move input as a manual selection.
        action = { type: "select-move", index: choices.moves.findIndex(isGen4MoveUsable) };
      } else {
        playBattleConfirmSound();
        publish();
        return;
      }
    }
    const previousSlotIndex = progress.frame.parties[0].activeSlotIndex;
    try {
      if (action.type === "select-move" && phase === "move-select" && choices.kind === "move") {
        const move = choices.moves[action.index];
        if (!move || !isGen4MoveUsable(move)) return;
        if (!isAutomaticMove)
          selectedMoveBySlot.set(progress.frame.parties[0].activeSlotIndex, action.index);
        recordPlayStep("battle.move", move.moveId);
        playBattleConfirmSound();
        progress = applyPlayerInput(progress, ["m", move.moveId]);
      } else if (
        action.type === "select-party" &&
        phase === "party-select" &&
        choices.kind !== "none" &&
        choices.switchSlots.includes(action.index)
      ) {
        selectedParty = action.index;
        recordPlayStep("battle.switch", action.index);
        playBattleConfirmSound();
        progress = applyPlayerInput(progress, ["s", action.index]);
      } else return;
      // A refused input throws above, and the steps are only those of this input. Roar can bring the
      // first Pokémon back in the same turn, so the slot alone does not tell every switch.
      if (
        progress.frame.parties[0].activeSlotIndex !== previousSlotIndex ||
        progress.steps.some(step => step.event === "switch-in" && step.actorSide === 0)
      )
        selectedCommand = 0;
      stepIndex = 0;
      nextMessage();
    } catch (error) {
      clearTimeout(timer);
      onError(error);
    }
  }
  store.setActionHandler(handle);
  playBattleTransitionSound();
  transitionTimer = scheduleRuntimeTask(getBattleIntroDurationMs(), () => {
    transitionTimer = undefined;
    playWildBattleBgm();
    entranceTween = animateRuntimeValue({
      duration: BATTLE_ENTRANCE_TWEEN_MS,
      ease: "cubic-out",
      onUpdate(progress) {
        entranceProgress = progress;
        publishAnimationFrame();
      },
      onComplete() {
        entranceTween = undefined;
        publish();
      },
    });
    try {
      nextMessage();
    } catch (error) {
      onError(error);
    }
  });
  return {
    /** Shows the growth and the result after the server's judgement, the way a wild battle ends. */
    playEnding(next: LeagueBattleEnding) {
      // Only a gym battle gets an ending from outside, and only one. A league match, which has a
      // playerName, makes its own above and is never given another.
      if (disposed || ending) return;
      ending = next;
      finished = false;
      stepIndex = 0;
      nextMessage();
    },
    updateKeyboard(keyboard: RuntimeKeyboard, usesCommandPad: boolean) {
      if (disposed || finished || isAnimating()) return;
      const confirm = () => keyboard.consume("Enter", "Space", "KeyZ");
      const back = () => keyboard.consume("Escape", "Backspace", "KeyX");
      if (phase !== "resolving" && keyboard.consume("KeyH")) {
        handle({ type: "toggle-help" });
        return;
      }
      if (helpOpen) {
        if (confirm() || back()) handle({ type: "toggle-help" });
        return;
      }
      if (message) {
        if (confirm()) handle({ type: "confirm-message" });
        return;
      }
      if (phase === "resolving") return;
      if (back()) {
        handle({ type: "go-back" });
        return;
      }
      const directions = [
        ["left", "ArrowLeft", "KeyA"],
        ["right", "ArrowRight", "KeyD"],
        ["up", "ArrowUp", "KeyW"],
        ["down", "ArrowDown", "KeyS"],
      ] as const;
      for (const [direction, arrow, letter] of directions) {
        if (!keyboard.consume(arrow, letter)) continue;
        if (phase === "party-select") {
          selectedParty = moveBattlePartySelection(selectedParty, direction);
        } else if (phase === "command") {
          selectedCommand = usesCommandPad
            ? moveBattlePadCommandSelection(COMMANDS, selectedCommand, direction)
            : moveGridSelection(selectedCommand, COMMANDS.length - 1, direction);
        } else if (phase === "move-select") {
          const choices = getPlayerChoices(progress);
          if (choices.kind === "move") {
            selectAvailableMove(choices.moves.map(isGen4MoveUsable), direction);
          }
        }
        publish();
      }
      if (!confirm()) return;
      if (phase === "command") handle({ type: "select-command", index: selectedCommand });
      else if (phase === "move-select")
        handle({ type: "select-move", index: getSelectedMoveIndex() });
      else if (phase === "party-select") handle({ type: "select-party", index: selectedParty });
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      transitionTimer?.stop();
      entranceTween?.stop();
      hpTween?.stop();
      faintTween?.stop();
      effectTween?.stop();
      evolutionTween?.stop();
      blackoutTween?.stop();
      stopWildBattleBgm();
      cries.reset();
      store.clear();
    },
  };
}
