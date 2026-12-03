"use client";

import { Button } from "@/components/ui/button";
import { getBattleMoveDetails } from "@/features/poke-lounge/presentation/battle/move-details";
import { cn } from "@/lib/utils";
import { getRuntimePokemonMoveDetails } from "@poke-lounge/battle/adventure/data/game-data-json";
import { useEffect, useId, useRef, type KeyboardEvent } from "react";
import type { PokeLoungeCopy } from "../../../poke-lounge-copy";
import { localizeTypeName } from "../i18n/runtime-game-localization";
import { getMoveLearningCopy } from "./move-learning-copy";
import type { MoveLearningChoice, MoveLearningSummary } from "./move-learning-model";

const PANEL_CLASS =
  "flex w-full min-w-0 flex-col gap-3 rounded-xl border-[3px] border-[#28583c] bg-[#f8fbef] p-[clamp(12px,2.5cqw,22px)] text-[clamp(14px,2cqw,20px)] leading-6 text-[#17251c] shadow-[0_5px_0_#17251c] [overflow-wrap:anywhere]";

const MOVE_CARD_CLASS =
  "grid min-w-0 gap-1 rounded-lg border-2 border-[#ad8639] bg-[#fff0bd] px-3.5 py-2.5";

const ACTION_CLASS =
  "h-auto min-h-11 min-w-0 flex-1 rounded-[7px] border-2 border-[#28583c] bg-white px-3.5 py-[9px] font-bold whitespace-normal text-[#17251c] shadow-none hover:bg-[#edf4e8] hover:text-[#17251c] focus-visible:border-[#28583c] focus-visible:ring-0 focus-visible:outline-3 focus-visible:outline-[#bb7414] focus-visible:outline-offset-3 disabled:cursor-default disabled:opacity-55";

const PRIMARY_ACTION_CLASS = "bg-[#28583c] text-white hover:bg-[#214b33] hover:text-white";

/** The new move and every current move share these columns, so their numbers line up. */
const MOVE_COLUMNS_CLASS =
  "grid min-w-0 grid-cols-[44px_minmax(0,1fr)_34px_34px_26px] items-center gap-x-1.5 data-[wide-type=true]:grid-cols-[58px_minmax(0,1fr)_34px_34px_26px]";

const MOVE_DESCRIPTION_CLASS =
  "mt-1.5 block !text-sm leading-normal font-normal whitespace-normal text-[#33463b]";

const TYPE_COLORS: Record<number, string> = {
  0: "bg-[#dedfd2]",
  1: "bg-[#e5b3a4]",
  2: "bg-[#cfd8f0]",
  3: "bg-[#dcbfe0]",
  4: "bg-[#e6d3a3]",
  5: "bg-[#d5c9a0]",
  6: "bg-[#d3dc9c]",
  7: "bg-[#c9bddd]",
  8: "bg-[#cfd6dc]",
  10: "bg-[#f2b582]",
  11: "bg-[#b6d8e6]",
  12: "bg-[#c4dbab]",
  13: "bg-[#f3df86]",
  14: "bg-[#f3bccb]",
  15: "bg-[#c5e8e6]",
  16: "bg-[#bfc0ee]",
  17: "bg-[#4b4550] text-white",
};

interface MoveLineData {
  id?: number;
  name: string;
  maxPp?: number;
  type?: string;
}

function getMoveLine(move: MoveLineData, locale: PokeLoungeCopy["locale"]) {
  const data = move.id == null ? null : getRuntimePokemonMoveDetails(move.id);
  return {
    details: data ? getBattleMoveDetails(data, locale) : null,
    maxPp: move.maxPp ?? data?.pp,
    type: move.type ?? (data ? localizeTypeName(data.typeName, locale) : null),
    typeColor: TYPE_COLORS[data?.typeId ?? 0],
  };
}

