"use client";

import styles from "./room-lobby-layout.module.css";

import {
  Bot,
  Check,
  ChevronRight,
  CircleHelp,
  Clock3,
  Crown,
  Link2,
  Menu,
  Plus,
  UserRound,
  WifiOff,
  X,
} from "lucide-react";
import {
  DEFAULT_AI_DIFFICULTY,
  nextAiDifficulty,
  type AiDifficulty,
} from "@poke-lounge/battle/ai-difficulty";
import {
  ActionBar,
  Badge,
  Button,
  Checkbox,
  EmptyState,
  Frame,
  Heading,
  IconButton,
  Inline,
  ItemList,
  ListRow,
  Notice,
  ScrollArea,
  SectionHeader,
  Text,
} from "../../../ui-kit";
import { useSiteGnb } from "../../../ui/site-gnb";
import { getSiteGnbCopy } from "../../../ui/site-gnb-copy";
import { useEffect, useId, useRef, useState } from "react";
import { getPokeLoungeCopyForUrl } from "../../../poke-lounge-copy";
import type { PokeLoungeRuntimeState } from "../game-page-state";
import { localizeTrainerName } from "../i18n/runtime-game-localization";
import { resetVirtualGamepad } from "../input/virtual-gamepad";
import type {
  TournamentRoomParticipant,
  TournamentStateRoomPayload,
} from "../network/tournament-projection";
import { RoomGameGuide } from "./room-game-guide";
import { RoomCodeCopyButton } from "./room-code-copy-button";
import { getRoomLobbyCopy } from "./room-lobby-copy";
import { createRoomLobbyViewState } from "./room-lobby-screen";
import { useRoomLobbyCommands } from "./use-room-lobby-commands";
import { getStarterModeCopy } from "./starter-mode-copy";

