"use client";

import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { CircleDot, MessageSquare, Volume2, VolumeX } from "lucide-react";
import type { PokeLoungeCopy } from "../poke-lounge-copy";
import { primePokeLoungeAudio } from "../runtime/game/audio/poke-lounge-audio";
import { getPokemonStatusLabel } from "../runtime/game/i18n/runtime-game-localization";
import type {
  VirtualGamepadButton,
  VirtualGamepadController,
} from "../runtime/game/input/virtual-gamepad";
import type {
  MobileWorldUiAction,
  PokeLoungePartySlotSummary,
} from "../runtime/game/ui/mobile-world-ui";
import { formatMobileHp } from "./mobile-ui-copy";

type MobileJoystickDirection = "up" | "down" | "left" | "right";
const mobileJoystickDirectionOrder = ["up", "down", "left", "right"] as const;

type MobileJoystickOffset = {
  x: number;
  y: number;
};

const mobileJoystickDeadZoneRatio = 0.24;
const mobileJoystickMaximumThumbOffsetRatio = 0.46;
const emptyMobileJoystickOffset: MobileJoystickOffset = { x: 0, y: 0 };

const resolveMobileJoystickDirections = (
  offset: MobileJoystickOffset,
  radius: number,
): MobileJoystickDirection[] => {
  const distance = Math.hypot(offset.x, offset.y);

  if (distance < radius * mobileJoystickDeadZoneRatio) {
    return [];
  }

  const horizontalDirection = offset.x < 0 ? "left" : "right";
  const verticalDirection = offset.y < 0 ? "up" : "down";
  const horizontalMagnitude = Math.abs(offset.x);
  const verticalMagnitude = Math.abs(offset.y);
  const directions: MobileJoystickDirection[] = [];

  if (verticalMagnitude >= horizontalMagnitude / 2) {
    directions.push(verticalDirection);
  }

  if (horizontalMagnitude >= verticalMagnitude / 2) {
    directions.push(horizontalDirection);
  }

  return directions;
};

const clampMobileJoystickOffset = (
  offset: MobileJoystickOffset,
  radius: number,
): MobileJoystickOffset => {
  const distance = Math.hypot(offset.x, offset.y);
  const maximumOffset = radius * mobileJoystickMaximumThumbOffsetRatio;

  if (distance === 0 || distance <= maximumOffset) {
    return offset;
  }

  const ratio = maximumOffset / distance;

  return { x: offset.x * ratio, y: offset.y * ratio };
};

const getMobileJoystickKeyboardDirection = (key: string): MobileJoystickDirection | null => {
  if (key === "ArrowUp") return "up";
  if (key === "ArrowDown") return "down";
  if (key === "ArrowLeft") return "left";
  if (key === "ArrowRight") return "right";

  return null;
};

const getMobileJoystickKeyboardOffset = (
  directions: ReadonlyArray<MobileJoystickDirection>,
): MobileJoystickOffset => {
  const keyboardOffset = directions.length > 1 ? 24 : 32;

  return {
    x:
      (directions.includes("right") ? keyboardOffset : 0) -
      (directions.includes("left") ? keyboardOffset : 0),
    y:
      (directions.includes("down") ? keyboardOffset : 0) -
      (directions.includes("up") ? keyboardOffset : 0),
  };
};

/**
 * The field answers a press at once, so the screen it opens can already be under the finger when
 * the click of the same tap arrives. That click belongs to the pressed control only. The control
 * may be gone by then, so the guard must not be removed on unmount: it ends at that click or at the
 * next press, which reaches the window before any control, so there is never more than one.
 */
