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
