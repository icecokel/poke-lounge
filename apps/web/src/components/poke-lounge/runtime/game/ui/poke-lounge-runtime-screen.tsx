import { BugReport } from "@/components/bug-report";
import styles from "./room-entry-layout.module.css";
import { FanNoticeToast, TrainerNameEntry } from "./trainer-name-entry";
import {
  Button,
  Checkbox,
  ChoiceGroup,
  EmptyState,
  Frame,
  Heading,
  IconButton,
  ItemList,
  Notice,
  Panel,
  Progress,
  RoomRow,
  ScrollArea,
  SectionHeader,
  Stack,
  Tabs,
  Text,
  TextField,
} from "../../../ui-kit";
import { PageReloadButton } from "../../../ui/page-reload-button";
import { SITE_GNB_ICON_BUTTON, useSiteGnb } from "../../../ui/site-gnb";
import { getSiteGnbCopy } from "../../../ui/site-gnb-copy";

import { RoomLobbyScreen } from "./room-lobby-view";
import { RoomCodeCopyButton } from "./room-code-copy-button";
import { DirectMultiplayerEntryScreen } from "./room-invitation-screen";
import { useEntryLanguageDraft } from "./entry-language-state";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ChevronRight, Globe2, LockKeyhole, Plus, RefreshCw, Users } from "lucide-react";
import {
  DEFAULT_ROUND_DURATION_MS,
  ROUND_DURATION_OPTIONS_MS,
} from "@poke-lounge/battle/round-settings";
import { getPokeLoungeCopyForUrl, type PokeLoungeCopy } from "../../../poke-lounge-copy";
import { playPokeLoungeSfx, primePokeLoungeAudio } from "../audio/poke-lounge-audio";
import type { PokeLoungeRuntimeState } from "../game-page-state";
import {
  createTemporaryPassword,
  deriveTemporaryRoomCode,
  normalizeTemporaryPassword,
  TEMPORARY_PASSWORD_LENGTH,
} from "../network/room-entry";
import {
  normalizeMultiplayerDisplayName,
  resolveInitialMultiplayerDisplayName,
  saveMultiplayerDisplayName,
} from "../network/room-entry-screen";
import type { PublicRoomStatus, PublicRoomSummary } from "../network/public-room-directory";
import { WebRtcSignalingPanel } from "./web-rtc-signaling-panel";
import { usePublicRooms } from "./use-public-rooms";
import { useServerReturn } from "./use-server-return";
import { StarterSelectionScreen } from "./starter-selection-screen";
import { STARTER_MODES, type StarterMode } from "@poke-lounge/battle/starter-selection";
import { getStarterModeCopy } from "./starter-mode-copy";
import { getRoomLobbyCopy } from "./room-lobby-copy";
import { RoomResumePanel } from "./room-resume-panel";

const FAN_NOTICE_SEEN_COOKIE = "poke_lounge_fan_notice_seen";
const FAN_NOTICE_COOKIE_MAX_AGE = 14 * 24 * 60 * 60;

export function PokeLoungeRuntimeScreen({
  roomShareAvailable,
  roomShareLabel,
  state,
  onRoomShare,
  onOpenSettings,
  onExitRequest,
}: {
  roomShareAvailable: boolean;
  roomShareLabel: string;
  state: PokeLoungeRuntimeState;
  onRoomShare(): void;
  onOpenSettings?: () => void;
  /** The game's existing leave flow (room leave confirmation, or the exit confirmation). */
  onExitRequest?: () => void;
}) {
  if (state.phase === "entry") {
    return state.screen === "room" ? (
      <RoomEntryScreen state={state} />
    ) : (
      <DirectMultiplayerEntryScreen state={state} />
    );
  }
  if (state.phase === "starter") {
    return (
      <StarterSelectionScreen
        copy={getCurrentRuntimeCopy()}
        state={state}
        onExitRequest={onExitRequest}
      />
    );
  }
  if (state.phase === "loading") {
    return (
      <RuntimeLoadingScreen
        copy={getCurrentRuntimeCopy()}
        state={state}
        onExitRequest={onExitRequest}
      />
    );
  }
  if (state.phase === "error") {
    return <RuntimeErrorScreen state={state} />;
  }
  if (state.phase === "lobby") {
    return (
      <RoomLobbyScreen
        key={`${state.projection.roomCode}:${state.projection.ownPlayerId}`}
        onOpenSettings={onOpenSettings}
        onExitRequest={onExitRequest}
        roomShareAvailable={roomShareAvailable}
        roomShareLabel={roomShareLabel}
        state={state}
        onRoomShare={onRoomShare}
      />
    );
  }
  return null;
}

