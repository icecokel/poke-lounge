import {
  applyPlayerInput,
  getPlayerChoices,
  startLeagueMatch,
  type LeagueMatchInit,
} from "@poke-lounge/battle/league/match";
import { BATTLE_END_CONFIRM_MESSAGE } from "@poke-lounge/battle/adventure/battle/battle-logic";
import { toHpSnapshot } from "@poke-lounge/battle/gen4/adventure";
import type { Gen4Party } from "@poke-lounge/battle/gen4/types";
import {
  BATTLE_ENTRANCE_TWEEN_MS,
  BATTLE_HP_DECREASE_TWEEN_MS,
  BATTLE_MESSAGE_AUTO_ADVANCE_MS,
} from "@poke-lounge/battle/timing";
import { getRuntimePokemonMoveDetails } from "@/components/poke-lounge/runtime/game/data/game-data-json";
import {
  createBattleCryTracker,
  playBattleCancelSound,
  playBattleConfirmSound,
  playBattleHitSound,
  playBattleTransitionSound,
  playPokemonFaintSound,
  playWildBattleBgm,
  stopWildBattleBgm,
} from "@/components/poke-lounge/runtime/game/battle/battle-audio";
import {
  getBattlePokemonAlphaBounds,
  getBattlePokemonAssets,
} from "@/components/poke-lounge/runtime/game/battle/battle-pokemon-assets";
import { getBattleExperienceProgress } from "@/components/poke-lounge/runtime/game/battle/battle-experience";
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
import { localizePokemonName } from "@/components/poke-lounge/runtime/game/i18n/runtime-game-localization";
import { BATTLE_LAYOUT } from "@/components/poke-lounge/runtime/game/battle/battle-layout";
import { moveBattlePartySelection } from "@/components/poke-lounge/runtime/game/battle/battle-party-select";
import { moveBattlePadCommandSelection } from "@/features/poke-lounge/presentation/battle/command-pad-model";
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
import type { LeagueBattleVictory, LeagueJudgedBattleProps, LeagueLocale } from "../contract";

