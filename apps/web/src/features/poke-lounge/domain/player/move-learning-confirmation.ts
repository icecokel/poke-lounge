import type { MoveReplacementConfirmation, MoveSkipChoice } from "../../contracts/move-learning";

/** The panel shows "keep" on the left and "give-up" on the right. */
export function getMoveSkipChoice(direction: "left" | "right" | "up" | "down"): MoveSkipChoice {
  return direction === "left" || direction === "up" ? "keep" : "give-up";
}

export function createMoveReplacementConfirmation(
  moves: ReadonlyArray<{ id: number }>,
  newMove: { id: number } | null | undefined,
  index: number,
): MoveReplacementConfirmation | null {
  const oldMove = moves[index];
  if (!Number.isInteger(index) || !oldMove || !newMove) return null;
  return { index, oldMoveId: oldMove.id, newMoveId: newMove.id };
}

export function isMoveReplacementConfirmationCurrent(
  confirmation: MoveReplacementConfirmation | null,
  moves: ReadonlyArray<{ id: number }>,
  newMove: { id: number } | null | undefined,
): boolean {
  return (
    confirmation !== null &&
    moves[confirmation.index]?.id === confirmation.oldMoveId &&
    newMove?.id === confirmation.newMoveId
  );
}
