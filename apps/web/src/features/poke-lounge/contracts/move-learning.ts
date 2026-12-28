export interface MoveReplacementConfirmation {
  index: number;
  oldMoveId: number;
  newMoveId: number;
}

/** The answer the cursor is on while the game asks whether to give up on a new move. */
export type MoveSkipChoice = "keep" | "give-up";

export interface MoveLearningSummary {
  /** Set only while the game asks whether to give up on the new move. */
  skipChoice?: MoveSkipChoice | null;
  remainingSeconds?: number;
  pokemonName: string;
  newMoveId?: number;
  newMoveName: string;
  newMovePp?: number;
  newMoveMaxPp?: number;
  newMoveType?: string;
  confirmationIndex?: number | null;
}

export interface MoveLearningChoice {
  id: number;
  index: number;
  name: string;
  pp?: number;
  maxPp?: number;
  type?: string;
  selected?: boolean;
}
