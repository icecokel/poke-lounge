import type { RuntimeKeyboard } from "../runtime-input";
import { consumeVirtualGamepadPress } from "./virtual-gamepad";

export type InputDirection = "left" | "right" | "up" | "down";

const DIRECTION_ORDER: readonly InputDirection[] = ["left", "right", "up", "down"];
const DIRECTION_KEY_CODES: Record<InputDirection, readonly string[]> = {
  left: ["ArrowLeft", "KeyA"],
  right: ["ArrowRight", "KeyD"],
  up: ["ArrowUp", "KeyW"],
  down: ["ArrowDown", "KeyS"],
};

/** A gamepad press is taken first and leaves a key pressed at the same time for the next frame. */
export function consumeDirectionPress(
  keyboard: RuntimeKeyboard,
  direction: InputDirection,
): boolean {
  return (
    consumeVirtualGamepadPress(direction) || keyboard.consume(...DIRECTION_KEY_CODES[direction])
  );
}

/** Handles every direction pressed in this frame, one after the other. */
export function consumeDirectionPresses(
  keyboard: RuntimeKeyboard,
  onPress: (direction: InputDirection) => void,
): void {
  for (const direction of DIRECTION_ORDER) {
    if (consumeDirectionPress(keyboard, direction)) onPress(direction);
  }
}

/** Moves a cursor in a two-by-two grid; it stops at the edges and at the last filled cell. */
export function moveGridSelection(
  index: number,
  lastIndex: number,
  direction: InputDirection,
): number {
  if (direction === "left") return index % 2 === 1 ? index - 1 : index;
  if (direction === "right") return index % 2 === 0 ? Math.min(lastIndex, index + 1) : index;
  if (direction === "up") return index >= 2 ? index - 2 : index;
  return index < 2 ? Math.min(lastIndex, index + 2) : index;
}

export function getBattleMoveSelection(
  index: number,
  selectable: readonly boolean[],
  direction?: InputDirection,
): number {
  if (!selectable[index]) {
    const first = selectable.indexOf(true);
    // 발버둥 등 자동 행동은 전투 쪽에서 결정하므로 없는 칸을 새로 선택하지 않는다.
    return first < 0 ? index : first;
  }
  if (!direction) return index;

  const next = moveGridSelection(index, selectable.length - 1, direction);
  if (selectable[next]) return next;

  // 2×2에서 이웃 칸이 막혀도 대각선 두 기술(0↔3, 1↔2) 사이를 오갈 수 있게 한다.
  const diagonal = 3 - index;
  return selectable[diagonal] ? diagonal : index;
}
