"use client";

import { PokemonName } from "@/components/poke-lounge/ui/pokemon-name";
import type { ReactNode } from "react";
import type { PokeLoungeCopy } from "../poke-lounge-copy";
import type { GameStateStore } from "../runtime/game/state/game-state-store";
import type { MobileWorldUiAction, MobileWorldUiState } from "../runtime/game/ui/mobile-world-ui";
import { MoveLearningPanel } from "../runtime/game/ui/move-learning-panel";
import { createShortcutGuideRows } from "../runtime/game/ui/shortcut-guide";
import { MobileGameSummary } from "./mobile-play-status";
import {
  MobilePartyCardGrid,
  MobilePokemonCard,
  MobilePokemonThumbnail,
} from "./mobile-selection-cards";
import { useBackEntry } from "../use-back-entry";
import { MOBILE_GAME_FOCUS_SELECTOR, MobileTaskScreen } from "./mobile-task-screen";
import { formatMobileHp, getMobileUiCopy } from "./mobile-ui-copy";

export function MobileWorldScreen({
  copy,
  onAction,
  state,
  gameStateStore,
  competitive = false,
}: {
  copy: PokeLoungeCopy;
  onAction(action: MobileWorldUiAction): void;
  state: MobileWorldUiState;
  gameStateStore?: GameStateStore;
  competitive?: boolean;
}) {
  return (
    <MobileWorldTask
      copy={copy}
      state={state}
      onAction={onAction}
      gameStateStore={gameStateStore}
      competitive={competitive}
    />
  );
}

export function MobileWorldHelpScreen({
  copy,
  state,
}: {
  copy: PokeLoungeCopy;
  state: MobileWorldUiState;
}) {
  return (
    <ul className="m-0 grid list-none gap-2.5 p-0 [&_li]:grid [&_li]:gap-1 [&_li]:rounded-xl [&_li]:border [&_li]:border-[rgb(53_81_58_/_52%)] [&_li]:bg-[rgb(248_251_240_/_86%)] [&_li]:p-3.5 [&_b]:text-[0.8rem] [&_b]:text-[#35513a] [&_span]:text-[0.72rem] [&_span]:leading-[1.35] [&_span]:font-bold [&_span]:text-[#4a5b4d]">
      {createShortcutGuideRows("world", state.inputMode, copy.locale).map(function mapItem(row) {
        return (
          <li key={row.action}>
            <b>{row.action}</b>
            <span>{row.keys}</span>
          </li>
        );
      })}
    </ul>
  );
}

export function MobileDeferredMoveReplacement({
  copy,
  onAction,
  state,
}: {
  copy: PokeLoungeCopy;
  onAction(action: MobileWorldUiAction): void;
  state: MobileWorldUiState;
}) {
  if (!state.moveReplacement)
    return <MobileWorldMessage message={copy.game.moveReplacementUnavailable} />;
  return (
    <MoveLearningPanel
      copy={copy}
      className="h-full"
      pending={state.moveReplacement}
      moves={state.moveReplacement.moves}
      onSelect={function chooseMove(index) {
        onAction({ type: "select-deferred-move", index });
      }}
      onConfirm={function approveMove() {
        onAction({ type: "confirm-deferred-move" });
      }}
      onCancel={function cancelMove() {
        onAction({ type: "back" });
      }}
      onSkip={function skipMove() {
        onAction({ type: "skip-deferred-move" });
      }}
      onConfirmSkip={function giveUpMove() {
        onAction({ type: "confirm-deferred-move-skip" });
      }}
    />
  );
}

