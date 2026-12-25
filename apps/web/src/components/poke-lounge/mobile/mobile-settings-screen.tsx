"use client";

import { ChevronRight, Volume2 } from "lucide-react";
import type { PokeLoungeCopy } from "../poke-lounge-copy";
import type { BattleUiStore } from "../runtime/game/battle/battle-ui-store";
import type { GameStateStore } from "../runtime/game/state/game-state-store";
import { getRoomLobbyCopy } from "../runtime/game/ui/room-lobby-copy";
import { Button, Panel } from "../ui-kit";
import { PageReloadButton } from "../ui/page-reload-button";
import { MobileGameSummary } from "./mobile-play-status";
import { MobileTaskScreen } from "./mobile-task-screen";
import { getMobileUiCopy } from "./mobile-ui-copy";

export interface MobileSettingsProps {
  autosaveLabel: string;
  connectionLabel: string;
  hydrationFallbackMessage: string | null;
  hydrationRetryDisabled: boolean;
  hydrationRetryLabel: string;
  localRoomShare: boolean;
  onClose(): void;
  onExit(): void;
  onRetryHydration(): void;
  onRoomShare(): void;
  onVolumeCycle(): void;
  open: boolean;
  roomShareAvailable: boolean;
  roomShareStatus: "idle" | "success" | "error";
  roomLeaveLabel: string | null;
  volumeAriaLabel: string;
  volumeLabel: string;
  /** Shown on the control pad's volume button. */
  volumePercent: number;
}

export function MobileSettingsScreen({
  lobby = false,
  copy,
  open,
  onClose,
  onOpenHelp,
  onExit,
  onVolumeCycle,
  volumeAriaLabel,
  volumeLabel,
  roomShareAvailable,
  onRoomShare,
  roomShareStatus,
  localRoomShare,
  hydrationFallbackMessage,
  onRetryHydration,
  hydrationRetryDisabled,
  hydrationRetryLabel,
  connectionLabel,
  autosaveLabel,
  roomLeaveLabel,
  gameStateStore,
  battleUiStore,
  competitive,
}: MobileSettingsProps & {
  lobby?: boolean;
  copy: PokeLoungeCopy;
  onOpenHelp?: () => void;
  gameStateStore?: GameStateStore;
  battleUiStore?: BattleUiStore;
  competitive?: boolean;
}) {
  if (!open) return null;
  return (
    <MobileTaskScreen
      title={copy.settingsTitle}
      name="settings"
      backLabel={copy.settingsClose}
      onBack={onClose}
      returnFocusSelector={lobby ? "[data-poke-lounge-mobile-menu='true']" : "#game-root"}
      footer={
        <Button
          type="button"
          variant="danger"
          size="large"
          full
          onClick={onExit}
          data-poke-lounge-mobile-game-exit="true"
          data-room-leave={roomLeaveLabel ? "true" : undefined}
        >
          {roomLeaveLabel ?? copy.settingsExit}
        </Button>
      }
    >
      <div className="grid gap-3 text-ink [overflow-wrap:anywhere]">
        <Button type="button" variant="ready" size="large" full onClick={onClose}>
          {lobby
            ? getRoomLobbyCopy(copy.locale).returnToLobby
            : getMobileUiCopy(copy.locale).returnToGame}
        </Button>
        <Button
          type="button"
          size="large"
          onClick={onVolumeCycle}
          aria-label={volumeAriaLabel}
          className="[&>span]:min-w-0 [&>span]:flex-1"
          data-poke-lounge-setting-action="volume"
        >
          <Volume2 size={22} aria-hidden="true" />
          <span>{volumeLabel}</span>
          <ChevronRight size={20} aria-hidden="true" />
        </Button>
        <PageReloadButton locale={copy.locale} confirmBeforeReload />
        {onOpenHelp ? (
          <Button
            type="button"
            size="large"
            onClick={onOpenHelp}
            data-poke-lounge-mobile-help="true"
          >
            {copy.mobile.help}
          </Button>
        ) : null}
        {roomShareAvailable ? (
          <Button type="button" size="large" onClick={onRoomShare}>
            {roomShareStatus === "success"
              ? copy.settingsShareCopied
              : roomShareStatus === "error"
                ? copy.settingsShareFailed
                : localRoomShare
                  ? copy.settingsLocalShare
                  : copy.settingsShare}
          </Button>
        ) : null}
        <MobileGameSummary
          copy={copy}
          gameStateStore={gameStateStore}
          battleUiStore={battleUiStore}
          competitive={competitive}
          detail
        />
        <Panel
          padding={3}
          tone="soft"
          className="grid gap-2 whitespace-pre-line text-sm"
          aria-live="polite"
        >
          <span>{connectionLabel}</span>
          <span>{autosaveLabel}</span>
          {hydrationFallbackMessage ? (
            <span data-testid="poke-lounge-state-hydration-local-fallback">
              {hydrationFallbackMessage}
            </span>
          ) : null}
        </Panel>
        {hydrationFallbackMessage ? (
          <Button
            type="button"
            size="large"
            onClick={onRetryHydration}
            disabled={hydrationRetryDisabled}
            data-testid="poke-lounge-state-hydration-retry"
          >
            {hydrationRetryLabel}
          </Button>
        ) : null}
      </div>
    </MobileTaskScreen>
  );
}