export function PokeLoungeRuntimeControls({ state }: { state: PokeLoungeRuntimeState }) {
  if (state.phase !== "world" && state.phase !== "battle" && state.phase !== "lobby") {
    return null;
  }

  return state.webRtc ? (
    <WebRtcSignalingPanel room={state.webRtc.room} onLeave={state.webRtc.onLeave} />
  ) : null;
}

function RoomEntryScreen({
  state,
}: {
  state: Extract<PokeLoungeRuntimeState, { phase: "entry"; screen: "room" }>;
}) {
  const copy = getPokeLoungeCopyForUrl(state.currentUrl);
  const languageDraft = useEntryLanguageDraft();
  const [restoredProfile, setRestoredProfile] = useState(languageDraft?.profile);
  const [displayName, setDisplayName] = useState(function callback() {
    return (
      languageDraft?.displayName ??
      resolveInitialMultiplayerDisplayName(
        state.initialDisplayName,
        copy.roomEntry.multiplayerNameModifiers,
        copy.roomEntry.multiplayerNameNouns,
      )
    );
  });
  // Restore the actual purpose choice; a name draft can also come from the purpose screen.
  const [friendsChosen, setFriendsChosen] = useState(
    () => languageDraft?.profile?.friendsChosen ?? Boolean(state.openCreateRoom),
  );
  const [entryStep, setEntryStep] = useState<"profile" | "rooms">(
    state.openCreateRoom && !languageDraft ? "rooms" : "profile",
  );
  const [fanNoticeVisible, setFanNoticeVisible] = useState(!state.openCreateRoom && !languageDraft);
  const fanNoticeDuration = useRef<number | null>(null);
  const [entryPanel, setEntryPanel] = useState<"create" | "join">("create");
  const [roomVisibility, setRoomVisibility] = useState<"public" | "private">("private");
  const [privateRoomCode, setPrivateRoomCode] = useState("");
  const [joinPrivateRoomCode, setJoinPrivateRoomCode] = useState("");
  const [roundDurationMs, setRoundDurationMs] =
    useState<(typeof ROUND_DURATION_OPTIONS_MS)[number]>(DEFAULT_ROUND_DURATION_MS);
  const [starterMode, setStarterMode] = useState<StarterMode>("classic");
  const [aiFillEnabled, setAiFillEnabled] = useState(true);
  const roomOptionsCopy = getRoomLobbyCopy(copy.locale);
  const starterCopy = getStarterModeCopy(copy.locale);
  const selectedRoundDurationIndex = ROUND_DURATION_OPTIONS_MS.indexOf(roundDurationMs);
  const {
    rooms: publicRooms,
    loading: publicRoomsLoading,
    error: publicRoomsError,
    refresh: refreshPublicRooms,
    markLoading: markPublicRoomsLoading,
  } = usePublicRooms({
    active: entryStep === "rooms" && entryPanel === "join",
    loadFailedMessage: copy.roomEntry.publicRoomsLoadFailed,
  });
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(
    function dismissFanNoticeAfterReading() {
      if (!fanNoticeVisible) return;

      try {
        if (fanNoticeDuration.current === null) {
          const hasSeenNotice = document.cookie
            .split(";")
            .some(cookie => cookie.trim() === `${FAN_NOTICE_SEEN_COOKIE}=1`);
          fanNoticeDuration.current = hasSeenNotice ? 1_500 : 4_000;
        }
        document.cookie = `${FAN_NOTICE_SEEN_COOKIE}=1; Max-Age=${FAN_NOTICE_COOKIE_MAX_AGE}; Path=/; SameSite=Lax${window.location.protocol === "https:" ? "; Secure" : ""}`;
      } catch {
        // Cookie restrictions must not prevent the notice from closing.
      }

      const timeout = window.setTimeout(
        () => setFanNoticeVisible(false),
        fanNoticeDuration.current ?? 4_000,
      );
      return () => window.clearTimeout(timeout);
    },
    [fanNoticeVisible],
  );

  useEffect(function initializePrivateRoomCode() {
    setPrivateRoomCode(function setInitialCode(currentCode) {
      return currentCode || createTemporaryPassword();
    });
  }, []);

  const normalizeDisplayNameForAction = (): string | null => {
    const normalizedName = normalizeMultiplayerDisplayName(displayName);
    setDisplayName(normalizedName);
    if (!normalizedName) {
      setMessage(copy.roomEntry.multiplayerNameRequired);
      return null;
    }
    saveMultiplayerDisplayName(normalizedName);
    return normalizedName;
  };

  const handleContinueToRoomSelection = (event: FormEvent) => {
    event.preventDefault();
    if (pending) {
      return;
    }

    const normalizedName = normalizeDisplayNameForAction();
    if (!normalizedName) {
      return;
    }

    playConfirmSound();
    setMessage("");
    setFanNoticeVisible(false);
    setRestoredProfile(undefined);
    setEntryStep("rooms");
  };

  const handleBackToProfile = () => {
    if (pending) {
      return;
    }

    setMessage("");
    setEntryStep("profile");
  };

  const selectEntryPanel = (panel: "create" | "join") => {
    if (pending || entryPanel === panel) {
      return;
    }

    if (panel === "join") {
      markPublicRoomsLoading();
    }
    setEntryPanel(panel);
    setMessage("");
  };

  const handleRefreshPublicRooms = () => {
    if (publicRoomsLoading || pending) {
      return;
    }

    refreshPublicRooms();
  };

  const handleJoinPublicRoom = (room: PublicRoomSummary) => {
    if (!room.joinable || pending) {
      return;
    }

    const normalizedName = normalizeDisplayNameForAction();
    if (!normalizedName) {
      return;
    }

    playConfirmSound();
    setPending(true);
    setMessage(copy.roomEntry.preparing);
    state.onSelect({
      mode: "server-room",
      roomCode: room.roomCode,
      displayName: normalizedName,
      roomInstanceId: room.roomInstanceId,
      visibility: "public",
      roundDurationMs: room.roundDurationMs,
    });
  };

  const handleCreateRoom = async (event: FormEvent) => {
    event.preventDefault();
    if (pending) {
      return;
    }

    const normalizedName = normalizeDisplayNameForAction();
    if (!normalizedName) {
      return;
    }

    if (roomVisibility === "public") {
      playConfirmSound();
      setPending(true);
      setMessage(copy.roomEntry.preparing);
      state.onSelect({
        mode: "server-room",
        roomCode: null,
        displayName: normalizedName,
        createRoom: true,
        visibility: "public",
        roundDurationMs,
        starterMode,
        aiFillEnabled,
      });
      return;
    }

    const normalizedCode = normalizeTemporaryPassword(privateRoomCode);
    setPrivateRoomCode(normalizedCode);
    if (normalizedCode.length !== TEMPORARY_PASSWORD_LENGTH) {
      setMessage(copy.roomEntry.temporaryPasswordRequired);
      return;
    }

    setPending(true);
    setMessage(copy.roomEntry.preparing);
    try {
      const roomCode = await deriveTemporaryRoomCode(normalizedCode);
      playConfirmSound();
      state.onSelect({
        mode: "server-room",
        roomCode,
        privateRoomAccessCode: normalizedCode,
        displayName: normalizedName,
        createRoom: true,
        visibility: "private",
        roundDurationMs,
        starterMode,
        aiFillEnabled,
      });
    } catch {
      setPending(false);
      setMessage(copy.roomEntry.multiplayerConnectFailed);
    }
  };

  const handleJoinPrivateRoom = async (event: FormEvent) => {
    event.preventDefault();
    if (pending) {
      return;
    }

    const normalizedName = normalizeDisplayNameForAction();
    if (!normalizedName) {
      return;
    }

    const normalizedCode = normalizeTemporaryPassword(joinPrivateRoomCode);
    setJoinPrivateRoomCode(normalizedCode);
    if (normalizedCode.length !== TEMPORARY_PASSWORD_LENGTH) {
      setMessage(copy.roomEntry.temporaryPasswordRequired);
      return;
    }

    setPending(true);
    setMessage(copy.roomEntry.preparing);
    try {
      const roomCode = await deriveTemporaryRoomCode(normalizedCode);
      playConfirmSound();
      state.onSelect({
        mode: "server-room",
        roomCode,
        privateRoomAccessCode: normalizedCode,
        displayName: normalizedName,
        visibility: "private",
      });
    } catch {
      setPending(false);
      setMessage(copy.roomEntry.multiplayerConnectFailed);
    }
  };

  useSiteGnb(
    entryStep === "rooms"
      ? {
          back: { onClick: handleBackToProfile, disabled: pending },
          parent: getSiteGnbCopy(copy.locale).lounge,
          current: getSiteGnbCopy(copy.locale).rooms,
          actions: (
            <PageReloadButton
              locale={copy.locale}
              disabled={pending}
              iconOnly
              className={SITE_GNB_ICON_BUTTON}
            />
          ),
        }
      : null,
  );

  return (
    <section
      className={`${styles.entry} grid min-h-[inherit] w-full items-start justify-items-center overflow-visible bg-canvas p-3 text-ink`}
      data-room-entry-screen="true"
      data-local-test-mode-active={state.localTestMode?.active || undefined}
    >
      {entryStep === "profile" && fanNoticeVisible ? (
        <FanNoticeToast text={copy.roomEntry.fanNotice} />
      ) : null}
      <div className={styles.content}>
        {state.roomResume ? <RoomResumePanel copy={copy} roomResume={state.roomResume} /> : null}
        {entryStep === "profile" ? (
          <TrainerNameEntry
            copy={copy}
            displayName={displayName}
            initialDisplayName={state.initialDisplayName}
            initialProfile={restoredProfile}
            pending={pending}
            message={message}
            showForm={!state.localTestMode?.active}
            friendsChosen={friendsChosen}
            onFriendsChosenChange={setFriendsChosen}
            onNameChange={name => {
              setDisplayName(name);
              setMessage("");
            }}
            onLanguageSwitch={() => setPending(true)}
            onSubmit={handleContinueToRoomSelection}
          />
        ) : null}

        {entryStep === "profile" && state.localTestMode ? (
          <Panel asChild padding={3} tone="soft">
            <section
              className="grid gap-3"
              data-room-entry-mode="solo"
              data-room-entry-local-test="true"
              data-local-test-mode-active={state.localTestMode.active || undefined}
              aria-label={copy.roomEntry.localTestTitle}
            >
              <header className="flex items-center justify-between gap-3 border-b border-line pb-3 [&_h2]:m-0 [&_h2]:text-lg [&_h2]:font-black">
                <h2>{copy.roomEntry.localTestTitle}</h2>
              </header>
              <p className="m-0 text-xs font-bold leading-[1.45] text-ink-muted">
                {copy.roomEntry.localTestDescription}
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Button
                  type="button"
                  disabled={pending}
                  onClick={function handleClick() {
                    playConfirmSound();
                    setPending(true);
                    setMessage(copy.roomEntry.preparing);
                    state.localTestMode?.onStart();
                  }}
                  data-room-entry-local-test-start
                >
                  {state.localTestMode.active
                    ? copy.roomEntry.localTestContinue
                    : copy.roomEntry.localTestStart}
                </Button>
                {state.localTestMode.active ? (
                  <Button
                    type="button"
                    disabled={pending}
                    onClick={function handleClick() {
                      playConfirmSound();
                      setPending(true);
                      setMessage(copy.roomEntry.preparing);
                      state.localTestMode?.onExit();
                    }}
                    data-room-entry-local-test-exit
                  >
                    {copy.roomEntry.localTestExit}
                  </Button>
                ) : null}
              </div>
            </section>
          </Panel>
        ) : null}

        {entryStep === "rooms" && !state.localTestMode?.active ? (
          <Frame
            className={styles.rooms}
            data-room-entry-mode="multiplayer"
            data-room-entry-room-step
          >
            <Tabs
              label={copy.roomEntry.title}
              value={entryPanel}
              activationMode="manual"
              onValueChange={value => {
                if (value === "create" || value === "join") selectEntryPanel(value);
              }}
              data-room-entry-tabs
              items={[
                {
                  value: "create",
                  label: copy.roomEntry.roomCreateTab,
                  icon: <Plus size={16} aria-hidden />,
                  disabled: pending,
                  triggerProps: {
                    id: "poke-lounge-room-create-tab",
                    "aria-controls": "poke-lounge-room-create-panel",
                    "data-room-entry-create-tab": true,
                  },
                  panelProps: {
                    id: "poke-lounge-room-create-panel",
                    "aria-labelledby": "poke-lounge-room-create-tab",
                  },
                  content: (
                    <form
                      className={styles.create}
                      onSubmit={handleCreateRoom}
                      data-room-entry-create-panel
                    >
                      <ChoiceGroup
                        label={starterCopy.label}
                        name="starter-mode"
                        value={starterMode}
                        options={STARTER_MODES.map(mode => ({
                          value: mode,
                          label: starterCopy.modes[mode],
                          inputProps: { "data-room-entry-starter-mode": mode },
                        }))}
                        disabled={pending}
                        aria-describedby="starter-mode-description"
                        onChange={setStarterMode}
                      />
                      <Text
                        id="starter-mode-description"
                        className={styles.hint}
                        size="small"
                        aria-live="polite"
                      >
                        {starterCopy.descriptions[starterMode]}
                        {starterMode !== "classic" ? ` ${starterCopy.pool}` : ""}
                      </Text>
                      <ChoiceGroup
                        label={copy.roomEntry.roundDurationLabel}
                        name="round-duration"
                        value={roundDurationMs}
                        options={ROUND_DURATION_OPTIONS_MS.map((duration, index) => ({
                          value: duration,
                          label: copy.roomEntry.roundDurationOptions[index],
                          inputProps: { "data-room-entry-round-duration": true },
                        }))}
                        disabled={pending}
                        aria-describedby="room-duration-description"
                        onChange={setRoundDurationMs}
                      />
                      <Text
                        size="small"
                        id="room-duration-description"
                        className={styles.hint}
                        aria-live="polite"
                        data-room-entry-round-duration-description
                      >
                        {copy.roomEntry.roundDurationDescriptions[selectedRoundDurationIndex]}
                      </Text>
                      <ChoiceGroup<"public" | "private">
                        label={copy.roomEntry.roomVisibilityLabel}
                        name="room-visibility"
                        value={roomVisibility}
                        disabled={pending}
                        aria-describedby="room-visibility-description"
                        options={[
                          {
                            value: "public",
                            label: copy.roomEntry.publicGameTitle,
                            icon: <Globe2 size={16} aria-hidden />,
                            inputProps: { "data-room-entry-visibility": "public" },
                          },
                          {
                            value: "private",
                            label: copy.roomEntry.privateGameTitle,
                            icon: <LockKeyhole size={16} aria-hidden />,
                            inputProps: { "data-room-entry-visibility": "private" },
                          },
                        ]}
                        onChange={value => {
                          setRoomVisibility(value);
                          setMessage("");
                        }}
                      />
                      <Text
                        size="small"
                        id="room-visibility-description"
                        className={styles.hint}
                        aria-live="polite"
                        data-room-entry-visibility-description
                      >
                        {roomVisibility === "public"
                          ? copy.roomEntry.publicGameDescription
                          : copy.roomEntry.privateGameDescription}
                      </Text>
                      <div data-room-entry-ai-fill className={styles.ai}>
                        <Checkbox
                          name="ai-fill"
                          label={roomOptionsCopy.aiFillLabel}
                          checked={aiFillEnabled}
                          disabled={pending}
                          aria-describedby="room-entry-ai-fill-hint"
                          onChange={event => setAiFillEnabled(event.currentTarget.checked)}
                        />
                        <Text size="small" tone="muted" id="room-entry-ai-fill-hint">
                          {roomOptionsCopy.aiFillHint}
                        </Text>
                      </div>
                      {roomVisibility === "private" ? (
                        <TextField
                          label={copy.roomEntry.temporaryPasswordLabel}
                          fieldClassName={styles.privateCode}
                          hint={copy.roomEntry.temporaryPasswordDescription}
                          id="poke-lounge-private-room-code"
                          name="roomCode"
                          type="text"
                          inputMode="text"
                          autoComplete="off"
                          autoCapitalize="characters"
                          autoCorrect="off"
                          spellCheck={false}
                          enterKeyHint="go"
                          maxLength={TEMPORARY_PASSWORD_LENGTH}
                          placeholder={copy.roomEntry.temporaryPasswordPlaceholder}
                          value={privateRoomCode}
                          disabled={pending}
                          aria-invalid={
                            message === copy.roomEntry.temporaryPasswordRequired || undefined
                          }
                          aria-describedby="poke-lounge-room-entry-message"
                          onChange={function handleChange(event) {
                            setPrivateRoomCode(
                              normalizeTemporaryPassword(event.currentTarget.value),
                            );
                            setMessage("");
                          }}
                          data-room-entry-temporary-password
                          action={
                            <>
                              <RoomCodeCopyButton
                                code={privateRoomCode}
                                copy={copy.roomEntry}
                                disabled={pending}
                              />
                              <IconButton
                                variant="ghost"
                                label={copy.roomEntry.temporaryPasswordGenerate}
                                icon={<RefreshCw size={20} aria-hidden />}
                                disabled={pending}
                                onClick={function handleClick() {
                                  setPrivateRoomCode(createTemporaryPassword());
                                  setMessage("");
                                }}
                                data-room-entry-temporary-password-generate
                              />
                            </>
                          }
                        />
                      ) : null}
                      <Button
                        type="submit"
                        variant="primary"
                        size="large"
                        full
                        disabled={pending}
                        data-room-entry-public-create={roomVisibility === "public" || undefined}
                        data-room-entry-multiplayer-submit={
                          roomVisibility === "private" || undefined
                        }
                      >
                        {roomVisibility === "public" ? (
                          <Globe2 size={18} aria-hidden />
                        ) : (
                          <LockKeyhole size={18} aria-hidden />
                        )}
                        {roomVisibility === "public"
                          ? copy.roomEntry.publicRoomCreate
                          : copy.roomEntry.multiplayerConnect}
                        <ChevronRight size={18} aria-hidden />
                      </Button>
                    </form>
                  ),
                },
                {
                  value: "join",
                  label: copy.roomEntry.roomJoinTab,
                  icon: <Users size={16} aria-hidden />,
                  disabled: pending,
                  triggerProps: {
                    id: "poke-lounge-room-join-tab",
                    "aria-controls": "poke-lounge-room-join-panel",
                    "data-room-entry-join-tab": true,
                  },
                  panelProps: {
                    id: "poke-lounge-room-join-panel",
                    "aria-labelledby": "poke-lounge-room-join-tab",
                  },
                  content: (
                    <Stack gap={4} data-room-entry-join-panel>
                      <Text tone="muted" size="small">
                        {copy.roomEntry.roomJoinDescription}
                      </Text>
                      <Panel asChild padding={3} tone="plain">
                        <form
                          className={styles.join}
                          onSubmit={handleJoinPrivateRoom}
                          data-room-entry-private-join
                        >
                          <SectionHeader
                            icon={<LockKeyhole size={18} aria-hidden />}
                            title={copy.roomEntry.privateGameTitle}
                          />
                          <TextField
                            label={copy.roomEntry.temporaryPasswordLabel}
                            hint={copy.roomEntry.privateRoomJoinDescription}
                            id="poke-lounge-private-room-join-code"
                            name="roomCode"
                            type="text"
                            inputMode="text"
                            autoComplete="off"
                            autoCapitalize="characters"
                            autoCorrect="off"
                            spellCheck={false}
                            enterKeyHint="go"
                            maxLength={TEMPORARY_PASSWORD_LENGTH}
                            placeholder={copy.roomEntry.temporaryPasswordPlaceholder}
                            value={joinPrivateRoomCode}
                            disabled={pending}
                            aria-invalid={
                              message === copy.roomEntry.temporaryPasswordRequired || undefined
                            }
                            aria-describedby="poke-lounge-room-entry-message"
                            onChange={function handleChange(event) {
                              setJoinPrivateRoomCode(
                                normalizeTemporaryPassword(event.currentTarget.value),
                              );
                              setMessage("");
                            }}
                            data-room-entry-private-join-code
                            action={
                              <Button
                                type="submit"
                                variant="primary"
                                size="small"
                                disabled={pending}
                                data-room-entry-private-join-submit
                              >
                                {copy.roomEntry.privateRoomJoin}
                                <ChevronRight size={16} aria-hidden />
                              </Button>
                            }
                          />
                        </form>
                      </Panel>
                      <Panel asChild padding={3} tone="soft">
                        <section
                          aria-labelledby="poke-lounge-public-rooms-title"
                          data-room-entry-public-rooms
                        >
                          <SectionHeader
                            headingId="poke-lounge-public-rooms-title"
                            icon={<Globe2 size={18} aria-hidden />}
                            title={copy.roomEntry.publicRoomsTitle}
                            action={
                              <Button
                                size="small"
                                disabled={publicRoomsLoading || pending}
                                onClick={() => void handleRefreshPublicRooms()}
                                data-room-entry-public-refresh
                              >
                                <RefreshCw
                                  size={16}
                                  className={
                                    publicRoomsLoading ? "motion-safe:animate-spin" : undefined
                                  }
                                  aria-hidden
                                />
                                {copy.roomEntry.publicRoomsRefresh}
                              </Button>
                            }
                          />
                          <Text size="small" tone="muted" className="py-2">
                            {copy.roomEntry.publicRoomsDescription}
                          </Text>
                          <ScrollArea
                            label={copy.roomEntry.publicRoomsTitle}
                            maxHeight={320}
                            aria-live="polite"
                            aria-busy={publicRoomsLoading}
                          >
                            {publicRoomsLoading && publicRooms.length === 0 ? (
                              <Notice announce={false}>{copy.roomEntry.publicRoomsLoading}</Notice>
                            ) : publicRoomsError ? (
                              <Notice tone="danger" announce={false}>
                                {publicRoomsError}
                              </Notice>
                            ) : publicRooms.length === 0 ? (
                              <EmptyState compact title={copy.roomEntry.publicRoomsEmpty} />
                            ) : (
                              <ItemList>
                                {publicRooms.map(room => (
                                  <PublicRoomCard
                                    key={room.roomInstanceId}
                                    copy={copy}
                                    room={room}
                                    pending={pending}
                                    onJoin={handleJoinPublicRoom}
                                  />
                                ))}
                              </ItemList>
                            )}
                          </ScrollArea>
                        </section>
                      </Panel>
                    </Stack>
                  ),
                },
              ]}
            />
            <div
              id="poke-lounge-room-entry-message"
              role="alert"
              aria-live="assertive"
              aria-atomic="true"
              data-room-entry-message="true"
            >
              {message && (
                <Notice tone={pending ? "info" : "danger"} announce={false} className="mt-3">
                  {message}
                </Notice>
              )}
            </div>
          </Frame>
        ) : null}
      </div>
    </section>
  );
}

