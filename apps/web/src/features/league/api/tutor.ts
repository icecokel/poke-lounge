import type { LeagueTutorOfferResult } from "@poke-lounge/battle/league/growth/contract";
import { leagueRequest } from "./core";
import type { GrowthSave } from "./growth";

export interface LeagueTutorLesson {
  offerId: string;
  monId: string;
  lessonNumber: number;
  moveId: number;
  forgotMoveId: number | null;
}

/** The server's answer: time left until the moves change, and whether this window's lesson is used. */
export interface LeagueTutorStatus {
  nextChangeInMs: number;
  learned: boolean;
}

/** The same, on this device's clock. */
export interface TutorClock {
  changeAt: number;
  learned: boolean;
}

const TUTOR_WINDOW_MS = 2 * 60 * 60 * 1000;

export const toTutorClock = (status?: LeagueTutorStatus): TutorClock => ({
  changeAt: Date.now() + (status?.nextChangeInMs ?? 0),
  learned: status?.learned ?? false,
});

/** Milliseconds until the moves change next. */
export function tutorChangeInMs({ changeAt }: TutorClock, now = Date.now()): number {
  if (now < changeAt) return changeAt - now;
  return TUTOR_WINDOW_MS - ((now - changeAt) % TUTOR_WINDOW_MS);
}

/** The lesson window the server is in now; it numbers the tutor's current moves. */
export const tutorLessonNumber = (clock: TutorClock, now = Date.now()) =>
  Math.round((now + tutorChangeInMs(clock, now)) / TUTOR_WINDOW_MS) - 1;

export const tutorCanTeach = ({ changeAt, learned }: TutorClock, now = Date.now()) =>
  !learned || now >= changeAt;

export interface LeagueTutorOffer extends LeagueTutorOfferResult {
  offerId: string;
  lessonNumber: number;
  tutor: LeagueTutorStatus;
}

export const requestTutorOffer = (
  runId: string,
  body: { monId: string; speciesId: number; level: number; moveIds: number[] },
  signal: AbortSignal,
) =>
  leagueRequest<LeagueTutorOffer>(`/runs/${runId}/tutor-offers`, { method: "POST", body, signal });

export const learnTutorMove = (
  offerId: string,
  moveId: number,
  forgetMoveId: number | null,
  signal: AbortSignal,
) =>
  leagueRequest<{ tutor: LeagueTutorStatus }>(`/tutor-offers/${offerId}/learn`, {
    method: "POST",
    body: { moveId, forgetMoveId },
    signal,
  });

export const loadTutorProgress = (runId: string, signal: AbortSignal) =>
  leagueRequest<Pick<GrowthSave, "run" | "tutorLessons" | "tutor">>(`/runs/${runId}/save`, {
    signal,
  });
