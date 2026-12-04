import { createSeededRandom } from "../../prng";
import { LeaguePlausibilityError } from "../plausibility";
import type { LeagueGrowthJudgeOp, LeagueTutorOfferResult } from "./contract";
import type { LeagueGrowthData } from "./data";
import { checkLeagueMonClaim } from "./plausibility";

const TM_COUNT = 92;

export interface LeagueLessonData {
  machineMoveIds: number[];
  tutorMoveIds: number[];
  machineCompat: string[];
  tutorCompat: string[];
}

function compatibleMoves(moveIds: readonly number[], mask: bigint): number[] {
  return moveIds.filter((_, index) => (mask & (BigInt(1) << BigInt(index))) !== BigInt(0));
}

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

  const index = op.speciesId - 1;
  const machineBits = lessonData.machineCompat[index];
  const tutorBits = lessonData.tutorCompat[index];
  if (machineBits === undefined || tutorBits === undefined)
    throw new LeaguePlausibilityError(["DATA_UNAVAILABLE"]);

  const hmMoves = lessonData.machineMoveIds.slice(TM_COUNT);
  const hmIds = new Set(hmMoves);
  const machineMask = BigInt(`0x${machineBits}`);
  const tms = compatibleMoves(lessonData.machineMoveIds.slice(0, TM_COUNT), machineMask);
  const tutors = compatibleMoves(lessonData.tutorMoveIds, BigInt(`0x${tutorBits}`));
  const known = new Set(op.moveIds);
  const general = [...new Set([...tms, ...tutors])]
    .filter(id => !hmIds.has(id) && !known.has(id))
    .sort((a, b) => a - b);
  const hms = compatibleMoves(hmMoves, machineMask >> BigInt(TM_COUNT))
    .filter(id => !known.has(id))
    .sort((a, b) => a - b);

  const random = createSeededRandom(`tutor:v1:${op.random}`);
  const count = Math.min(2, general.length);
  for (let i = 0; i < count; i++) {
    const pick = i + Math.floor(random.next() * (general.length - i));
    [general[i], general[pick]] = [general[pick]!, general[i]!];
  }
  return {
    generalMoveIds: general.slice(0, count),
    hmMoveId: hms[Math.floor(random.next() * hms.length)] ?? null,
  };
}