function MoveLine({
  copy,
  move,
  summaryId,
  expanded,
}: {
  copy: PokeLoungeCopy;
  move: MoveLineData;
  summaryId?: string;
  expanded: boolean;
}) {
  const { details, maxPp, type, typeColor } = getMoveLine(move, copy.locale);
  const summary = [type, details?.category, details?.stats, maxPp == null ? null : `PP ${maxPp}`];

  return (
    <span className="block w-full min-w-0">
      <span className={MOVE_COLUMNS_CLASS} data-wide-type={copy.locale !== "ko-KR"}>
        <span
          className={cn(
            "rounded px-0.5 py-0.5 text-center !text-[13px] leading-tight font-bold !whitespace-nowrap text-[#26342c]",
            copy.locale !== "ko-KR" && "!text-xs",
            typeColor,
          )}
          aria-hidden="true"
        >
          {type}
        </span>
        <strong className="min-w-0 text-[17px] leading-snug font-bold">{move.name}</strong>
        {[details?.power, details?.accuracy, maxPp].map(function renderNumber(value, index) {
          return (
            <span
              key={index}
              className="text-right text-base font-normal tabular-nums"
              aria-hidden="true"
            >
              {value ?? "—"}
            </span>
          );
        })}
      </span>
      <span id={summaryId} className="sr-only">
        {summary.filter(Boolean).join(" · ")}
      </span>
      {expanded && details && (
        <span className={MOVE_DESCRIPTION_CLASS}>
          <b>{details.category}</b> · {details.description}
        </span>
      )}
    </span>
  );
}

function stopButtonKeyPropagation(event: KeyboardEvent<HTMLElement>): void {
  if (
    event.target instanceof HTMLButtonElement &&
    (event.code === "Enter" || event.code === "Space")
  ) {
    event.stopPropagation();
    if (event.repeat) event.preventDefault();
  }
}

export function MoveLearningPanel({
  copy,
  pending,
  moves,
  className,
  disabled = false,
  onSelect,
  onConfirm,
  onCancel,
  onSkip,
}: {
  copy: PokeLoungeCopy;
  pending: MoveLearningSummary;
  moves: MoveLearningChoice[];
  className?: string;
  disabled?: boolean;
  onSelect(index: number): void;
  onConfirm(): void;
  onCancel(): void;
  onSkip(): void;
}) {
  const text = getMoveLearningCopy(copy.locale);
  const titleId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const selectedRef = useRef<HTMLButtonElement>(null);
  const selected =
    pending.confirmationIndex == null
      ? null
      : moves.find(function findMove(move) {
          return move.index === pending.confirmationIndex;
        });
  const selectedIndex = selected?.index ?? null;

  useEffect(
    function showSelection() {
      if (selectedIndex === null) return;
      // Off the move button, so that Enter approves instead of pressing the same move again.
      headingRef.current?.focus({ preventScroll: true });
      selectedRef.current?.scrollIntoView({ block: "nearest" });
    },
    [selectedIndex],
  );

  return (
    <section
      className={cn(
        "flex max-h-full min-h-0 w-full min-w-0 flex-col gap-3 font-sans text-base leading-normal break-keep text-[#17251c] [overflow-wrap:anywhere]",
        className,
      )}
      aria-labelledby={titleId}
      data-poke-lounge-move-learning={selected ? "confirm" : "select"}
      onKeyDownCapture={stopButtonKeyPropagation}
      onKeyUpCapture={stopButtonKeyPropagation}
    >
      <div
        className="-m-1.5 min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5 [scroll-padding-block:6px]"
        tabIndex={0}
        role="region"
        aria-labelledby={titleId}
      >
        {pending.remainingSeconds != null && (
          <p className="m-0 mb-2 font-bold tabular-nums" role="timer">
            {text.chooseTimer(pending.remainingSeconds)}
          </p>
        )}
        <div
          className={cn(MOVE_COLUMNS_CLASS, "px-3 pb-1 text-right text-[13px] text-[#4b5d58]")}
          data-wide-type={copy.locale !== "ko-KR"}
        >
          <h2
            id={titleId}
            className="col-span-2 m-0 text-left text-[15px] font-bold text-[#17251c]"
          >
            {text.newMoveOf(pending.pokemonName)}
          </h2>
          <span aria-hidden="true">{text.power}</span>
          <span aria-hidden="true">{text.accuracy}</span>
          <span aria-hidden="true">PP</span>
        </div>
        <div className="rounded-lg border-2 border-[#ad8639] bg-[#fff0bd] p-2.5">
          <MoveLine
            copy={copy}
            move={{
              id: pending.newMoveId,
              name: pending.newMoveName,
              type: pending.newMoveType,
              maxPp: pending.newMoveMaxPp,
            }}
            expanded
          />
        </div>
        <h3
          ref={headingRef}
          className="mx-0.5 mt-4 mb-2 text-base font-bold focus:outline-none"
          tabIndex={-1}
        >
          {text.chooseForget}
        </h3>
        <div className="grid gap-1.5">
          {moves.map(function renderMove(move) {
            const isSelected = selectedIndex === move.index;
            return (
              <Button
                key={move.index}
                ref={isSelected ? selectedRef : undefined}
                type="button"
                variant="outline"
                className={cn(
                  "block h-auto min-h-12 w-full min-w-0 touch-manipulation rounded-lg border-2 border-[#a8bcb1] bg-white px-2.5 py-2 text-left text-base whitespace-normal text-[#17251c] shadow-none hover:bg-[#edf4e8] hover:text-[#17251c] focus-visible:border-[#28583c] focus-visible:ring-0 focus-visible:outline-3 focus-visible:outline-[#bb7414] focus-visible:outline-offset-2 disabled:cursor-default disabled:opacity-55",
                  // The arrow-key cursor; a touch screen has none.
                  !selected && move.selected && "pointer-fine:border-[#28583c]",
                  isSelected && "border-[#9c3f26] bg-[#fdeee7] hover:bg-[#fdeee7]",
                )}
                disabled={disabled}
                data-selected={isSelected}
                data-poke-lounge-move-choice={move.index}
                aria-pressed={isSelected}
                aria-label={`${move.name} · ${copy.mobile.forgetMove} → ${pending.newMoveName}`}
                aria-describedby={`${titleId}-move-${move.index}`}
                onClick={function chooseMove() {
                  if (isSelected) return;
                  if (selected) onCancel();
                  onSelect(move.index);
                }}
              >
                <MoveLine
                  copy={copy}
                  move={move}
                  summaryId={`${titleId}-move-${move.index}`}
                  expanded={isSelected}
                />
              </Button>
            );
          })}
        </div>
        <p className="sr-only" role="status">
          {selected ? text.question(pending.pokemonName, selected.name, pending.newMoveName) : ""}
        </p>
      </div>
      <div className="grid shrink-0 grid-cols-[auto_minmax(0,1fr)] gap-2">
        <Button
          type="button"
          variant="outline"
          className={ACTION_CLASS}
          disabled={disabled}
          onClick={function skipMove() {
            // The first step back only clears the choice.
            if (selected) onCancel();
            onSkip();
          }}
        >
          {copy.mobile.doNotLearnMove}
        </Button>
        <Button
          type="button"
          className={cn(
            ACTION_CLASS,
            PRIMARY_ACTION_CLASS,
            !selected && "border-[#c3ccbb] bg-[#e3e8dc] text-[#56635a] disabled:opacity-100",
          )}
          disabled={disabled || !selected}
          data-primary="true"
          data-poke-lounge-approve-move
          onClick={onConfirm}
        >
          {selected ? text.confirm(selected.name) : text.chooseFirst}
        </Button>
      </div>
    </section>
  );
}