export function RoomLobbyScreen({
  roomShareAvailable,
  roomShareLabel,
  state,
  onRoomShare,
  onOpenSettings,
  onExitRequest,
}: {
  roomShareAvailable: boolean;
  roomShareLabel: string;
  state: Extract<PokeLoungeRuntimeState, { phase: "lobby" }>;
  onRoomShare(): void;
  onOpenSettings?: () => void;
  onExitRequest?: () => void;
}) {
  const fullCopy = getPokeLoungeCopyForUrl(
    new URL(typeof window === "undefined" ? "http://localhost/ko-KR" : window.location.href),
  );
  const copy = fullCopy.lobby;
  const text = getRoomLobbyCopy(fullCopy.locale);
  const titleId = useId();
  const infoId = useId();
  const statusId = useId();
  const aiFillHintId = useId();
  const [showInfo, setShowInfo] = useState(false);
  const { mutation, failed, runMutation } = useRoomLobbyCommands();
  const errorMessage = failed ? copy.mutationFailed : "";
  const heading = useRef<HTMLHeadingElement>(null);
  const infoButton = useRef<HTMLButtonElement>(null);
  const view = createRoomLobbyViewState(state.projection, mutation);
  const participants = state.projection.participants.filter(p => p.role === "participant");
  const readyCount = participants.filter(p => p.connected && p.ready).length;
  const own = participants.find(p => p.playerId === state.projection.ownPlayerId);
  const aiFillEnabled = state.projection.aiFillEnabled !== false;
  const seconds = Math.max(0, Math.floor(state.projection.roomRound.durationMs / 1000));
  const duration = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  useEffect(() => {
    resetVirtualGamepad();
    heading.current?.focus({ preventScroll: true });
    return () => {
      resetVirtualGamepad();
    };
  }, []);

  const status = mutation
    ? mutation === "start"
      ? text.startPending
      : mutation === "ready"
        ? text.readyPending
        : text.aiPending
    : !own
      ? text.spectatorHint
      : !own.connected
        ? copy.startDisabledReason.connection
        : view.startDisabledReason === "humans"
          ? text.humansRequired
          : !own.ready
            ? text.ownNotReady
            : view.isHost
              ? view.startDisabledReason
                ? copy.startDisabledReason[view.startDisabledReason]
                : copy.hostReady
              : copy.guestWaiting;
  const shareText = roomShareLabel === fullCopy.settingsShare ? text.invite : roomShareLabel;
  const closeInfo = () => {
    setShowInfo(false);
    infoButton.current?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (!showInfo) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        document.querySelector("[data-poke-lounge-mobile-task], [role='dialog']")
      )
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setShowInfo(false);
      infoButton.current?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [showInfo]);

  useSiteGnb({
    back: onExitRequest ? { onClick: onExitRequest } : undefined,
    parent: getSiteGnbCopy(fullCopy.locale).lounge,
    current: getSiteGnbCopy(fullCopy.locale).lobby(
      state.privateRoomAccessCode ?? state.projection.roomCode,
    ),
    actions: onOpenSettings ? (
      <IconButton
        bar
        label={fullCopy.settingsOpenLabel}
        icon={<Menu size={22} aria-hidden />}
        onClick={onOpenSettings}
        data-poke-lounge-mobile-menu="true"
      />
    ) : undefined,
  });

  return (
    <section
      className={styles.lobby}
      data-room-lobby="true"
      data-room-lobby-info-open={showInfo ? "true" : undefined}
      aria-labelledby={titleId}
      onKeyDown={event => {
        // Native buttons own their keys; never send Enter/Space to the game too.
        event.stopPropagation();
        if (event.key === "Escape" && showInfo) {
          event.preventDefault();
          closeInfo();
        }
      }}
      onKeyUp={event => event.stopPropagation()}
    >
      <Frame className={styles.panel}>
        <Heading level={1} ref={heading} tabIndex={-1} id={titleId} className="sr-only">
          {getSiteGnbCopy(fullCopy.locale).lobby(
            state.privateRoomAccessCode ?? state.projection.roomCode,
          )}
        </Heading>
        <div className={styles.summary}>
          <Badge tone="info" data-room-lobby-starter-mode>
            {
              getStarterModeCopy(fullCopy.locale).modes[
                state.projection.starterSelection?.mode ?? "classic"
              ]
            }
          </Badge>
          <Inline className={styles.roomCode}>
            <span>{state.privateRoomAccessCode ? text.privateCode : text.room}</span>
            <strong data-room-lobby-code>
              {state.privateRoomAccessCode ?? state.projection.roomCode}
            </strong>
            {state.privateRoomAccessCode ? (
              <RoomCodeCopyButton code={state.privateRoomAccessCode} copy={fullCopy.roomEntry} />
            ) : null}
          </Inline>
          <span className={styles.duration} data-room-lobby-duration>
            <Clock3 size={16} aria-hidden />
            <span>
              {text.duration} <b>{duration}</b>
            </span>
          </span>
        </div>
        <div className={styles.tools}>
          {roomShareAvailable ? (
            <Button
              type="button"
              size="small"
              onClick={onRoomShare}
              aria-label={shareText}
              data-room-lobby-share="true"
            >
              <Link2 size={20} aria-hidden="true" />
              <span role="status" aria-live="polite">
                {shareText}
              </span>
            </Button>
          ) : (
            <span className="flex-1 text-sm">{view.isHost ? text.hostWaiting : text.eyebrow}</span>
          )}
          <Button
            ref={infoButton}
            type="button"
            size="small"
            data-room-lobby-controls
            aria-expanded={showInfo}
            aria-controls={infoId}
            onClick={() => setShowInfo(value => !value)}
          >
            {showInfo ? (
              <X size={18} aria-hidden="true" />
            ) : (
              <CircleHelp size={18} aria-hidden="true" />
            )}
            <span>{showInfo ? text.closeInfo : text.info}</span>
          </Button>
        </div>
        <div className="min-h-0 min-w-0 overflow-hidden px-3">
          <section
            className="grid h-full min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)_auto]"
            aria-label={copy.participantListLabel}
          >
            <div className={styles.participantsTitle}>
              <SectionHeader
                title={text.players}
                action={
                  <Badge tone="success">{text.readyCount(readyCount, participants.length)}</Badge>
                }
              />
              <Text size="small" tone="muted">
                {copy.participantCount(view.participantCount)}
              </Text>
            </div>
            <ScrollArea asChild label={copy.participantListLabel}>
              <ItemList
                as="ul"
                className={styles.participants}
                data-room-lobby-participants="true"
                tabIndex={0}
                aria-label={copy.participantListLabel}
                onKeyDown={event => {
                  if (event.key !== "Home" && event.key !== "End") return;
                  event.preventDefault();
                  event.currentTarget.scrollTop =
                    event.key === "Home" ? 0 : event.currentTarget.scrollHeight;
                }}
              >
                {state.projection.participants.map(participant => (
                  <ParticipantRow
                    key={participant.playerId}
                    participant={participant}
                    projection={state.projection}
                    locale={fullCopy.locale}
                    canEditAi={view.isHost && mutation === null && !!own?.connected}
                    onChangeDifficulty={difficulty =>
                      void runMutation("ai-difficulty", () =>
                        state.onChangeAiDifficulty(participant.playerId, difficulty),
                      )
                    }
                    onRemove={() =>
                      void runMutation("ai-remove", () => state.onRemoveAi(participant.playerId))
                    }
                  />
                ))}
                {view.isHost && aiFillEnabled && view.participantCount < 8 ? (
                  <li>
                    <Button
                      type="button"
                      className={styles.add}
                      full
                      disabled={mutation !== null || !own?.connected}
                      onClick={() => void runMutation("ai-add", state.onAddAi)}
                      data-room-lobby-ai-add="true"
                    >
                      <span className={styles.avatar} aria-hidden="true">
                        <Bot size={24} />
                      </span>
                      {copy.addAiAction}
                      <Plus size={20} className="ml-auto shrink-0" aria-hidden="true" />
                    </Button>
                  </li>
                ) : null}
                {state.projection.participants.length === 0 ? (
                  <li>
                    <EmptyState compact title={text.empty} />
                  </li>
                ) : null}
              </ItemList>
            </ScrollArea>
            <div className={styles.fill} data-room-lobby-ai-fill>
              {state.onChangeAiFillEnabled && view.isHost ? (
                <Checkbox
                  label={aiFillEnabled ? text.aiFillOn : text.aiFillOff}
                  name="ai-fill"
                  checked={aiFillEnabled}
                  disabled={mutation !== null || !own?.connected}
                  aria-describedby={aiFillHintId}
                  onChange={event => {
                    const enabled = event.currentTarget.checked;
                    void runMutation("ai-fill", () => state.onChangeAiFillEnabled!(enabled));
                  }}
                />
              ) : (
                <p className="flex items-center gap-1.5 py-1.5">
                  <Bot size={16} aria-hidden="true" />
                  {aiFillEnabled ? text.aiFillOn : text.aiFillOff}
                </p>
              )}
              <Text size="small" tone="muted" id={aiFillHintId}>
                {text.aiFillHint}
              </Text>
            </div>
          </section>
        </div>
        <ActionBar className={styles.actions} data-room-lobby-actions="true">
          <p
            id={statusId}
            className={styles.status}
            role="status"
            data-room-lobby-status="true"
            data-complete={!mutation && view.startDisabledReason === null}
          >
            {view.ownReady && !mutation ? (
              <Check size={18} aria-hidden="true" />
            ) : (
              <Clock3 size={18} aria-hidden="true" />
            )}
            <span>{status}</span>
          </p>
          <div role="alert" data-room-lobby-error="true" className="empty:hidden">
            {errorMessage && (
              <Notice tone="danger" announce={false}>
                {errorMessage}
              </Notice>
            )}
          </div>
          <div className={styles.buttons} aria-busy={mutation !== null}>
            {own ? (
              <Button
                type="button"
                variant={view.ownReady ? "secondary" : "ready"}
                aria-pressed={view.ownReady}
                disabled={view.readyDisabled}
                onClick={() => void runMutation("ready", () => state.onSetReady(!view.ownReady))}
                data-room-lobby-ready="true"
              >
                {mutation === "ready"
                  ? text.readyPending
                  : view.ownReady
                    ? copy.cancelReadyAction
                    : copy.readyAction}
                {!view.ownReady && mutation !== "ready" ? (
                  <Check size={20} aria-hidden="true" />
                ) : null}
              </Button>
            ) : null}
            {view.isHost ? (
              <Button
                type="button"
                variant="primary"
                disabled={view.startDisabledReason !== null}
                aria-describedby={statusId}
                onClick={() => void runMutation("start", state.onStart)}
                data-room-lobby-start="true"
              >
                {mutation === "start" ? text.startPending : text.start}
                <ChevronRight size={20} aria-hidden="true" />
              </Button>
            ) : null}
          </div>
          <Text size="small" tone="muted" className="text-center">
            {copy.starterSelectionHint}
          </Text>
        </ActionBar>
      </Frame>
      {showInfo ? <RoomGameGuide locale={fullCopy.locale} id={infoId} onClose={closeInfo} /> : null}
    </section>
  );
}

