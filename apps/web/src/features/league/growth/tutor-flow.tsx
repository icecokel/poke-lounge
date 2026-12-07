"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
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
import {
  leagueTeachableMoves,
  leagueTutorWindowMoves,
  type LeagueLessonData,
} from "@poke-lounge/battle/league/growth/tutor-moves";
import { LeagueApiError } from "../api/core";
import {
  learnTutorMove,
  loadTutorProgress,
  requestTutorOffer,
  toTutorClock,
  tutorCanTeach,
  tutorChangeInMs,
  tutorLessonNumber,
  type LeagueTutorOffer,
  type TutorClock,
} from "../api/tutor";
import type { GrowthSession } from "./league-growth-screen";
import { tutorCopy } from "./tutor-copy";
import { applyTutorLessons, tutorMoves } from "./tutor-save";

const LESSON_DATA_PATH = "/game-data/lesson-data.json";

type Options = { kind: "options"; monId: string; offer: LeagueTutorOffer };
type Request =
  | { kind: "data" }
  | { kind: "offer"; monId: string; moveId: number; refresh?: boolean }
  | { kind: "learn"; options: Options; moveId: number; forgotMoveId: number | null };
type Back = "moves" | { party: number };
type Screen =
  | { kind: "line"; text: string; next: "close" | Back; back?: Back }
  | { kind: "moves" }
  | { kind: "party"; moveId: number }
  | { kind: "loading" }
  | { kind: "forget"; options: Options; moveId: number }
  | { kind: "failure"; request: Request; unknown: boolean };

const MOVES = { kind: "moves" } as const;
const ACTION_CLASS = "min-h-10 px-3 py-2 text-start whitespace-normal [overflow-wrap:anywhere]";
const CONFIRM_KEYS = ["Enter", "Space", "KeyZ"];
const BACK_KEYS = ["Escape", "KeyX"];

/** The tutor talks in the control dock: the trainer cannot move while talking anyway. */
export function TutorPanel({
  labelId,
  onBack,
  children,
}: {
  labelId: string;
  onBack(): void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = panel.current;
    (root?.querySelector<HTMLButtonElement>("button:not(:disabled)") ?? root)?.focus();
  }, []);
  return (
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelId}
      tabIndex={-1}
      className="absolute inset-0 overflow-y-auto overscroll-contain p-2 outline-none [overflow-wrap:anywhere]"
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
}

