"use client";
import { PokemonName, pokemonNameLabel } from "../ui/pokemon-name";
import { POKE_LOUNGE_CLOCK_REFRESH_INTERVAL_MS } from "@poke-lounge/battle/timing";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { PokeLoungeCopy } from "../poke-lounge-copy";
import type {
  BattlePresentationState,
  BattleUiStore,
} from "../runtime/game/battle/battle-ui-store";
import type {
  MobileBattleUiAction,
  MobileBattleUiState,
} from "../runtime/game/ui/mobile-battle-ui";
import { MoveLearningPanel, LearnedMoveNotice } from "../runtime/game/ui/move-learning-panel";
import { getMoveTypeColor, MoveTypeLabel } from "../runtime/game/ui/move-type-label";
import { getMoveLearningCopy } from "../runtime/game/ui/move-learning-copy";
import { localizeMobileBattleUiState } from "../runtime/game/i18n/runtime-game-localization";
import { useLocalizedBattleUi } from "../runtime/game/battle/use-localized-battle-ui";
import { primePokeLoungeAudio } from "../runtime/game/audio/poke-lounge-audio";
import { OpponentPartyIndicator } from "../runtime/game/battle/opponent-party-indicator";
import { PartyBallIcon } from "../runtime/game/battle/party-ball-icon";
import { MOBILE_GAME_FOCUS_SELECTOR, MobileTaskScreen } from "./mobile-task-screen";
import { MobilePokemonThumbnail } from "./mobile-selection-cards";
import { MobileBattlePartyCard, MobileBattlePartyGrid } from "./mobile-battle-party-cards";
import {
  getBattlePadCommands,
  getBattlePadParty,
  orderSwitchParty,
} from "@/features/poke-lounge/presentation/battle/command-pad-model";
import {
  candidateAction,
  canChooseBattleAction,
  canChooseBattleCommand,
  pokemonIdentity,
  selectionContext,
  type BattleCandidate,
} from "./mobile-selection-model";
import { getMobileUiCopy } from "./mobile-ui-copy";
import { cn } from "@/lib/utils";
import { getRuntimePokemonMoveDetails } from "@poke-lounge/battle/adventure/data/game-data-json";
import { getBattleMoveDetails } from "@/features/poke-lounge/presentation/battle/move-details";

/**
 * Repeated taps on the message box must pause this long before they reach the next deck.
 * Not in timing.ts: changing that league engine fingerprint file would void running challenges.
 */
const MESSAGE_TAP_GUARD_MS = 300;

interface DeckProps {
  copy: PokeLoungeCopy;
  onAction(action: MobileBattleUiAction): void;
  state: MobileBattleUiState;
  presentation?: BattlePresentationState | null;
  readCurrent?: () => MobileBattleUiState | null;
  /** True for a tap that was still meant for the message box these controls replaced. */
  ignoreMessageTap?: () => boolean;
  useDockForTasks?: boolean;
  /** The deck grows with its page instead of filling a dock of fixed height. */
  growsWithPage?: boolean;
}

export function useBattleClock(endsAtMs?: number | null): number {
  const [now, setNow] = useState(Date.now);
  // The clock stands still between deadlines, so catch up before a new one is painted.
  useLayoutEffect(() => {
    if (endsAtMs == null) return;
    setNow(Date.now());
    const timer = window.setInterval(
      () => setNow(Date.now()),
      POKE_LOUNGE_CLOCK_REFRESH_INTERVAL_MS,
    );
    return () => window.clearInterval(timer);
  }, [endsAtMs]);
  return now;
}