export function MobilePcPanel({
  copy,
  onAction,
  state,
}: {
  copy: PokeLoungeCopy;
  onAction(action: MobileWorldUiAction): void;
  state: MobileWorldUiState;
}) {
  const isPartyFocused = state.pcFocus === "party";
  const selected = isPartyFocused
    ? state.party.find(slot => slot.slotIndex === state.selectedPartySlotIndex && !slot.isEmpty)
    : state.box.find(slot => slot.selected);
  return (
    <div className="grid min-w-0 shrink-0 content-start gap-3" data-poke-lounge-pc-panel="true">
      <div
        className="grid grid-cols-2 gap-2"
        role="group"
        aria-label={getMobileUiCopy(copy.locale).pcLabel}
      >
        <button
          type="button"
          className="min-h-12 touch-manipulation rounded-[7px] border-2 border-[#456778] bg-[#e1edf0] p-2 text-base font-black text-[#304550] shadow-[0_3px_0_#17231c] active:translate-y-[3px] active:shadow-none data-[selected=true]:bg-[linear-gradient(#5c93ad_50%,#3e708b_50%)] data-[selected=true]:text-[#fffdf0] data-[selected=true]:shadow-[inset_0_-4px_0_#efcb64]"
          data-selected={isPartyFocused}
          aria-pressed={isPartyFocused}
          onClick={() => onAction({ type: "select-pc-focus", focus: "party" })}
        >
          {copy.mobile.pcParty}
        </button>
        <button
          type="button"
          className="min-h-12 touch-manipulation rounded-[7px] border-2 border-[#456778] bg-[#e1edf0] p-2 text-base font-black text-[#304550] shadow-[0_3px_0_#17231c] active:translate-y-[3px] active:shadow-none data-[selected=true]:bg-[linear-gradient(#5c93ad_50%,#3e708b_50%)] data-[selected=true]:text-[#fffdf0] data-[selected=true]:shadow-[inset_0_-4px_0_#efcb64]"
          data-selected={!isPartyFocused}
          aria-pressed={!isPartyFocused}
          onClick={() => onAction({ type: "select-pc-focus", focus: "box" })}
        >
          {copy.mobile.pcBox}
        </button>
      </div>
      <div
        className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border-[3px] border-[#597681] bg-[#fffdf0] p-3 text-[#304550] shadow-[inset_0_0_0_2px_#fffdf0,inset_0_0_0_4px_#c3d2c5] [&>div]:min-w-0 [&>div]:flex-1 [&>div]:[overflow-wrap:anywhere] [&_p]:m-0 [&_p]:text-sm [&_p]:leading-[1.5] [&_p]:[overflow-wrap:anywhere]"
        data-poke-lounge-pc-selection="true"
      >
        {selected ? (
          <>
            <MobilePokemonThumbnail sprite={selected.sprite} />
            <div>
              <strong>
                <PokemonName pokemon={selected} locale={copy.locale} />
              </strong>
              <p>
                Lv.{selected.level} · HP {formatMobileHp(selected.currentHp, selected.maxHp, null)}
              </p>
            </div>
          </>
        ) : (
          // Nothing is picked yet (e.g. right after opening the PC or withdrawing);
          // "empty" here would contradict the filled list below.
          <p>{getMobileUiCopy(copy.locale).pcNoSelection}</p>
        )}
      </div>
      <div
        className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,88px),1fr))] gap-[9px] rounded-lg border-[3px] border-[#6d929b] bg-[#c2ded7] bg-[linear-gradient(#fffdf044_1px,transparent_1px),linear-gradient(90deg,#fffdf044_1px,transparent_1px)] bg-[length:20px_20px] p-3 shadow-[inset_0_0_0_2px_#f4fae9]"
        data-poke-lounge-pc-grid="true"
      >
        {isPartyFocused ? (
          state.party.map(pokemon => (
            <button
              key={pokemon.slotIndex}
              type="button"
              className="relative flex min-h-[108px] min-w-0 touch-manipulation flex-col items-center justify-center gap-1 rounded-[7px] border-2 border-[#779a8f] bg-[#f0f7e6] px-1 py-2 text-center text-[#304550] shadow-[inset_0_0_0_2px_#fffdf0] focus-visible:outline-3 focus-visible:outline-[#246b85] focus-visible:outline-offset-2 data-[empty=true]:border-dashed data-[empty=true]:bg-[#d5e7d9] data-[fainted=true]:bg-[#ebd7cf] data-[selected=true]:border-[#ab7334] data-[selected=true]:bg-[#fff0ba] data-[selected=true]:shadow-[inset_0_0_0_2px_#fffdf0,0_2px_0_#8e6a36] [&_strong]:flex [&_strong]:max-w-full [&_strong]:gap-0.5 [&_strong]:text-[13px] [&_strong]:leading-[1.3] [&_strong]:whitespace-nowrap [&_strong_span]:text-[13px]! [&_strong_span]:whitespace-nowrap! [&_small]:text-xs!"
              data-poke-lounge-pc-party-slot={pokemon.slotIndex}
              data-selected={pokemon.slotIndex === state.selectedPartySlotIndex}
              data-empty={pokemon.isEmpty || undefined}
              data-fainted={pokemon.currentHp === 0 || undefined}
              aria-pressed={pokemon.slotIndex === state.selectedPartySlotIndex}
              onClick={() => onAction({ type: "select-pc-party", slotIndex: pokemon.slotIndex })}
            >
              <span
                className="absolute top-1 left-[5px] font-mono text-[10px] leading-[1.3] font-bold text-[#657c7d]"
                aria-hidden="true"
              >
                {String(pokemon.slotIndex + 1).padStart(2, "0")}
              </span>
              {pokemon.isEmpty ? (
                <span
                  className="grid size-14 place-items-center text-2xl text-[#7a9a8a]"
                  aria-hidden="true"
                >
                  ＋
                </span>
              ) : (
                <MobilePokemonThumbnail sprite={pokemon.sprite} />
              )}
              <strong>
                {pokemon.isEmpty ? (
                  copy.partySlotLabel(pokemon.slotIndex + 1)
                ) : (
                  <PokemonName pokemon={pokemon} locale={copy.locale} />
                )}
              </strong>
              <small>{pokemon.isEmpty ? copy.partySlotEmpty : `Lv.${pokemon.level}`}</small>
            </button>
          ))
        ) : state.box.length ? (
          state.box.map(pokemon => (
            <button
              key={pokemon.boxIndex}
              type="button"
              className="relative flex min-h-[108px] min-w-0 touch-manipulation flex-col items-center justify-center gap-1 rounded-[7px] border-2 border-[#779a8f] bg-[#f0f7e6] px-1 py-2 text-center text-[#304550] shadow-[inset_0_0_0_2px_#fffdf0] focus-visible:outline-3 focus-visible:outline-[#246b85] focus-visible:outline-offset-2 data-[empty=true]:border-dashed data-[empty=true]:bg-[#d5e7d9] data-[fainted=true]:bg-[#ebd7cf] data-[selected=true]:border-[#ab7334] data-[selected=true]:bg-[#fff0ba] data-[selected=true]:shadow-[inset_0_0_0_2px_#fffdf0,0_2px_0_#8e6a36] [&_strong]:flex [&_strong]:max-w-full [&_strong]:gap-0.5 [&_strong]:text-[13px] [&_strong]:leading-[1.3] [&_strong]:whitespace-nowrap [&_strong_span]:text-[13px]! [&_strong_span]:whitespace-nowrap! [&_small]:text-xs!"
              data-poke-lounge-pc-box-slot={pokemon.boxIndex}
              data-selected={pokemon.selected}
              data-fainted={pokemon.currentHp === 0 || undefined}
              aria-pressed={pokemon.selected}
              onClick={() => onAction({ type: "select-pc-box", boxIndex: pokemon.boxIndex })}
            >
              <span
                className="absolute top-1 left-[5px] font-mono text-[10px] leading-[1.3] font-bold text-[#657c7d]"
                aria-hidden="true"
              >
                {String(pokemon.boxIndex + 1).padStart(2, "0")}
              </span>
              <MobilePokemonThumbnail sprite={pokemon.sprite} />
              <strong>
                <PokemonName pokemon={pokemon} locale={copy.locale} />
              </strong>
              <small>Lv.{pokemon.level}</small>
            </button>
          ))
        ) : (
          <p className="col-span-full p-5 text-center text-[#49665e]">{copy.game.empty}</p>
        )}
      </div>
    </div>
  );
}

