"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { PokeLoungeLocale } from "@/components/poke-lounge/poke-lounge-copy";
import {
  localizeMoveName,
  localizePokemonName,
  localizeTypeName,
} from "@/components/poke-lounge/runtime/game/i18n/runtime-game-localization";
import {
  MessageBox,
  PixelButton,
  PixelPanel,
} from "@/components/poke-lounge/ui/poke-lounge-ui-primitives";
import { getPokemonIdentityKey } from "@/features/poke-lounge/domain/player/player-helpers";
import { getBattleMoveDetails } from "@/features/poke-lounge/presentation/battle/move-details";
import { getRuntimePokemonMoveDetails } from "@poke-lounge/battle/adventure/data/game-data-json";
import { LeagueApiError } from "../api/core";
import {
  learnTutorMove,
  loadTutorProgress,
  requestTutorOffer,
  toTutorClock,
  tutorCanTeach,
  tutorChangeInMs,
  type LeagueTutorOffer,
  type TutorClock,
} from "../api/tutor";
import type { GrowthSession } from "./league-growth-screen";
import { tutorCopy } from "./tutor-copy";
import { applyTutorLessons, tutorMoves } from "./tutor-save";

type Options = { kind: "options"; monId: string; offer: LeagueTutorOffer };
type Request =
  | { kind: "offer"; monId: string; refresh?: boolean }
  | { kind: "learn"; options: Options; moveId: number; forgotMoveId: number | null };
type Screen =
  | { kind: "line"; text: string; next: "close" | "choose"; back?: "choose" }
  | { kind: "choose" }
  | { kind: "loading" }
  | Options
  | { kind: "forget"; options: Options; moveId: number }
  | { kind: "failure"; request: Request; unknown: boolean };

const CHOOSE = { kind: "choose" } as const;
const ACTION_CLASS = "min-h-10 px-3 py-2 text-start whitespace-normal [overflow-wrap:anywhere]";
const CONFIRM_KEYS = ["Enter", "Space", "KeyZ"];
const BACK_KEYS = ["Escape", "KeyX"];

function TutorPanel({
  labelId,
  line,
  onBack,
  children,
}: {
  labelId: string;
  line?: boolean;
  onBack(): void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = panel.current;
    (root?.querySelector<HTMLButtonElement>("button:not(:disabled)") ?? root)?.focus();
  }, []);
  const dialog = (
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelId}
      tabIndex={-1}
      className={`absolute inset-x-2 z-[20001] overflow-y-auto overscroll-contain outline-none [overflow-wrap:anywhere] ${
        line
          ? "bottom-2 max-h-[calc(100%-1rem)]"
          : "top-[calc(var(--poke-lounge-mobile-letterbox-top,0px)+0.5rem)] bottom-[calc(var(--poke-lounge-mobile-letterbox-bottom,0px)+0.5rem)]"
      }`}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
        if (BACK_KEYS.includes(event.code)) {
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) onBack();
          return;
        }
        if (CONFIRM_KEYS.includes(event.code)) {
          event.stopPropagation();
          if (event.repeat || event.code === "KeyZ") event.preventDefault();
          if (!event.repeat && event.code === "KeyZ" && event.target instanceof HTMLButtonElement)
            event.target.click();
          return;
        }
        if (!["Tab", "ArrowDown", "ArrowUp"].includes(event.code)) return;
        const buttons = Array.from(
          event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
        );
        if (!buttons.length) {
          event.preventDefault();
          return;
        }
        const index = buttons.findIndex(button => button === event.target);
        const backwards = event.code === "ArrowUp" || (event.code === "Tab" && event.shiftKey);
        const next =
          index < 0 ? (backwards ? buttons.length - 1 : 0) : index + (backwards ? -1 : 1);
        event.preventDefault();
        buttons[(next + buttons.length) % buttons.length]?.focus();
      }}
    >
      {children}
    </div>
  );
  // A line sits on the field picture; lists need the room of the whole field shell.
  const shell = line ? null : document.querySelector("[data-poke-lounge-league-mobile-field]");
  return shell ? createPortal(dialog, shell) : dialog;
}