export function MobileBattleContext({
  copy,
  state,
  presentation,
  className,
}: Pick<DeckProps, "copy" | "state" | "presentation"> & { className?: string }) {
  const now = useBattleClock(state.turnEndsAtMs);
  const text = getMobileUiCopy(copy.locale);
  const seconds =
    state.turnEndsAtMs == null ? null : Math.max(0, Math.ceil((state.turnEndsAtMs - now) / 1000));
  return (
    <div className={cn("grid gap-1.5", className)}>
      {presentation ? (
        <span className="flex flex-wrap items-center gap-2.5 [&_small]:text-[inherit] [&_small]:tabular-nums">
          <span>
            {presentation.player.name}{" "}
            <small>
              {presentation.player.currentHp}/{presentation.player.maxHp}
            </small>
          </span>
          <span aria-hidden="true">vs</span>
          <span>
            {presentation.opponent.name}{" "}
            <small>
              {presentation.opponent.currentHp}/{presentation.opponent.maxHp}
            </small>
          </span>
        </span>
      ) : null}
      {presentation?.battleKind === "trainer" && presentation.opponentParty ? (
        <div>
          <OpponentPartyIndicator
            summary={presentation.opponentParty}
            locale={copy.locale}
            desktop={false}
            inline
          />
        </div>
      ) : null}
      {seconds !== null ? (
        <span
          className="text-sm font-bold tabular-nums"
          role="timer"
          aria-live="off"
          data-poke-lounge-battle-timer="true"
        >
          {seconds > 0 ? text.timeLeft(seconds) : text.timeExpired}
        </span>
      ) : null}
    </div>
  );
}

