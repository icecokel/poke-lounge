import { useEffect, useRef } from "react";

const CONFIRM_KEYS = new Set(["Enter", "NumpadEnter", "Space", "KeyZ"]);

/**
 * A result screen answers the battle's confirm keys: its main button takes focus, so Enter and
 * Space press it, and Z presses the focused button, or the main one while nothing has focus.
 * Only a key pressed after the screen appears counts: one still held from the battle's last
 * message neither repeats into the button nor clicks it when released.
 */
export function useConfirmKey() {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const main = button.current;
    if (!main) return;
    main.focus({ preventScroll: true });
    const owner = main.ownerDocument;
    const fresh = new Set<string>();
    const handleDown = (event: KeyboardEvent) => {
      if (!CONFIRM_KEYS.has(event.code)) return;
      if (!event.repeat) fresh.add(event.code);
      else if (!fresh.has(event.code)) {
        event.preventDefault();
        return;
      }
      if (
        event.code !== "KeyZ" ||
        event.repeat ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.defaultPrevented ||
        owner.querySelector('[role="alertdialog"], [role="dialog"][aria-modal="true"]')
      )
        return;
      const active = owner.activeElement;
      const target =
        active instanceof HTMLButtonElement
          ? active
          : !active || active === owner.body
            ? main
            : null;
      if (!target?.isConnected || target.disabled) return;
      event.preventDefault();
      target.click();
    };
    const handleUp = (event: KeyboardEvent) => {
      if (CONFIRM_KEYS.has(event.code) && !fresh.has(event.code)) event.preventDefault();
      fresh.delete(event.code);
    };
    // Capture runs before the focused button's own Enter and Space activation.
    owner.addEventListener("keydown", handleDown, true);
    owner.addEventListener("keyup", handleUp, true);
    return () => {
      owner.removeEventListener("keydown", handleDown, true);
      owner.removeEventListener("keyup", handleUp, true);
    };
  }, []);
  return button;
}