function ParticipantRow({
  participant,
  projection,
  locale,
  canEditAi,
  onChangeDifficulty,
  onRemove,
}: {
  participant: TournamentRoomParticipant;
  projection: TournamentStateRoomPayload;
  locale: string;
  canEditAi: boolean;
  onChangeDifficulty(difficulty: AiDifficulty): void;
  onRemove(): void;
}) {
  const fullCopy = getPokeLoungeCopyForUrl(new URL(`http://localhost/${locale}`));
  const copy = fullCopy.lobby;
  const text = getRoomLobbyCopy(locale);
  const self = participant.playerId === projection.ownPlayerId;
  const host = participant.playerId === projection.hostPlayerId;
  const ai = participant.controller === "ai";
  const difficulty = participant.aiDifficulty ?? DEFAULT_AI_DIFFICULTY;
  const difficultyLabel = getAiDifficultyLabel(locale, difficulty);
  const spectator = participant.role !== "participant";
  const name = localizeTrainerName(participant.displayName, fullCopy.locale);
  const state = !participant.connected ? "offline" : participant.ready ? "ready" : "waiting";
  return (
    <ListRow
      className={styles.participant}
      data-room-lobby-participant="true"
      data-player-id={participant.playerId}
      data-room-lobby-self={self ? "true" : undefined}
      data-state={state}
      leading={
        <span className={styles.avatar} aria-hidden>
          {ai ? <Bot size={22} /> : <UserRound size={22} />}
        </span>
      }
      title={
        <Inline gap={1}>
          <strong>{name}</strong>
          {self && <Badge tone="success">{text.me}</Badge>}
          {host && (
            <Badge tone="warning" data-room-lobby-badge="true">
              <Crown size={13} aria-hidden />
              {copy.hostBadge}
            </Badge>
          )}
          {ai && (
            <Badge tone="info" data-room-lobby-badge="true">
              {copy.aiBadge}
            </Badge>
          )}
        </Inline>
      }
      description={
        <Inline gap={1}>
          {ai ? (
            <Button
              size="small"
              className={styles.difficulty}
              disabled={!canEditAi}
              onClick={() => onChangeDifficulty(nextAiDifficulty(difficulty))}
              aria-label={copy.aiBadge + ": " + difficultyLabel}
              data-room-lobby-ai-difficulty={participant.playerId}
              data-difficulty={difficulty}
            >
              {difficultyLabel}
              {canEditAi ? <ChevronRight size={12} aria-hidden /> : null}
            </Button>
          ) : null}
          {spectator ? <span>{text.spectators}</span> : null}
          {!host && !ai && !spectator ? <span>{text.human}</span> : null}
          <Badge
            tone={state === "offline" ? "danger" : state === "ready" ? "success" : "neutral"}
            data-room-lobby-badge="true"
          >
            {state === "offline" ? (
              <WifiOff size={15} aria-hidden />
            ) : state === "ready" ? (
              <Check size={15} aria-hidden />
            ) : (
              <Clock3 size={15} aria-hidden />
            )}
            {state === "offline"
              ? copy.disconnected
              : spectator
                ? text.spectators
                : state === "ready"
                  ? copy.ready
                  : copy.notReady}
          </Badge>
        </Inline>
      }
      action={
        ai && canEditAi ? (
          <IconButton
            variant="ghost"
            label={text.removeAi(name)}
            icon={<X size={18} aria-hidden />}
            onClick={onRemove}
            data-room-lobby-ai-remove={participant.playerId}
          />
        ) : null
      }
    />
  );
}

function getAiDifficultyLabel(locale: string, difficulty: AiDifficulty): string {
  if (locale.toLowerCase().startsWith("ko")) {
    return { normal: "보통", hard: "어려움" }[difficulty];
  }
  if (locale.toLowerCase().startsWith("ja")) {
    return { normal: "ふつう", hard: "むずかしい" }[difficulty];
  }
  return { normal: "Normal", hard: "Hard" }[difficulty];
}