function guardTapClick(control: HTMLElement) {
  const handleClick = (event: MouseEvent) => {
    // Keyboard and assistive clicks carry no click count and are not part of a tap.
    if (event.detail === 0) return;
    end();
    if (event.target instanceof Node && control.contains(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const end = () => {
    window.removeEventListener("click", handleClick, true);
    window.removeEventListener("pointerdown", end, true);
  };
  window.addEventListener("click", handleClick, true);
  window.addEventListener("pointerdown", end, true);
}

export function MobileExploreDeck({
  activePokemon,
  copy,
  input,
  interactStatus,
  onAction,
  volume,
}: {
  copy: PokeLoungeCopy;
  input: VirtualGamepadController;
  activePokemon?: PokeLoungePartySlotSummary;
  /** Optional line under the talk button; omitted, the button renders as before. */
  interactStatus?: { ready: boolean; label: string };
  onAction(action: MobileWorldUiAction): void;
  /** Sound button for the pad's top-right corner, beside the lead Pokémon. */
  volume?: ReactNode;
}) {
  return (
    <div
      className="grid min-h-0 grid-rows-[auto_minmax(0,1fr)] content-start gap-2 overflow-y-auto overscroll-contain bg-[#edf3e5] [background-image:var(--hg-stripes)] px-3 pt-2.5 pb-3 font-sans shadow-[inset_0_0_0_3px_#fffdf0,inset_0_0_0_5px_#b7c6af]"
      data-poke-lounge-mobile-deck="explore"
      data-poke-lounge-ui="heartgold"
    >
      {activePokemon || volume ? (
        <div className="flex min-w-0 items-center gap-2">
          {activePokemon ? (
            <div
              className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-1 rounded border-l-4 border-[var(--hg-accent)] bg-[#fffdf0] px-2.5 py-[5px] text-left tracking-normal [&_strong]:overflow-hidden [&_strong]:text-base [&_strong]:font-black [&_strong]:text-ellipsis [&_strong]:whitespace-nowrap [&_strong]:text-[#35513a] [&_span]:overflow-hidden [&_span]:text-sm [&_span]:font-extrabold [&_span]:text-ellipsis [&_span]:whitespace-nowrap [&_span]:text-[#4a5b4d]"
              data-poke-lounge-mobile-lead="true"
            >
              <strong>{activePokemon.name}</strong>
              <span>
                {formatMobileHp(
                  activePokemon.currentHp,
                  activePokemon.maxHp,
                  getPokemonStatusLabel(activePokemon.status, copy.locale),
                )}
              </span>
            </div>
          ) : (
            <span className="flex-1" />
          )}
          {volume}
        </div>
      ) : null}
      <div className="mx-auto flex min-h-0 w-full max-w-[400px] items-center justify-between gap-3 self-start">
        <MobileDirectionalJoystick ariaLabel={copy.mobile.exploreDeckLabel} input={input} />
        <div className="grid min-w-0 flex-1 gap-2">
          <TouchHoldButton
            control="confirm"
            className="flex min-h-16 touch-manipulation items-center justify-center gap-[5px] rounded-[9px] border-2 border-[var(--hg-ink)] bg-[linear-gradient(#d96950_50%,#ab4d3e_50%)] p-2 font-black text-[#fffdf4] shadow-[var(--hg-button)] data-[pressed=true]:translate-y-[3px] data-[pressed=true]:shadow-none data-[ready=false]:bg-[linear-gradient(#c78d80_50%,#a2766c_50%)] [&>span]:text-base [&>span]:leading-[1.3] [&>span]:[overflow-wrap:anywhere] [&>small]:text-[0.64rem]"
            ariaLabel={
              interactStatus
                ? `${copy.mobile.interact} · ${interactStatus.label}`
                : copy.mobile.interact
            }
            input={input}
            ready={interactStatus?.ready}
          >
            <MessageSquare size={24} aria-hidden="true" />
            {interactStatus ? (
              <span className="grid justify-items-start">
                <span>{copy.mobile.interact}</span>
                <small className="text-[0.68rem] leading-[1.2] font-bold">
                  {interactStatus.label}
                </small>
              </span>
            ) : (
              <span>{copy.mobile.interact}</span>
            )}
          </TouchHoldButton>
          <button
            type="button"
            className="grid min-h-14 touch-manipulation content-center justify-items-center gap-[5px] rounded-[9px] border-2 border-[var(--hg-ink)] bg-[linear-gradient(#b4d997_50%,#83b87b_50%)] p-2 font-black text-[#17201a] shadow-[var(--hg-button)] active:translate-y-[3px] active:shadow-none [&>span]:text-base [&>span]:leading-[1.3] [&>span]:[overflow-wrap:anywhere] [&>small]:text-[0.64rem]"
            onClick={function handleClick() {
              return onAction({ type: "open-party" });
            }}
            data-poke-lounge-mobile-party="true"
          >
            <CircleDot size={24} aria-hidden="true" />
            <span>{copy.mobile.party}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function MobileDirectionalJoystick({
  ariaLabel,
  input,
}: {
  ariaLabel: string;
  input: VirtualGamepadController;
}) {
  const [activeDirections, setActiveDirections] = useState<MobileJoystickDirection[]>([]);
  const [isActive, setIsActive] = useState(false);
  const [thumbOffset, setThumbOffset] = useState<MobileJoystickOffset>(emptyMobileJoystickOffset);
  const activeDirectionsRef = useRef(new Set<MobileJoystickDirection>());
  const activePointerId = useRef<number | null>(null);

  useEffect(
    function runEffect() {
      return function callback() {
        for (const direction of activeDirectionsRef.current) {
          input.setHeld(direction, false);
        }
      };
    },
    [input],
  );

  useEffect(
    function runEffect() {
      return input.subscribeReset(function handleReset() {
        // Battle animations reset every frame; only touch React state when something was held.
        if (activeDirectionsRef.current.size === 0) return;
        activeDirectionsRef.current = new Set();
        setActiveDirections([]);
      });
    },
    [input],
  );

  const holdDirections = (directions: ReadonlyArray<MobileJoystickDirection>) => {
    const nextDirections = new Set(directions);

    if (
      activeDirectionsRef.current.size === nextDirections.size &&
      [...nextDirections].every(function testItem(direction) {
        return activeDirectionsRef.current.has(direction);
      })
    ) {
      return;
    }

    for (const direction of mobileJoystickDirectionOrder) {
      if (activeDirectionsRef.current.has(direction) !== nextDirections.has(direction)) {
        input.setHeld(direction, nextDirections.has(direction));
      }
    }

    activeDirectionsRef.current = nextDirections;
    setActiveDirections(
      mobileJoystickDirectionOrder.filter(function filterItem(direction) {
        return nextDirections.has(direction);
      }),
    );
  };

  const release = (pointerId?: number) => {
    if (pointerId !== undefined && activePointerId.current !== pointerId) {
      return;
    }

    activePointerId.current = null;
    setIsActive(false);
    setThumbOffset(emptyMobileJoystickOffset);
    holdDirections([]);
  };

  const updateFromPointer = (target: HTMLDivElement, event: PointerEvent<HTMLDivElement>) => {
    const rect = target.getBoundingClientRect();
    const radius = Math.min(rect.width, rect.height) / 2;
    const offset = {
      x: event.clientX - (rect.left + rect.width / 2),
      y: event.clientY - (rect.top + rect.height / 2),
    };

    setThumbOffset(clampMobileJoystickOffset(offset, radius));
    holdDirections(resolveMobileJoystickDirections(offset, radius));
  };

  return (
    <div
      className="group/joystick relative isolate grid aspect-square w-[clamp(96px,36cqw,144px)] max-w-[42%] shrink-0 touch-none select-none place-items-center rounded-full border-[3px] border-[#17231c] bg-[radial-gradient(circle_at_center,#e9f1df_0_36%,#d6e5d1_37%_100%)] shadow-[inset_0_0_0_6px_rgb(248_251_240_/_42%),0_3px_0_#17231c] transition-[background,box-shadow] duration-120 before:pointer-events-none before:absolute before:inset-[16%] before:z-0 before:rounded-full before:border before:border-[rgb(23_35_28_/_36%)] before:content-[''] focus-visible:outline-3 focus-visible:outline-[#42713d] focus-visible:outline-offset-3 data-[active=true]:bg-[radial-gradient(circle_at_center,#f8fbf0_0_36%,#b7d897_37%_100%)]"
      role="group"
      tabIndex={0}
      aria-label={ariaLabel}
      data-active={isActive || undefined}
      data-direction={activeDirections.length > 0 ? activeDirections.join("-") : undefined}
      data-poke-lounge-mobile-joystick="true"
      onPointerDown={function handlePointerDown(event) {
        event.preventDefault();
        // Own one pointer until it is released. A second finger must not steal
        // the joystick or release the first finger's held directions.
        if (activePointerId.current !== null || event.button !== 0) return;
        activePointerId.current = event.pointerId;
        guardTapClick(event.currentTarget);
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // Synthetic events used by interaction tests cannot always capture pointers.
        }
        setIsActive(true);
        void primePokeLoungeAudio();
        updateFromPointer(event.currentTarget, event);
      }}
      onPointerMove={function handlePointerMove(event) {
        if (activePointerId.current === event.pointerId) {
          updateFromPointer(event.currentTarget, event);
        }
      }}
      onPointerUp={function handlePointerUp(event) {
        return release(event.pointerId);
      }}
      onPointerCancel={function handlePointerCancel(event) {
        return release(event.pointerId);
      }}
      onLostPointerCapture={function handleLostPointerCapture(event) {
        return release(event.pointerId);
      }}
      onBlur={function handleBlur() {
        return release();
      }}
      onKeyDown={function handleKeyDown(event) {
        const direction = getMobileJoystickKeyboardDirection(event.key);

        if (!direction) {
          return;
        }

        event.preventDefault();
        const directions = mobileJoystickDirectionOrder.filter(function filterItem(candidate) {
          return activeDirectionsRef.current.has(candidate) || candidate === direction;
        });

        setIsActive(true);
        setThumbOffset(getMobileJoystickKeyboardOffset(directions));
        holdDirections(directions);
      }}
      onKeyUp={function handleKeyUp(event) {
        const direction = getMobileJoystickKeyboardDirection(event.key);

        if (!direction) {
          return;
        }

        event.preventDefault();
        const directions = mobileJoystickDirectionOrder.filter(function filterItem(candidate) {
          return candidate !== direction && activeDirectionsRef.current.has(candidate);
        });

        if (directions.length === 0) {
          release();
          return;
        }

        setThumbOffset(getMobileJoystickKeyboardOffset(directions));
        holdDirections(directions);
      }}
    >
      <span
        className="pointer-events-none absolute top-1/2 left-1/2 z-[1] aspect-square w-[42%] rounded-full border-[3px] border-[#17231c] bg-[#f8fbf0] shadow-[0_2px_0_#17231c] transition-[transform,background] duration-75 group-data-[active=true]/joystick:bg-[#b7d897]"
        aria-hidden="true"
        style={{
          transform: `translate(calc(-50% + ${thumbOffset.x}px), calc(-50% + ${thumbOffset.y}px))`,
        }}
      />
    </div>
  );
}

function TouchHoldButton({
  ariaLabel,
  children,
  className,
  control,
  input,
  ready,
}: {
  ariaLabel: string;
  children: ReactNode;
  className: string;
  control: VirtualGamepadButton;
  input: VirtualGamepadController;
  ready?: boolean;
}) {
  const [pressed, setPressed] = useState(false);
  const activePointerId = useRef<number | null>(null);

  useEffect(
    function runEffect() {
      return function callback() {
        input.release(control);
      };
    },
    [control, input],
  );

  const release = (pointerId?: number) => {
    if (pointerId !== undefined && activePointerId.current !== pointerId) {
      return;
    }

    activePointerId.current = null;
    setPressed(false);
    input.release(control);
  };

  return (
    <button
      type="button"
      className={className}
      aria-label={ariaLabel}
      data-mobile-control={control}
      data-pressed={pressed || undefined}
      data-ready={ready === undefined ? undefined : String(ready)}
      onPointerDown={function handlePointerDown(event) {
        event.preventDefault();
        activePointerId.current = event.pointerId;
        guardTapClick(event.currentTarget);
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // Synthetic events used by interaction tests cannot always capture pointers.
        }
        setPressed(true);
        void primePokeLoungeAudio();
        input.press(control);
      }}
      onPointerUp={function handlePointerUp(event) {
        return release(event.pointerId);
      }}
      onPointerCancel={function handlePointerCancel(event) {
        return release(event.pointerId);
      }}
      onPointerLeave={function handlePointerLeave() {
        return release();
      }}
      onKeyDown={function handleKeyDown(event) {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          setPressed(true);
          input.press(control);
        }
      }}
      onKeyUp={function handleKeyUp(event) {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          release();
        }
      }}
    >
      {children}
    </button>
  );
}

/** Pad-toned class for the sound button in the control pad's corner. */
export const MOBILE_PAD_VOLUME_BUTTON =
  "grid size-11 shrink-0 touch-manipulation place-content-center justify-items-center gap-0.5 rounded-[9px] border-2 border-[var(--hg-ink)] bg-[linear-gradient(#fffdf0_50%,#e3ecda_50%)] p-0 text-[11px] leading-none font-black text-[#17201a] tabular-nums shadow-[var(--hg-button)] active:translate-y-[3px] active:shadow-none focus-visible:outline-3 focus-visible:outline-[#a45a14] focus-visible:outline-offset-3";

/** The same volume cycle as the settings menu, from the control pad. */
export function MobilePadVolumeButton({
  percent,
  label,
  onClick,
}: {
  percent: number;
  label: string;
  onClick(): void;
}) {
  const Icon = percent === 0 ? VolumeX : Volume2;
  return (
    <button
      type="button"
      className={MOBILE_PAD_VOLUME_BUTTON}
      aria-label={label}
      title={label}
      onClick={onClick}
      data-poke-lounge-pad-volume={percent}
    >
      <Icon size={18} aria-hidden="true" />
      <span aria-hidden="true">{percent}%</span>
    </button>
  );
}