function MobileWorldMessage({ message }: { message: string }) {
  return message ? (
    <p className="m-0 rounded-lg border-[3px] border-[#304550] bg-[#fffdf0] px-3.5 py-3 text-sm leading-[1.5] font-extrabold text-[#304550] shadow-[inset_0_0_0_2px_#fffdf0,inset_0_0_0_4px_#a8bcb1]">
      {message}
    </p>
  ) : null;
}

function MobileWorldTask({
  copy,
  state,
  onAction,
  gameStateStore,
  competitive,
}: {
  copy: PokeLoungeCopy;
  state: MobileWorldUiState;
  onAction(action: MobileWorldUiAction): void;
  gameStateStore?: GameStateStore;
  competitive?: boolean;
}) {
  const text = getMobileUiCopy(copy.locale);
  const pokemon = state.party.find(
    candidate => candidate.slotIndex === state.selectedPartySlotIndex && !candidate.isEmpty,
  );
  let body: ReactNode;
  let confirm: (() => void) | undefined;
  let confirmLabel = "";
  let disabled = false;
  const goBack = () => onAction({ type: "close" });
  const canGoBack = state.screen !== "inventory-move-replace";
  // Without a back button the screen stays: the move has to be chosen or given up there.
  useBackEntry(true, () => {
    if (canGoBack) goBack();
  });
  if (state.screen === "party") {
    const party = state.party.filter(slot => !slot.isEmpty);
    body = (
      <>
        <MobilePartyCardGrid>
          {party.map(slot => (
            <MobilePokemonCard
              key={slot.slotIndex}
              copy={copy}
              pokemon={slot}
              slotIndex={slot.slotIndex}
              selected={slot.isActive}
              badge={slot.isActive ? copy.partySlotLead : undefined}
              disabled={!slot.canSetAsLead}
              reason={
                !slot.isActive
                  ? slot.canSetAsLead
                    ? copy.mobile.setLead
                    : copy.game.leadUnavailable
                  : undefined
              }
              onSelect={() => onAction({ type: "set-party-lead", slotIndex: slot.slotIndex })}
            />
          ))}
        </MobilePartyCardGrid>
        <p>{text.partyHelp}</p>
        <MobileWorldMessage message={state.message} />
      </>
    );
  } else if (state.screen === "inventory-move-replace") {
    body = <MobileDeferredMoveReplacement copy={copy} state={state} onAction={onAction} />;
  } else if (state.screen === "pc") {
    body = <MobilePcPanel copy={copy} state={state} onAction={onAction} />;
    confirm = () => onAction({ type: "confirm-pc-selection" });
    const boxTarget = state.box.find(slot => slot.selected);
    // The footer stays in view while the grid scrolls, so it names what will be taken out.
    confirmLabel =
      state.pcFocus === "box"
        ? boxTarget
          ? `${copy.mobile.withdraw} · ${boxTarget.name}`
          : copy.mobile.withdraw
        : state.pcSwapPending
          ? copy.mobile.pcSwap
          : copy.mobile.deposit;
    disabled = state.pcFocus === "party" ? !pokemon : !state.box.some(slot => slot.selected);
  } else {
    body = <MobileWorldHelpScreen copy={copy} state={state} />;
  }
  return (
    <MobileTaskScreen
      title={state.title}
      name={`world-${state.screen}`}
      className="[&_button]:min-h-14 [&_button_span]:text-base [&_button_span]:whitespace-normal [&_button_small]:text-sm [&_p]:text-sm [&_p]:whitespace-pre-line [&_li]:bg-[#fffef5] [&_li_b]:text-base [&_li_span]:text-sm"
      backLabel={copy.mobile.back}
      onBack={canGoBack ? goBack : undefined}
      returnFocusSelector={MOBILE_GAME_FOCUS_SELECTOR}
      context={
        competitive ? (
          <MobileGameSummary copy={copy} gameStateStore={gameStateStore} competitive />
        ) : undefined
      }
      footer={
        confirm ? (
          <>
            {state.screen === "pc" ? <MobileWorldMessage message={state.message} /> : null}
            <button
              type="button"
              className="min-h-14 w-full touch-manipulation rounded-lg border-2 border-[#304550] bg-[linear-gradient(#5c9268_50%,#3a694c_50%)] px-3 py-2 font-bold text-white shadow-[var(--hg-button)] focus-visible:outline-3 focus-visible:outline-[#a45a14] focus-visible:outline-offset-3 disabled:cursor-default disabled:border-[#8d9c98] disabled:bg-[#d8e0d6] disabled:bg-none disabled:text-[#536164] disabled:shadow-[inset_0_0_0_2px_#eef0e8]"
              onClick={confirm}
              disabled={disabled}
            >
              {confirmLabel}
            </button>
          </>
        ) : undefined
      }
    >
      {body}
    </MobileTaskScreen>
  );
}