export function LearnedMoveNotice({
  copy,
  move,
  message,
  disabled,
  onContinue,
}: {
  copy: PokeLoungeCopy;
  move: MoveLearningSummary;
  message: string;
  disabled: boolean;
  onContinue(): void;
}) {
  const text = getMoveLearningCopy(copy.locale);
  const learned = getMoveLine(
    {
      id: move.newMoveId,
      name: move.newMoveName,
      type: move.newMoveType,
      maxPp: move.newMoveMaxPp,
    },
    copy.locale,
  );

  return (
    <section
      className={PANEL_CLASS}
      data-poke-lounge-move-learned="true"
      aria-label={text.learned}
      onKeyDownCapture={stopButtonKeyPropagation}
      onKeyUpCapture={stopButtonKeyPropagation}
    >
      <h2 className="m-0 text-[1.25em] font-bold">{move.pokemonName}</h2>
      <div className={MOVE_CARD_CLASS}>
        <strong className="text-[1.4em]">{move.newMoveName}</strong>
        <span className="text-xs leading-snug text-[#43553f]">
          {[learned.type, learned.maxPp == null ? null : `PP ${learned.maxPp}/${learned.maxPp}`]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </div>
      <p
        className="m-0 text-[1.05em] font-bold whitespace-pre-line"
        role="status"
        data-poke-lounge-mobile-battle-message="true"
      >
        {message}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          className={cn(ACTION_CLASS, PRIMARY_ACTION_CLASS)}
          data-primary="true"
          disabled={disabled}
          onClick={onContinue}
        >
          {text.next}
        </Button>
      </div>
    </section>
  );
}