function TutorMoveCard({
  id,
  hm,
  locale,
  onClick,
}: {
  id: number;
  hm: boolean;
  locale: PokeLoungeLocale;
  onClick(): void;
}) {
  const move = getRuntimePokemonMoveDetails(id);
  if (!move) return null;
  const details = getBattleMoveDetails(move, locale);
  return (
    <PixelButton className={`${ACTION_CLASS} grid justify-start gap-1`} onClick={onClick}>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <strong>{localizeMoveName(move.name, locale)}</strong>
        {hm && <span className="rounded border px-1 text-xs">{tutorCopy(locale).hm}</span>}
      </span>
      <span className="text-xs font-medium">
        {localizeTypeName(move.typeName, locale)} · {details.category}
      </span>
      <span className="text-xs font-medium">
        {details.stats} · PP {move.pp}
      </span>
      <span className="text-xs font-normal whitespace-pre-line">{details.description}</span>
    </PixelButton>
  );
}

export function TutorFlow({
  session,
  locale,
  confirmLabel,
  clock,
  onClock,
  onClose,
}: {
  session: GrowthSession;
  locale: PokeLoungeLocale;
  confirmLabel: string;
  clock: TutorClock;
  onClock(clock: TutorClock): void;
  onClose(): void;
}) {
  const copy = tutorCopy(locale);
  const { storage, store } = session;
  const save = storage.getEnvelope();
  const waitText = (now: TutorClock) => {
    const minutes = Math.max(1, Math.ceil(tutorChangeInMs(now) / 60_000));
    return copy.wait(Math.floor(minutes / 60), minutes % 60);
  };
  const id = useId();
  const [screen, setScreen] = useState<Screen>(() => {
    const open = tutorCanTeach(clock);
    return {
      kind: "line",
      text: open ? copy.greeting(waitText(clock)) : copy.resting(waitText(clock)),
      next: open ? "choose" : "close",
    };
  });
  const pending = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      pending.current?.abort();
      pending.current = null;
    },
    [],
  );

  function readParty() {
    const current = storage.getEnvelope();
    return store.getCurrentLocalPlayer().party.flatMap(({ pokemon, slotIndex }) => {
      if (!pokemon) return [];
      const key = getPokemonIdentityKey(pokemon);
      return [
        {
          slotIndex,
          pokemon,
          monId: key ? current.league.monIds[key] : undefined,
          name: localizePokemonName(pokemon.name, locale),
          moves: tutorMoves(pokemon),
        },
      ];
    });
  }
  const findMon = (monId: string) => readParty().find(mon => mon.monId === monId);
  const moveName = (moveId: number) =>
    localizeMoveName(getRuntimePokemonMoveDetails(moveId)?.name ?? `#${moveId}`, locale);
  const canTeach = (id: number, known: readonly { id: number }[]) =>
    !known.some(move => move.id === id) && getRuntimePokemonMoveDetails(id) !== null;
  function offeredMoves(offer: LeagueTutorOffer, known: readonly { id: number }[]) {
    return [
      ...offer.generalMoveIds.map(id => ({ id, hm: false })),
      ...(offer.hmMoveId === null ? [] : [{ id: offer.hmMoveId, hm: true }]),
    ].filter(move => canTeach(move.id, known));
  }

  function showResting(now: TutorClock) {
    onClock(now);
    setScreen({ kind: "line", text: copy.resting(waitText(now)), next: "close" });
  }

  async function syncLessons(signal: AbortSignal) {
    const progress = await loadTutorProgress(save.runId, signal);
    signal.throwIfAborted();
    const lessons = progress.tutorLessons ?? [];
    const current = storage.getEnvelope();
    const next = applyTutorLessons(current, lessons);
    if (next !== current) {
      storage.replace(next, true);
      store.reloadLocalPlayersFromStorage();
    }
    const now = toTutorClock(progress.tutor);
    onClock(now);
    return { lessons, clock: now };
  }

  async function offerMoves(monId: string, signal: AbortSignal, refresh?: boolean) {
    if (refresh) {
      const { clock: now } = await syncLessons(signal);
      if (!tutorCanTeach(now)) return showResting(now);
    }
    const selected = findMon(monId);
    if (!selected) return setScreen(CHOOSE);
    const offer = await requestTutorOffer(
      save.runId,
      {
        monId,
        speciesId: selected.pokemon.speciesId,
        level: selected.pokemon.level,
        moveIds: selected.moves.map(move => move.id),
      },
      signal,
    );
    signal.throwIfAborted();
    const latest = findMon(monId);
    if (!latest) return setScreen(CHOOSE);
    if (offeredMoves(offer, latest.moves).length) setScreen({ kind: "options", monId, offer });
    else
      setScreen({
        kind: "line",
        text: copy.nothingToTeach(latest.name),
        next: "choose",
        back: "choose",
      });
  }

  async function submit(request: Request) {
    if (pending.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    pending.current = controller;
    const timeout = setTimeout(() => controller.abort(), 20_000);
    setScreen({ kind: "loading" });
    let attempt = request;
    let recorded = false;
    try {
      for (;;) {
        try {
          if (attempt.kind === "offer") {
            await offerMoves(attempt.monId, signal, attempt.refresh);
          } else {
            const { options, moveId, forgotMoveId } = attempt;
            const selected = findMon(options.monId);
            if (!selected) return setScreen(CHOOSE);
            await learnTutorMove(options.offer.offerId, moveId, forgotMoveId, signal);
            recorded = true;
            // A repeat can succeed after another tab learned this move with a different forget slot.
            const { lessons } = await syncLessons(signal);
            const lesson = lessons.find(item => item.offerId === options.offer.offerId);
            if (
              !lesson ||
              !storage.getEnvelope().league.appliedTutorOfferIds?.includes(lesson.offerId)
            )
              throw new Error("LEAGUE_TUTOR_NOT_APPLIED");
            setScreen({
              kind: "line",
              text: copy.learned(selected.name, moveName(lesson.moveId)),
              next: "close",
            });
          }
          break;
        } catch (error) {
          if (pending.current !== controller) return;
          const code = error instanceof LeagueApiError ? error.code : undefined;
          if (
            !recorded &&
            code === "LEAGUE_TUTOR_OFFER_USED" &&
            (attempt.kind === "learn" || !attempt.refresh)
          ) {
            attempt = {
              kind: "offer",
              monId: attempt.kind === "learn" ? attempt.options.monId : attempt.monId,
              refresh: true,
            };
            continue;
          }
          if (!recorded && error instanceof LeagueApiError && code === "LEAGUE_TUTOR_NO_LESSONS") {
            const detail = error.detail as { tutor?: LeagueTutorOffer["tutor"] } | undefined;
            return showResting(toTutorClock(detail?.tutor ?? { nextChangeInMs: 0, learned: true }));
          }
          const unknown =
            recorded ||
            signal.aborted ||
            (error instanceof LeagueApiError &&
              (error.code === "NETWORK" ||
                error.status >= 500 ||
                (error.status >= 200 && error.status < 300)));
          setScreen({ kind: "failure", request: attempt, unknown });
          break;
        }
      }
    } finally {
      clearTimeout(timeout);
      if (pending.current === controller) pending.current = null;
    }
  }

  function learn(options: Options, moveId: number, forgotMoveId: number | null) {
    const selected = findMon(options.monId);
    if (!selected) return setScreen(CHOOSE);
    if (!canTeach(moveId, selected.moves))
      return offeredMoves(options.offer, selected.moves).length
        ? setScreen(options)
        : setScreen({
            kind: "line",
            text: copy.nothingToTeach(selected.name),
            next: "choose",
            back: "choose",
          });
    const needsSlot = selected.moves.length >= 4;
    if (needsSlot && forgotMoveId === null) return setScreen({ kind: "forget", options, moveId });
    if (needsSlot && !selected.moves.some(move => move.id === forgotMoveId))
      return setScreen(options);
    void submit({ kind: "learn", options, moveId, forgotMoveId: needsSlot ? forgotMoveId : null });
  }

  function back() {
    switch (screen.kind) {
      case "line":
        if (screen.back === "choose") setScreen(CHOOSE);
        else onClose();
        break;
      case "choose":
        onClose();
        break;
      case "options":
        setScreen(CHOOSE);
        break;
      case "forget":
        setScreen(screen.options);
        break;
      case "failure":
        setScreen(
          screen.request.kind === "learn" && !screen.unknown ? screen.request.options : CHOOSE,
        );
        break;
      case "loading":
        break;
    }
  }
  if (screen.kind === "line")
    return (
      <TutorPanel key="line" labelId={id} line onBack={back}>
        <MessageBox
          aria-labelledby={`${id}-confirm`}
          aria-describedby={`${id}-text`}
          className="w-full justify-start gap-2 px-3 py-2 text-sm leading-snug [overflow-wrap:anywhere]"
          onClick={screen.next === "close" ? onClose : () => setScreen(CHOOSE)}
        >
          <span className="grid min-w-0 flex-1 gap-1">
            <strong id={id}>{copy.name}</strong>
            <span id={`${id}-text`}>{screen.text}</span>
            <span id={`${id}-confirm`} className="justify-self-end text-xs font-black">
              {confirmLabel} <span aria-hidden="true">▼</span>
            </span>
          </span>
        </MessageBox>
      </TutorPanel>
    );

  const options =
    screen.kind === "options" ? screen : screen.kind === "forget" ? screen.options : null;
  const mon = options && findMon(options.monId);
  let title: string;
  let body: ReactNode;
  let actions: ReactNode;
  if (screen.kind === "loading") {
    title = copy.loading;
  } else if (screen.kind === "failure") {
    title = screen.unknown ? copy.unknown : copy.failure;
    actions = (
      <>
        <PixelButton className={ACTION_CLASS} onClick={() => void submit(screen.request)}>
          {copy.retry}
        </PixelButton>
        <PixelButton className={ACTION_CLASS} onClick={back}>
          {copy.back}
        </PixelButton>
      </>
    );
  } else if (screen.kind === "options" && mon) {
    title = copy.options(mon.name);
    body = offeredMoves(screen.offer, mon.moves).map(move => (
      <TutorMoveCard
        key={move.id}
        {...move}
        locale={locale}
        onClick={() => learn(screen, move.id, null)}
      />
    ));
    actions = (
      <PixelButton className={ACTION_CLASS} onClick={back}>
        {copy.skip}
      </PixelButton>
    );
  } else if (screen.kind === "forget" && mon) {
    title = copy.forget;
    const newMove = moveName(screen.moveId);
    body = mon.moves.map(move => (
      <button
        type="button"
        key={move.id}
        className="min-h-10 rounded border px-4 py-2 text-start focus-visible:outline-2"
        onClick={() => learn(screen.options, screen.moveId, move.id)}
      >
        {localizeMoveName(move.name, locale)} → {newMove}
      </button>
    ));
    actions = (
      <PixelButton className={ACTION_CLASS} onClick={back}>
        {copy.back}
      </PixelButton>
    );
  } else {
    title = copy.choose;
    body = readParty().map(({ slotIndex, name, pokemon, moves, monId }) => (
      <PixelButton
        key={slotIndex}
        className={`${ACTION_CLASS} grid justify-start gap-1`}
        disabled={!monId}
        onClick={() => monId && void submit({ kind: "offer", monId })}
      >
        <strong>
          {name} · Lv. {pokemon.level}
        </strong>
        <span className="text-xs font-medium">
          {moves.map(move => localizeMoveName(move.name, locale)).join(" · ")}
        </span>
        {!monId && <span className="text-xs font-medium">{copy.unregistered}</span>}
      </PixelButton>
    ));
    actions = (
      <PixelButton className={ACTION_CLASS} onClick={onClose}>
        {copy.leave}
      </PixelButton>
    );
  }
  return (
    <TutorPanel key={screen.kind} labelId={id} onBack={back}>
      <PixelPanel className="grid min-h-full content-start gap-3 p-3 text-sm leading-snug">
        <h2 id={id} className="font-bold" role={screen.kind === "loading" ? "status" : undefined}>
          {title}
        </h2>
        {body && (
          <div className="grid min-w-0 content-start gap-2 [@media(max-height:540px)_and_(min-width:600px)]:grid-cols-3">
            {body}
          </div>
        )}
        {actions && <div className="flex flex-wrap content-start gap-2">{actions}</div>}
      </PixelPanel>
    </TutorPanel>
  );
}