export function MobileBattleDeck({
  copy,
  moveDescriptions = false,
  growsWithPage = false,
  uiStore,
  useDockForTasks = false,
}: {
  copy: PokeLoungeCopy;
  /** Print each move's effect on its card; see BattleScreen. "compact" keeps it to one line
   *  for a fixed-height dock. */
  moveDescriptions?: boolean | "compact";
  growsWithPage?: DeckProps["growsWithPage"];
  uiStore?: BattleUiStore;
  useDockForTasks?: boolean;
}) {
  const { controls: state, presentation } = useLocalizedBattleUi(uiStore, copy.locale);
  const [runContext, setRunContext] = useState<string | null>(null);
  const now = useBattleClock(state?.turnEndsAtMs);
  const text = getMobileUiCopy(copy.locale);
  const context = state ? selectionContext(state) : "";
  const canSkipMessage = Boolean(state?.message) && !state?.requiresConfirmation;
  /** When the message box last left or a tap was ignored; the guard counts from here. */
  const tapGuardStartedAtMs = useRef(-Infinity);
  useEffect(() => {
    if (!canSkipMessage) return;
    // The message can also leave on its own just before a tap lands.
    return () => {
      tapGuardStartedAtMs.current = performance.now();
    };
  }, [canSkipMessage]);
  const readCurrent = () => {
    const current = uiStore?.getSnapshot().controls;
    return current ? localizeMobileBattleUiState(current, copy.locale) : null;
  };
  // Commands, moves, party cards and the confirm button take the place of the message box.
  const ignoreMessageTap = () => {
    if (canSkipMessage || performance.now() - tapGuardStartedAtMs.current >= MESSAGE_TAP_GUARD_MS)
      return false;
    tapGuardStartedAtMs.current = performance.now();
    return true;
  };
  const onAction = (action: MobileBattleUiAction) => {
    void primePokeLoungeAudio();
    if (ignoreMessageTap()) return;
    uiStore?.dispatch(action);
  };
  useEffect(() => {
    setRunContext(null);
  }, [context]);
  const runRequestCount = state?.runRequestCount ?? 0;
  const handledRunRequest = useRef(runRequestCount);
  useEffect(() => {
    if (handledRunRequest.current === runRequestCount) return;
    handledRunRequest.current = runRequestCount;
    setRunContext(context);
  }, [context, runRequestCount]);

  if (!state)
    return (
      <p className="p-4 text-base leading-[1.45]" role="status">
        {copy.mobile.preparing}
      </p>
    );
  const props: DeckProps = {
    copy,
    state,
    presentation,
    onAction,
    readCurrent,
    ignoreMessageTap,
    useDockForTasks,
    growsWithPage,
  };
  if (state.isHelpOpen) return <MobileBattleHelpDeck {...props} />;
  if (state.learnedMove && state.message)
    return (
      <MobileTaskScreen
        title={getMoveLearningCopy(copy.locale).learned}
        name="battle-learned"
        backLabel={copy.mobile.back}
      >
        <LearnedMoveNotice
          copy={copy}
          className="min-h-full"
          move={state.learnedMove}
          message={state.message}
          disabled={state.isInputLocked}
          onContinue={() => onAction({ type: "confirm-message" })}
        />
      </MobileTaskScreen>
    );
  if (state.phase === "move-replace-select" && !state.message && state.moveReplacement)
    return (
      <MobileTaskScreen
        title={copy.game.moveReplacementTitle}
        name="battle-move-replacement"
        backLabel={copy.mobile.back}
      >
        <MoveLearningPanel
          copy={copy}
          className="h-full"
          pending={state.moveReplacement}
          moves={state.moves}
          disabled={state.isInputLocked}
          onSelect={index => onAction({ type: "select-move-replacement", index })}
          onConfirm={() => onAction({ type: "confirm-move-replacement" })}
          onCancel={() => onAction({ type: "go-back" })}
          onSkip={() => onAction({ type: "go-back" })}
          onConfirmSkip={() => onAction({ type: "confirm-move-skip" })}
        />
      </MobileTaskScreen>
    );

  const pending = !canChooseBattleAction(state, now);
  if (!state.message && !state.spectating && state.phase === "party-select")
    return <MobileBattlePartyDeck key={context} {...props} />;
  if (runContext === context && !pending)
    return (
      <MobileTaskScreen
        title={text.runTitle}
        name="battle-run"
        inline={useDockForTasks}
        compact={!useDockForTasks}
        backLabel={copy.mobile.back}
        onBack={() => setRunContext(null)}
        context={useDockForTasks ? undefined : <MobileBattleContext {...props} />}
        footer={
          <button
            type="button"
            className="min-h-14 w-full touch-manipulation rounded-lg border-2 border-[#543e38] bg-[linear-gradient(#ac5748_50%,#864033_50%)] px-3 py-2 font-bold text-white shadow-[var(--hg-button)] focus-visible:outline-3 focus-visible:outline-[#a45a14] focus-visible:outline-offset-3 disabled:cursor-default disabled:border-[#8d9c98] disabled:bg-[#d8e0d6] disabled:text-[#536164] disabled:shadow-[inset_0_0_0_2px_#eef0e8]"
            onClick={() => {
              setRunContext(null);
              const current = readCurrent();
              if (
                !current ||
                selectionContext(current) !== runContext ||
                !canChooseBattleAction(current)
              )
                return;
              const index = current.commands.findIndex(command => command.id === "run");
              if (index >= 0) onAction({ type: "select-command", index });
            }}
          >
            {text.confirmRun}
          </button>
        }
      >
        <p>{text.runDescription}</p>
      </MobileTaskScreen>
    );

  const dispatchCommand = (action: MobileBattleUiAction) => {
    if (action.type === "select-command") {
      const command = state.commands[action.index];
      if (!command || !canChooseBattleCommand(state, command.id)) return;
    }
    if (action.type === "select-command" && state.commands[action.index]?.id === "run") {
      if (!ignoreMessageTap()) setRunContext(context);
    } else onAction(action);
  };
  return (
    <div
      className="h-full min-h-0 overflow-auto overscroll-contain p-2 leading-[1.4] text-[#17231c]"
      data-poke-lounge-battle-dock="true"
    >
      {pending ? (
        <div className="flex min-h-full flex-col items-stretch justify-start gap-3 pt-1 [&>p]:m-0 [&>p]:text-base [&>p]:leading-[1.45]">
          {state.spectating ? <strong>{copy.mobile.spectating}</strong> : null}
          {state.message ? (
            <MobileBattleMessageDeck {...props} />
          ) : (
            <p role="status">
              {state.turnEndsAtMs != null && state.turnEndsAtMs <= now
                ? text.timeExpired
                : presentation?.authoritative.inputPending
                  ? copy.mobile.actionSending
                  : state.spectating
                    ? copy.mobile.waiting
                    : copy.game.battleProcessing}
            </p>
          )}
        </div>
      ) : state.phase === "move-select" ? (
        <MobileBattleMoveDeck {...props} descriptions={moveDescriptions} />
      ) : (
        <MobileBattleCommandDeck {...props} onAction={dispatchCommand} />
      )}
    </div>
  );
}

