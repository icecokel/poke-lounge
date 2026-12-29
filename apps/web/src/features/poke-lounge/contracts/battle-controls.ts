import type { PokemonGender } from "@poke-lounge/battle/adventure/battle/pokemon-gender";
import type {
  MoveLearningSummary,
  MoveSkipChoice,
} from "@/features/poke-lounge/contracts/move-learning";
import type {
  BattleCommand,
  BattlePhase,
  BattleSpriteRef,
} from "@poke-lounge/battle/adventure/battle/battle-types";
export type BattleDeckPhase = Extract<
  BattlePhase,
  | "intro"
  | "command"
  | "move-select"
  | "move-replace-select"
  | "party-select"
  | "resolving"
  | "ended"
>;

export interface MobileBattleCommandOption {
  id: BattleCommand;
  selected: boolean;
}

export interface MobileBattleMoveOption {
  id: number;
  index: number;
  name: string;
  pp: number;
  maxPp: number;
  type: string;
  power: number;
  accuracy: number;
  category: "physical" | "special" | "status";
  effectCode: number;
  effectChance: number;
  effectNotice: string | null;
  selected: boolean;
  disabled: boolean;
}

export interface MobileBattlePartyOption {
  gender?: PokemonGender;
  slotIndex: number;
  name: string;
  level: number;
  currentHp: number;
  maxHp: number;
  status: string | null;
  selected: boolean;
  isCurrent: boolean;
  isFainted: boolean;
  isEmpty: boolean;
  canSwitch: boolean;
  sprite: BattleSpriteRef | null;
}

export interface BattleControls {
  /** Changes when the active battle, turn, or input phase changes. */
  selectionKey?: string;
  turnEndsAtMs?: number | null;
  canSubmitAction?: boolean;
  phase: BattleDeckPhase;
  message: string | null;
  requiresConfirmation?: boolean;
  /** The game round of a match whose deciding turn is still playing; its outcome stays hidden. */
  unseenResultRound?: number | null;
  spectating?: boolean;
  /** Server battles allow moves and switches, but not capture/escape actions. */
  isAuthoritative?: boolean;
  /** A server-judged trainer battle keeps the run command and answers it with a refusal. */
  refusesRun?: boolean;
  canCapture?: boolean;
  isHelpOpen: boolean;
  isInputLocked: boolean;
  canGoBack: boolean;
  isForcedPartySwitch: boolean;
  commands: MobileBattleCommandOption[];
  /** Goes up when a key asks to run; the on-screen deck then asks for confirmation, as on a tap. */
  runRequestCount?: number;
  moves: MobileBattleMoveOption[];
  party: MobileBattlePartyOption[];
  learnedMove?: MoveLearningSummary | null;
  moveReplacement: {
    remainingSeconds?: number;
    confirmationIndex?: number | null;
    skipChoice?: MoveSkipChoice | null;
    pokemonName: string;
    newMoveId?: number;
    newMoveName: string;
    newMovePp: number;
    newMoveMaxPp: number;
    newMoveType: string;
  } | null;
}

export type BattleUiAction =
  | { type: "confirm-message" }
  | { type: "go-back" }
  | { type: "toggle-help" }
  | { type: "select-command"; index: number }
  | { type: "select-move"; index: number }
  | { type: "select-party"; index: number }
  | { type: "select-move-replacement"; index: number }
  | { type: "confirm-move-replacement" }
  | { type: "confirm-move-skip" };

export type {
  BattleDeckPhase as MobileBattleDeckPhase,
  BattleUiAction as MobileBattleUiAction,
  BattleControls as MobileBattleUiState,
};
