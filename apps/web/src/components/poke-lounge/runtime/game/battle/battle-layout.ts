import type { BattlePokemonStatus } from "./battle-types";

export interface BattleRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BattleSpriteBox extends BattleRect {
  originX: number;
  originY: number;
}

const BATTLE_BOTTOM_WINDOW_HEIGHT = 58;
const BATTLE_BOTTOM_WINDOW_Y = 192 - BATTLE_BOTTOM_WINDOW_HEIGHT;

export const BATTLE_LAYOUT = {
  opponentHpPanel: { x: 8, y: 14, width: 104, height: 34 },
  playerHpPanel: { x: 142, y: 96, width: 106, height: 34 },
  opponentSprite: { x: 164, y: 43, width: 72, height: 72, originX: 0.5, originY: 0.5 },
  playerSprite: { x: 64, y: 104, width: 80, height: 80, originX: 0.5, originY: 0.5 },
  bottomWindow: {
    x: 0,
    y: BATTLE_BOTTOM_WINDOW_Y,
    width: 256,
    height: BATTLE_BOTTOM_WINDOW_HEIGHT,
  },
  commandWindow: {
    x: 0,
    y: BATTLE_BOTTOM_WINDOW_Y,
    width: 256,
    height: BATTLE_BOTTOM_WINDOW_HEIGHT,
  },
  moveWindow: {
    x: 0,
    y: BATTLE_BOTTOM_WINDOW_Y,
    width: 256,
    height: BATTLE_BOTTOM_WINDOW_HEIGHT,
  },
  partyWindow: { x: 0, y: 138, width: 256, height: 54 },
} as const;

export interface BattleStatusTextView {
  color: string;
  label: string;
}

export function getBattleStatusTextView(status: BattlePokemonStatus): BattleStatusTextView | null {
  switch (status) {
    case "poisoned":
      return {
        color: "#72548f",
        label: "독",
      };
    case "badlyPoisoned":
      return {
        color: "#604075",
        label: "맹독",
      };
    case "asleep":
      return {
        color: "#586a80",
        label: "잠듦",
      };
    case "frozen":
      return {
        color: "#286f73",
        label: "얼음",
      };
    case "burned":
      return {
        color: "#a94e38",
        label: "화상",
      };
    case "paralyzed":
      return {
        color: "#806b18",
        label: "마비",
      };
    case "fainted":
      return {
        color: "#4b554f",
        label: "전투불능",
      };
    case "normal":
    default:
      return null;
  }
}

export function hpRatio(currentHp: number, maxHp: number): number {
  if (maxHp <= 0) {
    return 0;
  }

  return Math.min(1, Math.max(0, currentHp / maxHp));
}