function PublicRoomCard({
  copy,
  room,
  pending,
  onJoin,
}: {
  copy: PokeLoungeCopy;
  room: PublicRoomSummary;
  pending: boolean;
  onJoin(room: PublicRoomSummary): void;
}) {
  const durationIndex = ROUND_DURATION_OPTIONS_MS.indexOf(room.roundDurationMs);
  const durationLabel =
    durationIndex >= 0
      ? copy.roomEntry.roundDurationOptions[durationIndex]
      : String(room.roundDurationMs);
  const statusLabel = getPublicRoomStatusLabel(copy, room.status);

  return (
    <RoomRow
      title={
        <span className="font-mono" data-public-room-code>
          {room.roomCode}
        </span>
      }
      count={room.participantCount}
      capacity={room.maxParticipants}
      countLabel={copy.roomEntry.publicRoomPlayers(room.participantCount, room.maxParticipants)}
      status={statusLabel}
      mode={getStarterModeCopy(copy.locale).modes[room.starterMode]}
      ai={
        room.aiFillEnabled
          ? getRoomLobbyCopy(copy.locale).aiFillOn
          : getRoomLobbyCopy(copy.locale).aiFillOff
      }
      duration={durationLabel}
      humans={copy.roomEntry.publicRoomHumans(room.humanParticipantCount)}
      joinable={room.joinable}
      pending={pending}
      joinLabel={copy.roomEntry.publicRoomJoin}
      unavailableLabel={copy.roomEntry.publicRoomUnavailable}
      joinButtonProps={{ "data-room-entry-public-join": room.roomCode }}
      onJoin={() => onJoin(room)}
    />
  );
}

