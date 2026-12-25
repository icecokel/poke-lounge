import { LeaguePlausibilityError } from "../plausibility";
import type { LeagueGrowthJudgeOp, LeagueTutorOfferResult } from "./contract";
import type { LeagueGrowthData } from "./data";
import { checkLeagueMonClaim } from "./plausibility";
import { leagueTutorMovesFor, type LeagueLessonData } from "./tutor-moves";

export type { LeagueLessonData } from "./tutor-moves";

/**
 * Checks the Pokémon, then offers it the moves of this lesson window that it can learn. The window's
 * moves are the same for everyone (tutor-moves.ts), so the page can show them before a Pokémon is
 * chosen; this decides which of them the chosen one may learn.
 */
export function drawLeagueTutorOffer(
  op: Extract<LeagueGrowthJudgeOp, { kind: "tutor-offer" }>,
  growthData: LeagueGrowthData,
  lessonData: LeagueLessonData,
): LeagueTutorOfferResult {
  if (op.monId !== op.mon.monId) throw new LeaguePlausibilityError(["R1_OWNERSHIP:0"]);
  const { speciesAllowed, levelAllowed, movesAllowed } = checkLeagueMonClaim(
    op,
    op.mon,
    growthData,
  );
  const reasons = [];
  if (!speciesAllowed) reasons.push("R2_SPECIES_CHAIN:0");
  if (!levelAllowed) reasons.push("R3_LEVEL_RANGE:0");
  if (!movesAllowed) reasons.push("R7_MOVES:0");
  if (reasons.length) throw new LeaguePlausibilityError(reasons);

  const offer = leagueTutorMovesFor(op.lessonNumber, op.speciesId, op.moveIds, lessonData);
  if (!offer) throw new LeaguePlausibilityError(["DATA_UNAVAILABLE"]);
  return offer;
}