type Phase = "command" | "move-select" | "party-select" | "resolving" | "ended";
const SIDES = [0, 1] as const;
type Side = (typeof SIDES)[number];
type HpChange = { side: Side; from: number; to: number };
const COMMANDS = ["fight", "pokemon", "bag", "run"] as const;
export function createJudgedBattleController({
  init,
  locale,
  store,
  opponentName,
  growthPlayer,
  onFinished,
  onError,
}: {
  init: LeagueMatchInit;
  locale: LeagueLocale;
  store: BattleUiStore;
  opponentName: string;
  growthPlayer?: LeagueJudgedBattleProps["growthPlayer"];
  onFinished: LeagueJudgedBattleProps["onFinished"];
  onError(error: unknown): void;
}) {
  let progress = startLeagueMatch(init);
  let visible: [Gen4Party, Gen4Party] = structuredClone(progress.frame.parties);
  let phase: Phase = "command";
  let message: string | null = null;
  let helpOpen = false;
  let selectedCommand = 0;
  let selectedMove = 0;
  let selectedParty = 0;
  let stepIndex = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let transitionTimer: RuntimeAnimation | undefined;
  let entranceTween: RuntimeAnimation | undefined;
  let hpTween: RuntimeAnimation | undefined;
  let effectTween: RuntimeAnimation | undefined;
  let effect: ActiveBattleEffect | null = null;
  let effectCount = 0;
  let evolutionTween: RuntimeAnimation | undefined;
  let evolution: BattleEvolutionPresentation | null = null;
  let victory: LeagueBattleVictory | undefined;
  let entranceProgress = 0;
  let hitSide: Side | undefined;
  let hitElapsed = ROM_HIT_DURATION_MS;
  let disposed = false;
  let finished = false;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const displayedHp = SIDES.map(side => activeMember(side).currentHp!);
  const displayedStatus = SIDES.map(side => activeMember(side).status ?? "normal");
  const cries = createBattleCryTracker();
  const participants = new Set<number>();
  const rememberParticipants = () => {
    participants.add(progress.frame.parties[0].activeSlotIndex);
    for (const step of progress.steps) participants.add(step.playerSlotIndex);
  };
  function activeMember(side: Side) {
    const party = visible[side];
    return party.members.find(m => m.slotIndex === party.activeSlotIndex)!;
  }
  function isAnimating() {
    return Boolean(transitionTimer || entranceTween || hpTween || effectTween || evolutionTween);
  }
  /** The player confirms a learned move and the end of the battle. */
  function needsConfirmation() {
    const step = victory?.steps[stepIndex - 1];
    return Boolean(step?.learnedMove) || step?.text === BATTLE_END_CONFIRM_MESSAGE;
  }
  function combatant(side: Side): BattleCombatantPresentation {
    const member = activeMember(side);
    const localPokemon =
      side === 0
        ? (victory?.player ?? growthPlayer)?.party.find(slot => slot.slotIndex === member.slotIndex)
            ?.pokemon
        : undefined;
    const rect = side === 0 ? BATTLE_LAYOUT.playerSprite : BATTLE_LAYOUT.opponentSprite;
    const sprite = getBattlePokemonAssets(member.speciesId)[side === 0 ? "back" : "front"];
    const box = getVisibleBoundsAlignedBattleSpriteRenderBox(
      rect,
      getBattlePokemonAlphaBounds(sprite),
    );
    const entranceOffset = Math.round((1 - entranceProgress) * 18);
    const hit = getRomHitFrame(
      hitSide === side ? hitElapsed : ROM_HIT_DURATION_MS,
      reducedMotion.matches,
    );
    return {
      activeSlotIndex: member.slotIndex,
      currentHp: member.currentHp!,
      displayedHp: displayedHp[side],
      healing: member.currentHp! > displayedHp[side],
      maxHp: member.maxHp!,
      level: member.level,
      name: member.name,
      displayName:
        side === 0
          ? (growthPlayer?.displayName ?? localizePokemonName(member.name, locale))
          : opponentName,
      experience: localPokemon ? getBattleExperienceProgress(localPokemon) : undefined,
      status: displayedStatus[side],
      sprite: {
        ...box,
        x: box.x + (side === 0 ? -entranceOffset : entranceOffset) + hit.offsetX,
        sprite,
        alpha: (0.35 + entranceProgress * 0.65) * hit.alpha * (displayedHp[side] > 0 ? 1 : 0.3),
        tint: null,
      },
    };
  }
  function combatants() {
    const presentation = {
      entrance: { active: Boolean(entranceTween), progress: entranceProgress },
      player: combatant(0),
      opponent: combatant(1),
      effect,
      effectStartedCount: effectCount,
      evolution,
    };
    applyBattleEffectMotion(presentation, effect, reducedMotion.matches);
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
      canCapture: false,
      isHelpOpen: helpOpen,
      isInputLocked: finished || isAnimating(),
      canGoBack:
        !message &&
        choices.kind === "move" &&
        (phase === "move-select" || phase === "party-select"),
      isForcedPartySwitch: choices.kind === "switch",
      moveReplacement: null,
      learnedMove: victory && message ? victory.steps[stepIndex - 1]?.learnedMove : null,
      items: [],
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
                selected: index === selectedMove,
                disabled: move.disabled || (move.pp <= 0 && move.moveId !== 165),
              };
            })
          : [],
      party: progress.frame.parties[0].members.map(member => ({
        slotIndex: member.slotIndex,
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
        // A trainer's Pokémon would be sent out again when the stage returns from an evolution.
        battleKind: victory ? "wild" : "trainer",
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
  ) {
    if (!changes.length) return;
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
          if (complete) {
            if (displayedHp[side] > 0 && to === 0) playPokemonFaintSound();
            displayedStatus[side] = activeMember(side).status ?? "normal";
          }
          displayedHp[side] = lerp(from, to, 1 - (1 - progress) ** 3);
        }
        publishAnimationFrame();
      },
      onComplete() {
        hpTween = undefined;
        hitSide = undefined;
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
    effect = { key, cue: next.cue, progress: 0 };
    effectTween = animateRuntimeValue({
      duration: durationMs,
      onUpdate(progress) {
        effect = { key, cue: next.cue, progress };
        if (!impacted && progress >= impact) {
          impacted = true;
          onImpact?.();
        }
        publishAnimationFrame();
      },
      onComplete: () => playEffects(rest),
    });
  }
  function scheduleNextMessage() {
    timer = setTimeout(() => {
      if (isAnimating() || hasPokeLoungeMobileFullscreenScene(document)) scheduleNextMessage();
      else nextMessage();
    }, BATTLE_MESSAGE_AUTO_ADVANCE_MS);
  }
  function nextMessage() {
    if (disposed) return;
    clearTimeout(timer);
    if (victory) {
      nextVictoryMessage(victory);
      return;
    }
    const step = progress.steps[stepIndex++];
    if (step) {
      const hp = toHpSnapshot(step);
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
          }
          member.currentHp = targetHp;
        }
      }
      message = step.text;
      phase = "resolving";
      const effects = createLocalEffectSequence(
        {},
        { messageHpSnapshots: [hp] },
        { player: displayedStatus[0], opponent: displayedStatus[1] },
      );
      const applyResult = () => {
        for (const side of statuses) displayedStatus[side] = activeMember(side).status ?? "normal";
        animateHp(changes, hp.attackHitTarget);
      };
      if (effects.length) playEffects(effects, applyResult);
      else applyResult();
      publish();
      scheduleNextMessage();
      return;
    }
    visible = structuredClone(progress.frame.parties);
    for (const side of SIDES) {
      const member = activeMember(side);
      displayedHp[side] = member.currentHp!;
      displayedStatus[side] = member.status ?? "normal";
    }
    message = null;
    if (progress.outcome !== null) {
      phase = "ended";
      finished = true;
      publish();
      onFinished({
        progress,
        leadSlot: init.leadSlot,
        participants: [...participants].filter(slot =>
          progress.frame.parties[0].members.some(m => m.slotIndex === slot && m.currentHp! > 0),
        ),
      });
      return;
    }
    phase = getPlayerChoices(progress).kind === "switch" ? "party-select" : "command";
    publish();
  }
  /** The active Pokémon changes form only after its evolution has played. */
  function showGrownPokemon(slotIndex: number, speciesId: number) {
    const member = activeMember(0);
    const pokemon = victory?.player.party.find(slot => slot.slotIndex === slotIndex)?.pokemon;
    if (!pokemon || member.slotIndex !== slotIndex || pokemon.speciesId !== speciesId) return;
    member.speciesId = pokemon.speciesId;
    member.name = pokemon.name;
    member.maxHp = pokemon.maxHp ?? member.maxHp;
    member.currentHp = pokemon.currentHp ?? member.currentHp;
    displayedHp[0] = member.currentHp!;
  }
  function nextVictoryMessage({ player, steps, onDone }: LeagueBattleVictory) {
    const step = steps[stepIndex++];
    if (!step) {
      finished = true;
      phase = "ended";
      message = null;
      publish();
      onDone();
      return;
    }
    if (stepIndex === 1) {
      const member = activeMember(0);
      const pokemon = player.party.find(slot => slot.slotIndex === member.slotIndex)?.pokemon;
      member.level = pokemon?.level ?? member.level;
      showGrownPokemon(member.slotIndex, member.speciesId);
    }
    message = step.text;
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
    if (!needsConfirmation()) scheduleNextMessage();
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
      playBattleCancelSound();
      phase = "command";
      publish();
      return;
    }
    if (action.type === "select-command" && phase === "command" && choices.kind === "move") {
      if (!COMMANDS[action.index]) return;
      playBattleConfirmSound();
      selectedCommand = action.index;
      if (action.index === 0) phase = "move-select";
      else if (action.index === 1) phase = "party-select";
      publish();
      return;
    }
    try {
      if (action.type === "select-move" && phase === "move-select" && choices.kind === "move") {
        const move = choices.moves[action.index];
        if (!move || move.disabled || (move.pp <= 0 && move.moveId !== 165)) return;
        selectedMove = action.index;
        playBattleConfirmSound();
        progress = applyPlayerInput(progress, ["m", move.moveId]);
      } else if (
        action.type === "select-party" &&
        phase === "party-select" &&
        choices.kind !== "none" &&
        choices.switchSlots.includes(action.index)
      ) {
        selectedParty = action.index;
        playBattleConfirmSound();
        progress = applyPlayerInput(progress, ["s", action.index]);
      } else return;
      rememberParticipants();
      stepIndex = 0;
      nextMessage();
    } catch (error) {
      clearTimeout(timer);
      onError(error);
    }
  }
  rememberParticipants();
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
    /** Shows the growth the server's judgement earned, the way a wild battle ends. */
    playVictory(next: LeagueBattleVictory) {
      if (disposed || victory) return;
      victory = next;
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
        } else if (phase === "command" && usesCommandPad) {
          selectedCommand = moveBattlePadCommandSelection(COMMANDS, selectedCommand, direction);
        } else {
          const index = phase === "command" ? selectedCommand : selectedMove;
          const choices = getPlayerChoices(progress);
          const max =
            phase === "command" ? 3 : choices.kind === "move" ? choices.moves.length - 1 : 0;
          let next = index;
          if (direction === "left" && index % 2 === 1) next--;
          if (direction === "right" && index % 2 === 0) next = Math.min(max, index + 1);
          if (direction === "up" && index >= 2) next -= 2;
          if (direction === "down" && index < 2) next = Math.min(max, index + 2);
          if (phase === "command") selectedCommand = next;
          else selectedMove = next;
        }
        publish();
      }
      if (!confirm()) return;
      if (phase === "command") handle({ type: "select-command", index: selectedCommand });
      else if (phase === "move-select") handle({ type: "select-move", index: selectedMove });
      else if (phase === "party-select") handle({ type: "select-party", index: selectedParty });
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      transitionTimer?.stop();
      entranceTween?.stop();
      hpTween?.stop();
      effectTween?.stop();
      evolutionTween?.stop();
      stopWildBattleBgm();
      cries.reset();
      store.clear();
    },
  };
}