function getPublicRoomStatusLabel(copy: PokeLoungeCopy, status: PublicRoomStatus): string {
  switch (status) {
    case "waiting":
      return copy.roomEntry.publicRoomStatusWaiting;
    case "round-started":
      return copy.roomEntry.publicRoomStatusRoundStarted;
    case "tournament":
      return copy.roomEntry.publicRoomStatusTournament;
    default:
      return copy.roomEntry.publicRoomUnavailable;
  }
}

function RuntimeLoadingScreen({
  copy,
  state,
  onExitRequest,
}: {
  copy: PokeLoungeCopy;
  state: Extract<PokeLoungeRuntimeState, { phase: "loading" }>;
  onExitRequest?: () => void;
}) {
  const percent = Math.round(state.progress.ratio * 100);
  const gnb = getSiteGnbCopy(copy.locale);
  useSiteGnb({
    back: onExitRequest ? { onClick: onExitRequest } : undefined,
    parent: gnb.lounge,
    current: gnb.preparing,
  });

  return (
    <section
      className={`${styles.stateScreen} grid h-full min-h-0 w-full place-items-center overflow-auto bg-canvas text-ink`}
      data-game-runtime-loading="true"
    >
      <div className="grid w-full place-items-center p-4" role="status" aria-live="polite">
        <Frame className="grid w-full max-w-[440px] gap-3 p-5">
          <Heading level={1}>Poke Lounge</Heading>
          <p className="m-0 text-xs font-bold leading-[1.45] text-ink-muted">
            {copy.game.resourcesPreparing}
          </p>
          <Progress
            label={`${percent}%`}
            showValue={false}
            max={state.progress.total || 1}
            value={state.progress.loaded}
          />
          <strong>{percent}%</strong>
        </Frame>
      </div>
    </section>
  );
}

