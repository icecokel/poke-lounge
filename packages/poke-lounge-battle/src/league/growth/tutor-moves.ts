import { createSeededRandom } from "../../prng";

/** The 92 technical machines come first in `machineMoveIds`; the hidden machines follow. */
const TM_COUNT = 92;

export interface LeagueLessonData {
  machineMoveIds: number[];
  tutorMoveIds: number[];
  machineCompat: string[];
  tutorCompat: string[];
}

/** How many machine or tutor moves the tutor offers in a window, besides one hidden machine move. */
export const TUTOR_GENERAL_MOVES = 4;

export interface LeagueTutorMoves {
  generalMoveIds: number[];
  hmMoveId: number | null;
}

function compatibleMoves(moveIds: readonly number[], mask: bigint): number[] {
  return moveIds.filter((_, index) => (mask & (BigInt(1) << BigInt(index))) !== BigInt(0));
}

const hmMoves = (data: LeagueLessonData) => data.machineMoveIds.slice(TM_COUNT);

/**
 * What the move tutor teaches in one lesson window: four machine or tutor moves and one hidden
 * machine move. It depends only on the window, so every trainer, the judge and the page agree.
 */
export function leagueTutorWindowMoves(
  lessonNumber: number,
  data: LeagueLessonData,
): LeagueTutorMoves {
  const hms = hmMoves(data);
  const hmIds = new Set(hms);
  const general = [...new Set([...data.machineMoveIds.slice(0, TM_COUNT), ...data.tutorMoveIds])]
    .filter(id => !hmIds.has(id))
    .sort((a, b) => a - b);
  const random = createSeededRandom(`tutor-window:v2:${lessonNumber}`);
  const count = Math.min(TUTOR_GENERAL_MOVES, general.length);
  for (let i = 0; i < count; i++) {
    const pick = i + Math.floor(random.next() * (general.length - i));
    [general[i], general[pick]] = [general[pick]!, general[i]!];
  }
  return {
    generalMoveIds: general.slice(0, count),
    hmMoveId: hms[Math.floor(random.next() * hms.length)] ?? null,
  };
}

/** Every machine, hidden machine and tutor move a species can be taught, or null without data. */
export function leagueTeachableMoves(
  speciesId: number,
  data: LeagueLessonData,
): Set<number> | null {
  const machineBits = data.machineCompat[speciesId - 1];
  const tutorBits = data.tutorCompat[speciesId - 1];
  if (machineBits === undefined || tutorBits === undefined) return null;
  return new Set([
    ...compatibleMoves(data.machineMoveIds, BigInt(`0x${machineBits}`)),
    ...compatibleMoves(data.tutorMoveIds, BigInt(`0x${tutorBits}`)),
  ]);
}

/** The window's moves this Pokémon can learn and does not already know. */
export function leagueTutorMovesFor(
  lessonNumber: number,
  speciesId: number,
  knownMoveIds: readonly number[],
  data: LeagueLessonData,
): LeagueTutorMoves | null {
  const teachable = leagueTeachableMoves(speciesId, data);
  if (!teachable) return null;
  const known = new Set(knownMoveIds);
  const fits = (id: number) => teachable.has(id) && !known.has(id);
  const window = leagueTutorWindowMoves(lessonNumber, data);
  return {
    generalMoveIds: window.generalMoveIds.filter(fits),
    hmMoveId: window.hmMoveId !== null && fits(window.hmMoveId) ? window.hmMoveId : null,
  };
}