function BattlePartyBalls({
  copy,
  state,
  className,
}: Pick<DeckProps, "copy" | "state"> & { className?: string }) {
  return (
    <div
      className={cn("flex items-center gap-[9px] bg-[#83ce7b] px-3 py-1", className)}
      role="group"
      aria-label={copy.mobile.party}
    >
      {getBattlePadParty(state.party).map(({ slotIndex, pokemon, status }) => (
        <span
          key={slotIndex}
          className="size-[19px] shrink-0 rounded-full text-[19px] data-[active=true]:outline-2 data-[active=true]:outline-[#fff6aa] data-[active=true]:outline-offset-2"
          role="img"
          aria-label={`${slotIndex + 1}. ${
            pokemon
              ? `${pokemonNameLabel(pokemon, copy.locale)} · ${
                  status === "fainted"
                    ? copy.game.statusLabel.fainted
                    : `HP ${pokemon.currentHp}/${pokemon.maxHp}`
                }${pokemon.isCurrent && status !== "fainted" ? ` · ${copy.game.currentBattler}` : ""}`
              : copy.game.emptySlot
          }`}
          data-poke-lounge-party-ball={slotIndex}
          data-state={status}
          data-active={pokemon?.isCurrent || undefined}
        >
          <PartyBallIcon status={status} />
        </span>
      ))}
    </div>
  );
}

