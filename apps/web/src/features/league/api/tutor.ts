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

export interface LeagueTutorOffer extends LeagueTutorOfferResult {
  offerId: string;
  lessonNumber: number;
  lessonsRemaining: number;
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
  leagueRequest<{ lessonsUsed: number; lessonsRemaining: number }>(
    `/tutor-offers/${offerId}/learn`,
    { method: "POST", body: { moveId, forgetMoveId }, signal },
  );

export const loadTutorProgress = (runId: string, signal: AbortSignal) =>
  leagueRequest<Pick<GrowthSave, "run" | "tutorLessons">>(`/runs/${runId}/save`, { signal });