function TutorMoveCard({
  id,
  hm,
  learners,
  locale,
  onClick,
}: {
  id: number;
  hm: boolean;
  learners: number;
  locale: PokeLoungeLocale;
  onClick(): void;
}) {
  const move = getRuntimePokemonMoveDetails(id);
  if (!move) return null;
  const copy = tutorCopy(locale);
  const details = getBattleMoveDetails(move, locale);
  return (
    <PixelButton className={`${ACTION_CLASS} grid justify-start gap-1`} onClick={onClick}>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <strong>{localizeMoveName(move.name, locale)}</strong>
        {hm && <span className="rounded border px-1 text-xs">{copy.hm}</span>}
      </span>
      <span className="text-xs font-medium">
        {localizeTypeName(move.typeName, locale)} · {details.category} · {details.stats} · PP{" "}
        {move.pp}
      </span>
      <span className="text-xs font-normal whitespace-pre-line">{details.description}</span>
      <span className="text-xs font-bold">{copy.learners(learners)}</span>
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
      next: open ? "moves" : "close",
    };
  });
  const [lessons, setLessons] = useState<LeagueLessonData | null>(null);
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
  type PartyMon = ReturnType<typeof readParty>[number];
  const findMon = (monId: string) => readParty().find(mon => mon.monId === monId);
  const moveName = (moveId: number) =>
    localizeMoveName(getRuntimePokemonMoveDetails(moveId)?.name ?? `#${moveId}`, locale);
  const knows = (mon: PartyMon, moveId: number) => mon.moves.some(move => move.id === moveId);
  const canLearn = (mon: PartyMon, moveId: number, data: LeagueLessonData) =>
    !knows(mon, moveId) && Boolean(leagueTeachableMoves(mon.pokemon.speciesId, data)?.has(moveId));
  const windowMoves = (data: LeagueLessonData) => {
    const { generalMoveIds, hmMoveId } = leagueTutorWindowMoves(tutorLessonNumber(clock), data);
    return [
      ...generalMoveIds.map(moveId => ({ id: moveId, hm: false })),
      ...(hmMoveId === null ? [] : [{ id: hmMoveId, hm: true }]),
    ].filter(move => getRuntimePokemonMoveDetails(move.id) !== null);
  };

  function showResting(now: TutorClock) {
    onClock(now);
    setScreen({ kind: "line", text: copy.resting(waitText(now)), next: "close" });
  }

  async function syncLessons(signal: AbortSignal) {
    const progress = await loadTutorProgress(save.runId, signal);
    signal.throwIfAborted();
    const learned = progress.tutorLessons ?? [];
    const current = storage.getEnvelope();
    const next = applyTutorLessons(current, learned);
    if (next !== current) {
      storage.replace(next, true);
      store.reloadLocalPlayersFromStorage();
    }
    const now = toTutorClock(progress.tutor);
    onClock(now);
    return { lessons: learned, clock: now };
  }

  async function loadLessonData(signal: AbortSignal) {
    const response = await fetch(LESSON_DATA_PATH, { cache: "no-cache", signal });
    if (!response.ok) throw new Error(`LESSON_DATA_${response.status}`);
    const data = (await response.json()) as LeagueLessonData;
    setLessons(data);
    setScreen(MOVES);
  }

  /**
   * The server checks the Pokémon and says which of the window's moves it may learn. Returns the
   * offer when the chosen move is among them; otherwise shows why not.
   */
  async function offerMove(
    monId: string,
    moveId: number,
    signal: AbortSignal,
    refresh?: boolean,
  ): Promise<Options | null> {
    if (refresh) {
      const { clock: now } = await syncLessons(signal);
      if (!tutorCanTeach(now)) {
        showResting(now);
        return null;
      }
    }
    const selected = findMon(monId);
    if (!selected) {
      setScreen(MOVES);
      return null;
    }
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
    const now = toTutorClock(offer.tutor);
    onClock(now);
    if (offer.lessonNumber !== tutorLessonNumber(clock)) {
      setScreen({ kind: "line", text: copy.changed, next: "moves", back: "moves" });
      return null;
    }
    if (!offer.generalMoveIds.includes(moveId) && offer.hmMoveId !== moveId) {
      setScreen({
        kind: "line",
        text: copy.notNow(selected.name, moveName(moveId)),
        next: { party: moveId },
        back: { party: moveId },
      });
      return null;
    }
    return { kind: "options", monId, offer };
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
          if (attempt.kind === "data") {
            await loadLessonData(signal);
          } else if (attempt.kind === "offer") {
            const options = await offerMove(attempt.monId, attempt.moveId, signal, attempt.refresh);
            const next = options && planLearn(options, attempt.moveId, null);
            if (!next) break;
            attempt = next;
            continue;
          } else {
            const { options, moveId, forgotMoveId } = attempt;
            const selected = findMon(options.monId);
            if (!selected) return setScreen(MOVES);
            await learnTutorMove(options.offer.offerId, moveId, forgotMoveId, signal);
            recorded = true;
            // A repeat can succeed after another tab learned this move with a different forget slot.
            const { lessons: learned } = await syncLessons(signal);
            const lesson = learned.find(item => item.offerId === options.offer.offerId);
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
            attempt.kind !== "data" &&
            (attempt.kind === "learn" || !attempt.refresh)
          ) {
            attempt =
              attempt.kind === "learn"
                ? {
                    kind: "offer",
                    monId: attempt.options.monId,
                    moveId: attempt.moveId,
                    refresh: true,
                  }
                : { ...attempt, refresh: true };
            continue;
          }
          if (!recorded && error instanceof LeagueApiError && code === "LEAGUE_TUTOR_NO_LESSONS") {
            const detail = error.detail as { tutor?: LeagueTutorOffer["tutor"] } | undefined;
            return showResting(toTutorClock(detail?.tutor ?? { nextChangeInMs: 0, learned: true }));
          }
          const unknown =
            attempt.kind !== "data" &&
            (recorded ||
              signal.aborted ||
              (error instanceof LeagueApiError &&
                (error.code === "NETWORK" ||
                  error.status >= 500 ||
                  (error.status >= 200 && error.status < 300))));
          setScreen({ kind: "failure", request: attempt, unknown });
          break;
        }
      }
    } finally {
      clearTimeout(timeout);
      if (pending.current === controller) pending.current = null;
    }
  }

  /** The learn request, or null after showing the screen that must come first. */
  function planLearn(
    options: Options,
    moveId: number,
    forgotMoveId: number | null,
  ): Request | null {
    const selected = findMon(options.monId);
    if (!selected) {
      setScreen(MOVES);
      return null;
    }
    if (knows(selected, moveId)) {
      setScreen({ kind: "party", moveId });
      return null;
    }
    const needsSlot = selected.moves.length >= 4;
    if (needsSlot && !selected.moves.some(move => move.id === forgotMoveId)) {
      setScreen({ kind: "forget", options, moveId });
      return null;
    }
    return { kind: "learn", options, moveId, forgotMoveId: needsSlot ? forgotMoveId : null };
  }

  function learn(options: Options, moveId: number, forgotMoveId: number | null) {
    const request = planLearn(options, moveId, forgotMoveId);
    if (request) void submit(request);
  }

  const goTo = (target: "close" | Back) => {
    if (target === "close") onClose();
    else if (target === "moves") {
      if (lessons) setScreen(MOVES);
      else void submit({ kind: "data" });
    } else setScreen({ kind: "party", moveId: target.party });
  };

  function back() {
    switch (screen.kind) {
      case "line":
        if (screen.back) goTo(screen.back);
        else onClose();
        break;
      case "moves":
        onClose();
        break;
      case "party":
        setScreen(MOVES);
        break;
      case "forget":
        setScreen({ kind: "party", moveId: screen.moveId });
        break;
      case "failure":
        if (screen.request.kind === "data") onClose();
        else if (screen.request.kind === "learn" && !screen.unknown)
          setScreen({ kind: "party", moveId: screen.request.moveId });
        else if (screen.request.kind === "offer")
          setScreen({ kind: "party", moveId: screen.request.moveId });
        else setScreen(MOVES);
        break;
      case "loading":
        break;
    }
  }

  if (screen.kind === "line")
    return (
      <TutorPanel key="line" labelId={id} onBack={back}>
        <MessageBox
          aria-labelledby={`${id}-confirm`}
          aria-describedby={`${id}-text`}
          className="w-full justify-start gap-2 px-3 py-2 text-sm leading-snug [overflow-wrap:anywhere]"
          onClick={() => goTo(screen.next)}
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

  let title: string;
  let body: ReactNode;
  let actions: ReactNode;
  if (screen.kind === "loading") {
    title = copy.loading;
  } else if (screen.kind === "failure") {
    title =
      screen.request.kind === "data"
        ? copy.listFailure
        : screen.unknown
          ? copy.unknown
          : copy.failure;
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
  } else if (screen.kind === "forget") {
    const mon = findMon(screen.options.monId);
    title = copy.forget;
    const newMove = moveName(screen.moveId);
    body = mon?.moves.map(move => (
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
  } else if (screen.kind === "party" && lessons) {
    const { moveId } = screen;
    title = copy.choose(moveName(moveId));
    body = readParty().map(mon => {
      const status = !mon.monId
        ? copy.unregistered
        : knows(mon, moveId)
          ? copy.alreadyKnows
          : canLearn(mon, moveId, lessons)
            ? copy.canLearn
            : copy.cannotLearn;
      const able = Boolean(mon.monId) && canLearn(mon, moveId, lessons);
      return (
        <PixelButton
          key={mon.slotIndex}
          className={`${ACTION_CLASS} grid justify-start gap-1`}
          disabled={!able}
          onClick={() => mon.monId && void submit({ kind: "offer", monId: mon.monId, moveId })}
        >
          <strong>
            {mon.name} · Lv. {mon.pokemon.level}
          </strong>
          <span className="text-xs font-bold">{status}</span>
          <span className="grid text-xs font-medium">
            {mon.moves.map((move, index) => (
              <span key={index}>{localizeMoveName(move.name, locale)}</span>
            ))}
          </span>
        </PixelButton>
      );
    });
    actions = (
      <PixelButton className={ACTION_CLASS} onClick={back}>
        {copy.back}
      </PixelButton>
    );
  } else if (lessons) {
    title = copy.moves;
    const party = readParty();
    body = windowMoves(lessons).map(move => (
      <TutorMoveCard
        key={move.id}
        {...move}
        learners={party.filter(mon => mon.monId && canLearn(mon, move.id, lessons)).length}
        locale={locale}
        onClick={() => setScreen({ kind: "party", moveId: move.id })}
      />
    ));
    actions = (
      <PixelButton className={ACTION_CLASS} onClick={onClose}>
        {copy.leave}
      </PixelButton>
    );
  } else {
    title = copy.loading;
  }
  return (
    <TutorPanel key={screen.kind} labelId={id} onBack={back}>
      <PixelPanel className="grid min-h-full content-start gap-3 p-3 text-sm leading-snug">
        <h2 id={id} className="font-bold" role={screen.kind === "loading" ? "status" : undefined}>
          {title}
        </h2>
        {body && <div className="grid min-w-0 content-start gap-2">{body}</div>}
        {actions && <div className="flex flex-wrap content-start gap-2">{actions}</div>}
      </PixelPanel>
    </TutorPanel>
  );
}