export function MobileBattleCommandDeck({ copy, onAction, state }: DeckProps) {
  const text = getMobileUiCopy(copy.locale);
  const labels = {
    fight: copy.mobile.fight,
    bag: text.bagCommand,
    pokemon: copy.mobile.party,
    run: text.runCommand,
  };
  const activePokemon = state.party.find(pokemon => pokemon.isCurrent && !pokemon.isEmpty);
  return (
    <div
      className="relative isolate mx-auto grid h-full min-h-[222px] w-full max-w-[560px] grid-rows-[30px_minmax(186px,1fr)] rounded-lg border-[3px] border-[#3c4038] bg-[repeating-linear-gradient(0deg,#edf6db_0_24px,#e6f0d1_24px_48px)] before:pointer-events-none before:absolute before:top-[54%] before:left-1/2 before:-z-10 before:aspect-square before:w-[58%] before:-translate-x-1/2 before:-translate-y-1/2 before:rounded-full before:border-[12px] before:border-[#d2dfc0] before:content-['']"
      data-poke-lounge-mobile-deck="battle-command"
      data-poke-lounge-command-layout="heartgold"
    >
      <BattlePartyBalls
        copy={copy}
        state={state}
        className="rounded-t border-b-2 border-[#c1d8aa]"
      />
      <div className="grid min-w-0 grid-cols-3 grid-rows-[minmax(96px,1.8fr)_minmax(64px,1fr)] gap-x-2 gap-y-2.5 px-2 pt-2 pb-2.5">
        {getBattlePadCommands(state.commands).map(command => (
          <button
            key={command.id}
            type="button"
            className="group/command relative flex min-h-16 min-w-0 touch-manipulation flex-col items-center justify-center gap-1 rounded-[13px] border-[3px] border-[#3c4038] bg-[linear-gradient(var(--command-light)_0_49%,var(--command-dark)_49%_100%)] px-1.5 py-2 text-[#fffdf0] shadow-[inset_0_0_0_2px_#fffbea,inset_0_-5px_0_#ffffff30,0_3px_0_#3c4038] [--command-light:#f13c3c] [--command-dark:#a83939] hover:brightness-105 focus-visible:outline-3 focus-visible:outline-[#18364d] focus-visible:outline-offset-3 active:translate-y-0.5 active:shadow-[inset_0_0_0_2px_#fffbea,inset_0_4px_0_#00000025,0_1px_0_#3c4038] data-[command=fight]:col-span-3 data-[command=fight]:mx-[7%] data-[command=fight]:min-h-24 data-[command=bag]:[--command-light:#e9a126] data-[command=bag]:[--command-dark:#987135] data-[command=run]:[--command-light:#2898c8] data-[command=run]:[--command-dark:#386c87] data-[command=pokemon]:[--command-light:#62ad27] data-[command=pokemon]:[--command-dark:#4f7740] disabled:cursor-not-allowed disabled:grayscale disabled:opacity-60 disabled:[--command-light:#b3bdac] disabled:[--command-dark:#7c8a75]"
            data-command={command.id}
            data-selected={command.selected}
            disabled={!canChooseBattleCommand(state, command.id)}
            onClick={() => onAction({ type: "select-command", index: command.index })}
          >
            <span className="flex w-full min-w-0 items-center justify-center gap-2 [&_strong]:font-[var(--pl-font-game)] [&_strong]:text-base [&_strong]:leading-[1.25] [&_strong]:font-extrabold [&_strong]:[overflow-wrap:anywhere] [&_strong]:[word-break:keep-all] [&_strong]:[text-shadow:-1px_-1px_0_#343b36,1px_-1px_0_#343b36,-1px_1px_0_#343b36,2px_2px_0_#343b36] group-data-[command=fight]/command:[&_strong]:text-[1.625rem]">
              {command.id === "fight" && activePokemon?.sprite ? (
                <MobilePokemonThumbnail sprite={activePokemon.sprite} />
              ) : null}
              <strong
                className={
                  copy.locale === "ja-JP" && command.id === "bag"
                    ? "text-[clamp(9px,3.2cqw,14px)]! whitespace-nowrap"
                    : undefined
                }
              >
                {labels[command.id]}
              </strong>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function MobileBattleMoveDeck({
  copy,
  descriptions = false,
  onAction,
  state,
}: DeckProps & { descriptions?: boolean | "compact" }) {
  useEffect(() => {
    const handleBack = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || !state.canGoBack || event.defaultPrevented) return;
      if (
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [data-poke-lounge-mobile-task]',
        )
      )
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onAction({ type: "go-back" });
    };
    window.addEventListener("keydown", handleBack, true);
    return () => window.removeEventListener("keydown", handleBack, true);
  }, [state.canGoBack, onAction]);
  const text = getMobileUiCopy(copy.locale);
  const labels = getMoveLearningCopy(copy.locale);
  return (
    <div
      className={cn(
        "mx-auto flex h-full min-h-0 w-full max-w-[560px] flex-col gap-1 font-sans text-[#17251c]",
        // The league match page has no fixed dock height to measure; its deck grows instead.
        descriptions !== true && "[container:battle-moves/size]",
      )}
      data-poke-lounge-mobile-deck="battle-moves"
    >
      <BattlePartyBalls copy={copy} state={state} className="shrink-0 rounded-md py-0.5" />
      <div
        className="grid min-h-0 flex-1 auto-rows-[minmax(max-content,1fr)] grid-cols-2 gap-1.5 overflow-y-auto overscroll-contain [@container_battle-moves_(max-height:250px)]:gap-1"
        data-poke-lounge-mobile-option-grid="moves"
      >
        {state.moves.map(move => {
          const details = getBattleMoveDetails(move, copy.locale);
          const notice = move.pp <= 0 ? text.ppEmpty : move.effectNotice;
          const typeId = getRuntimePokemonMoveDetails(move.id)?.typeId;
          return (
            <button
              key={move.index}
              type="button"
              className="flex min-h-[76px] min-w-0 touch-manipulation rounded-[10px] border-2 border-[#343a36] bg-[linear-gradient(var(--move-type)_50%,color-mix(in_srgb,var(--move-type)_72%,black)_50%)] px-[7px] py-1 text-center break-keep hover:brightness-105 focus-visible:outline-3 focus-visible:outline-[#a45a14] focus-visible:outline-offset-[-3px] enabled:active:brightness-90 disabled:cursor-default disabled:opacity-60 disabled:grayscale pointer-coarse:not-focus-visible:outline-none!"
              style={{ "--move-type": getMoveTypeColor(typeId) } as CSSProperties}
              disabled={move.disabled || !canChooseBattleAction(state)}
              data-selected={move.selected}
              onClick={() => onAction({ type: "select-move", index: move.index })}
            >
              <span className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[3px] bg-[#e3d8c3]">
                <strong
                  className={cn(
                    "flex min-h-[25px] flex-1 items-center justify-center bg-white px-1 text-lg leading-[1.1] font-bold [overflow-wrap:anywhere] [@container_battle-moves_(max-width:340px)]:text-base",
                    // With a description below, the names keep one height across the cards.
                    descriptions === "compact" &&
                      "[@container_battle-moves_(min-height:380px)]:min-h-11 [@container_battle-moves_(min-height:380px)]:flex-none",
                    descriptions === true &&
                      "[@media(min-height:860px)]:min-h-11 [@media(min-height:860px)]:flex-none",
                  )}
                >
                  {move.name}
                </strong>
                <span className="flex flex-1 flex-col items-center justify-center gap-0.5 px-1 py-0.5">
                  <span className="flex w-full items-center justify-center gap-2">
                    <MoveTypeLabel type={move.type} typeId={typeId} locale={copy.locale} />
                    <span className="text-[15px] leading-tight font-bold whitespace-nowrap tabular-nums">
                      PP {move.pp}/{move.maxPp}
                    </span>
                  </span>
                  <span className="text-[13px] leading-tight whitespace-nowrap tabular-nums">
                    {notice ?? (
                      <>
                        {labels.power} {details.power} · {labels.accuracy} {details.accuracy}
                      </>
                    )}
                  </span>
                  {descriptions ? (
                    <span
                      data-poke-lounge-move-description="true"
                      className={cn(
                        "text-[13px] leading-[1.35]",
                        // Only where the whole text fits without pushing a move off the screen.
                        descriptions === "compact"
                          ? "hidden [@container_battle-moves_(min-height:380px)]:line-clamp-4"
                          : "hidden [@media(min-height:860px)]:line-clamp-4",
                      )}
                    >
                      {details.description}
                    </span>
                  ) : null}
                </span>
              </span>
            </button>
          );
        })}
        {Array.from({ length: Math.max(0, 4 - state.moves.length) }, (_, index) => (
          <span
            key={`empty-${index}`}
            className="grid min-h-[72px] place-items-center rounded-lg border border-dashed border-[#87967e] p-2 text-sm text-[#53634e]"
            data-poke-lounge-mobile-empty-slot="true"
          >
            {text.emptyMove}
          </span>
        ))}
      </div>
      <button
        type="button"
        className="min-h-11 shrink-0 touch-manipulation rounded-[10px] border-2 border-[#343a36] bg-[linear-gradient(#2f77b0_50%,#285f90_50%)] text-lg font-bold text-white hover:brightness-105 focus-visible:outline-3 focus-visible:outline-[#a45a14] focus-visible:outline-offset-[-3px] enabled:active:brightness-90 disabled:opacity-60"
        onClick={() => onAction({ type: "go-back" })}
        disabled={!state.canGoBack}
      >
        {text.returnCommand}
      </button>
    </div>
  );
}

function useBattleCandidate({ state, onAction, readCurrent, ignoreMessageTap }: DeckProps) {
  const [candidate, setCandidate] = useState<BattleCandidate | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(false);
  const submitted = useRef(false);
  const now = useBattleClock(state.turnEndsAtMs);
  const valid = candidateAction(candidate, state, now) !== null;
  const submit = () => {
    if (submitted.current) return;
    const current = readCurrent ? readCurrent() : state;
    const action = current ? candidateAction(candidate, current) : null;
    if (!action) {
      setError(true);
      return;
    }
    submitted.current = true;
    setSubmitting(true);
    onAction(action);
    // The runtime changes phase or locks input synchronously when it accepts
    // a command. A final legality rejection must not strand this task in
    // submitting state; discard the candidate and require a fresh selection.
    const after = readCurrent?.();
    if (
      after &&
      candidate &&
      selectionContext(after) === candidate.context &&
      canChooseBattleAction(after)
    ) {
      submitted.current = false;
      setSubmitting(false);
      setCandidate(null);
      setError(true);
    }
  };
  return {
    candidate,
    choose: (next: BattleCandidate) => {
      // This covers the confirm button too: it is disabled until a card was chosen, and submit()
      // resets itself when the runtime does not take the action.
      if (submitting || ignoreMessageTap?.()) return;
      setCandidate(next);
      setError(false);
    },
    submit,
    submitting,
    valid,
    invalid: error || (candidate !== null && !valid && !submitting),
  };
}

/** The notice replaces the confirm button that may have had focus; without this, keys would leave
 *  the switch screen. */
function takeLostFocus(notice: HTMLElement | null) {
  if (notice && notice.ownerDocument.activeElement === notice.ownerDocument.body)
    notice.focus({ preventScroll: true });
}

export function MobileBattlePartyDeck(props: DeckProps) {
  const { copy, state, onAction, useDockForTasks, growsWithPage = false } = props;
  const text = getMobileUiCopy(copy.locale);
  const selection = useBattleCandidate(props);
  const party = orderSwitchParty(state.party);
  const selected = party.find(pokemon => pokemon.slotIndex === selection.candidate?.index);
  const back =
    state.canGoBack && !state.isForcedPartySwitch && !selection.submitting
      ? () => onAction({ type: "go-back" })
      : undefined;
  // A notice takes the place of the confirm button, which has nothing to confirm then,
  // so it never pushes a card out of view.
  const notice = selection.submitting
    ? null
    : selection.invalid
      ? text.invalidSelection
      : !party.some(pokemon => pokemon.canSwitch)
        ? text.noSwitch
        : null;
  return (
    <MobileTaskScreen
      title={state.isForcedPartySwitch ? text.forcedSwitch : copy.mobile.chooseParty}
      name="battle-party"
      inline={useDockForTasks}
      dense
      backLabel={copy.mobile.back}
      onBack={back}
      returnFocusSelector="[data-command='pokemon']"
      context={
        useDockForTasks ? undefined : (
          <MobileBattleContext
            {...props}
            className="[@media(min-width:600px)_and_(max-height:540px)]:flex [@media(min-width:600px)_and_(max-height:540px)]:flex-wrap [@media(min-width:600px)_and_(max-height:540px)]:items-center [@media(min-width:600px)_and_(max-height:540px)]:gap-x-5"
          />
        )
      }
      footer={
        <>
          {!useDockForTasks && !notice ? (
            <p className="order-first basis-full border-l-4 border-[var(--hg-accent)] pl-2.5 text-sm text-[var(--hg-ink)] [overflow-wrap:anywhere]">
              {selected ? (
                <PokemonName pokemon={selected} locale={copy.locale} />
              ) : (
                text.selectPokemon
              )}
            </p>
          ) : null}
          {notice ? (
            <p
              ref={selection.invalid ? takeLostFocus : undefined}
              tabIndex={-1}
              role="status"
              className="flex min-h-11 min-w-0 flex-1 items-center border-l-4 border-[var(--hg-accent)] pl-2 font-sans text-xs leading-tight font-bold text-[var(--hg-ink)] outline-none [overflow-wrap:anywhere]"
            >
              {notice}
            </p>
          ) : (
            <button
              type="button"
              className="min-h-11 min-w-0 flex-1 touch-manipulation rounded-lg border-2 border-[#304550] bg-[linear-gradient(#5c9268_50%,#3a694c_50%)] px-2 py-0.5 text-sm leading-tight font-bold text-white shadow-[inset_0_0_0_2px_#fffdf0] focus-visible:outline-3 focus-visible:outline-[#a45a14] focus-visible:outline-offset-[-3px] disabled:cursor-default disabled:border-[#8d9c98] disabled:bg-[#d8e0d6] disabled:bg-none disabled:text-[#304550] disabled:shadow-[inset_0_0_0_2px_#eef0e8]"
              disabled={!selection.valid || selection.submitting}
              onClick={selection.submit}
              data-poke-lounge-confirm-party="true"
            >
              {selection.submitting ? copy.mobile.actionSending : text.switchPokemon}
            </button>
          )}
        </>
      }
    >
      <MobileBattlePartyGrid growing={growsWithPage}>
        {party.map(pokemon => (
          <MobileBattlePartyCard
            key={pokemon.slotIndex}
            copy={copy}
            pokemon={pokemon}
            selected={selection.candidate?.index === pokemon.slotIndex}
            disabled={!pokemon.canSwitch || selection.submitting}
            onSelect={() =>
              selection.choose({
                index: pokemon.slotIndex,
                identity: pokemonIdentity(pokemon),
                context: selectionContext(state),
              })
            }
          />
        ))}
      </MobileBattlePartyGrid>
    </MobileTaskScreen>
  );
}

export function MobileBattleHelpDeck({ copy, onAction, state, presentation }: DeckProps) {
  return (
    <MobileTaskScreen
      title={copy.mobile.help}
      name="battle-help"
      backLabel={copy.settingsClose}
      onBack={() => onAction({ type: "toggle-help" })}
      returnFocusSelector={MOBILE_GAME_FOCUS_SELECTOR}
      context={<MobileBattleContext copy={copy} state={state} presentation={presentation} />}
    >
      <ul className="m-0 grid list-none gap-3 p-0 [&_li]:rounded-[10px] [&_li]:border [&_li]:border-[#9dad93] [&_li]:bg-[#fffef5] [&_li]:p-4 [&_p]:mt-2">
        <li>
          <strong>{copy.mobile.battleDeckLabel}</strong>
          <p>{copy.mobile.battleHelpChoose}</p>
        </li>
        <li>
          <strong>{copy.noticeConfirm}</strong>
          <p>{copy.mobile.battleHelpAdvance}</p>
        </li>
        <li>
          <strong>{copy.mobile.back}</strong>
          <p>{copy.mobile.battleHelpBack}</p>
        </li>
      </ul>
    </MobileTaskScreen>
  );
}

export function MobileBattleMessageDeck({ copy, onAction, state }: DeckProps) {
  if (!state.message) return null;
  return (
    <div className="grid gap-3" data-poke-lounge-mobile-deck="battle-message">
      <div className="relative grid [&>p]:whitespace-pre-line [&>p]:rounded-lg [&>p]:border-[3px] [&>p]:border-[#304550] [&>p]:bg-[#fffdf0] [&>p]:px-4 [&>p]:py-3.5 [&>p]:text-base [&>p]:leading-[1.5] [&>p]:text-[#304550] [&>p]:shadow-[inset_0_0_0_2px_#fffdf0,inset_0_0_0_4px_#a8bcb1] [&>p]:[overflow-wrap:anywhere]">
        <p role="status" data-poke-lounge-mobile-battle-message="true">
          {state.message}
        </p>
        {/* Covers the box instead of wrapping it, so the message stays a live region. It is
            an invisible hit area, so the look of the ui-kit Button does not fit. */}
        {state.requiresConfirmation ? null : (
          <button
            type="button"
            className="absolute inset-0 touch-manipulation rounded-lg focus-visible:outline-3 focus-visible:outline-[#a45a14] focus-visible:outline-offset-3"
            aria-label={getMobileUiCopy(copy.locale).skipMessage}
            aria-disabled={state.isInputLocked}
            data-poke-lounge-skip-message="true"
            // A tap must not take the focus that game keys depend on.
            onMouseDown={event => event.preventDefault()}
            onClick={() => {
              if (!state.isInputLocked) onAction({ type: "confirm-message" });
            }}
          />
        )}
      </div>
      {state.requiresConfirmation ? (
        <button
          type="button"
          className="min-h-14 w-full touch-manipulation rounded-lg border-2 border-[#304550] bg-[linear-gradient(#5c9268_50%,#3a694c_50%)] px-3 py-2 font-bold text-white shadow-[var(--hg-button)] focus-visible:outline-3 focus-visible:outline-[#a45a14] focus-visible:outline-offset-3 disabled:cursor-default disabled:border-[#8d9c98] disabled:bg-[#d8e0d6] disabled:text-[#536164] disabled:shadow-[inset_0_0_0_2px_#eef0e8]"
          disabled={state.isInputLocked}
          onClick={() => onAction({ type: "confirm-message" })}
        >
          {copy.noticeConfirm}
        </button>
      ) : null}
    </div>
  );
}