function RuntimeErrorScreen({
  state,
}: {
  state: Extract<PokeLoungeRuntimeState, { phase: "error" }>;
}) {
  const copy = getPokeLoungeCopyForUrl(
    new URL(typeof window === "undefined" ? "http://localhost/ko-KR" : window.location.href),
  );
  const [retrying, setRetrying] = useState(false);
  const retry = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      await state.onRetry?.();
    } finally {
      setRetrying(false);
    }
  };
  // Same action as the retry button, taken for the player once the server is back.
  const waitingForServer = useServerReturn(Boolean(state.onRetry) && !retrying, retry);
  const gnb = getSiteGnbCopy(copy.locale);
  useSiteGnb({
    back: {
      onClick: state.onReturnToEntry,
      disabled: retrying && state.retryKind !== "reconnect",
    },
    parent: gnb.lounge,
    current: gnb.error,
  });

  return (
    <section
      className={`${styles.stateScreen} grid h-full min-h-0 w-full place-items-center overflow-auto bg-canvas text-ink`}
      data-game-startup-error="true"
      data-testid="poke-lounge-startup-error"
    >
      <div className="grid w-full place-items-center p-4" role="alert" aria-live="assertive">
        <Frame className="grid w-full max-w-[440px] gap-3 p-5">
          <Heading level={1}>{state.title ?? copy.startup.title}</Heading>
          <Notice tone="danger" announce={false}>
            {state.description || copy.startup.description}
          </Notice>
          <p
            className="m-0 text-xs font-black tabular-nums text-ink-muted"
            data-testid="poke-lounge-error-code"
          >
            {copy.startup.errorCodeLabel}: {state.errorCode}
          </p>
          {waitingForServer ? (
            <p
              className="m-0 text-xs font-black leading-[1.45] text-forest"
              data-game-startup-auto-retry
            >
              {copy.startup.autoRetryWaiting}
            </p>
          ) : null}
          <div
            className={"grid gap-2 " + (state.onRetry ? "min-[360px]:grid-cols-2" : "")}
            data-game-startup-error-actions="true"
          >
            {state.onRetry ? (
              <Button
                type="button"
                variant="primary"
                disabled={retrying}
                onClick={retry}
                data-game-startup-retry
              >
                {state.retryKind === "reconnect"
                  ? retrying
                    ? copy.startup.reconnecting
                    : copy.startup.reconnect
                  : retrying
                    ? copy.startup.retrying
                    : copy.startup.retry}
              </Button>
            ) : null}
            <Button
              type="button"
              disabled={retrying && state.retryKind !== "reconnect"}
              onClick={state.onReturnToEntry}
              data-game-startup-return
            >
              {copy.startup.lobby}
            </Button>
          </div>
          <BugReport
            source="room-error"
            locale={copy.locale}
            userCode={state.errorCode}
            errorText={state.description || copy.startup.description}
          />
        </Frame>
      </div>
    </section>
  );
}

function getCurrentRuntimeCopy(): PokeLoungeCopy {
  return getPokeLoungeCopyForUrl(
    new URL(typeof window === "undefined" ? "http://localhost/ko-KR" : window.location.href),
  );
}

function playConfirmSound(): void {
  void primePokeLoungeAudio();
  playPokeLoungeSfx("button-confirm");
}
