"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { PageReloadButton } from "../../../ui/page-reload-button";
import { SITE_GNB_ICON_BUTTON, useSiteGnb } from "../../../ui/site-gnb";
import { getSiteGnbCopy } from "../../../ui/site-gnb-copy";
import { Button, Panel, Heading, Text, TextField, ActionBar, Notice, Badge } from "../../../ui-kit";
import { ChevronRight, Users } from "lucide-react";
import { getPokeLoungeCopyForUrl } from "../../../poke-lounge-copy";
import type { PokeLoungeRuntimeState } from "../game-page-state";
import {
  normalizeMultiplayerDisplayName,
  resolveInitialMultiplayerDisplayName,
  saveMultiplayerDisplayName,
} from "../network/room-entry-screen";
import { primePokeLoungeAudio, playPokeLoungeSfx } from "../audio/poke-lounge-audio";
import { getRoomLobbyCopy } from "./room-lobby-copy";
import { EntryLanguageSelector } from "./entry-language-selector";
import { useEntryLanguageDraft } from "./entry-language-state";

export function DirectMultiplayerEntryScreen({
  state,
}: {
  state: Extract<PokeLoungeRuntimeState, { phase: "entry"; screen: "direct-multiplayer" }>;
}) {
  const copy = getPokeLoungeCopyForUrl(state.currentUrl);
  const text = getRoomLobbyCopy(copy.locale);
  const languageDraft = useEntryLanguageDraft();
  const [displayName, setDisplayName] = useState(
    () =>
      languageDraft?.displayName ??
      resolveInitialMultiplayerDisplayName(
        state.initialDisplayName,
        copy.roomEntry.multiplayerNameModifiers,
        copy.roomEntry.multiplayerNameNouns,
      ),
  );
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const submitted = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const roomCode = state.roomCode;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending || submitted.current) return;
    const name = normalizeMultiplayerDisplayName(displayName);
    setDisplayName(name);
    if (!name) {
      setError(copy.roomEntry.multiplayerNameRequired);
      input.current?.focus();
      return;
    }
    saveMultiplayerDisplayName(name);
    submitted.current = true;
    setError("");
    setPending(true);
    input.current?.blur();
    void primePokeLoungeAudio();
    playPokeLoungeSfx("button-confirm");
    state.onSubmit(name);
  };
  useSiteGnb({
    back: { href: `/${copy.locale}` },
    parent: getSiteGnbCopy(copy.locale).lounge,
    current: getSiteGnbCopy(copy.locale).invited,
    actions: (
      <>
        <EntryLanguageSelector
          copy={copy}
          displayName={displayName}
          disabled={pending}
          onLanguageSwitch={() => setPending(true)}
        />
        <PageReloadButton
          locale={copy.locale}
          disabled={pending}
          iconOnly
          className={SITE_GNB_ICON_BUTTON}
        />
      </>
    ),
  });
  return (
    <section
      className="relative grid min-h-[inherit] w-full place-items-start overflow-visible bg-canvas p-4 text-ink"
      data-room-entry-direct-multiplayer="true"
      aria-labelledby={`${id}-title`}
    >
      <Panel padding={0} asChild>
        <form
          className="mx-auto flex w-full max-w-[500px] flex-col"
          onSubmit={submit}
          aria-busy={pending}
        >
          <div className="grid min-w-0 gap-4 p-5">
            <span
              className="grid size-14 place-items-center rounded-xl border-2 border-forest bg-soft text-forest"
              aria-hidden="true"
            >
              <Users size={28} />
            </span>
            <Heading level={1} id={`${id}-title`}>
              {text.joinTitle}
            </Heading>
            <Text tone="muted">{text.joinHint}</Text>
            {roomCode ? (
              <Badge tone="info" className="gap-2" data-invitation-code>
                <span>{text.room}</span>
                <strong>{roomCode}</strong>
              </Badge>
            ) : null}
            <TextField
              label={copy.roomEntry.multiplayerNameLabel}
              ref={input}
              id={`${id}-name`}
              type="text"
              name="nickname"
              autoComplete="nickname"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
              maxLength={12}
              placeholder={copy.roomEntry.multiplayerNamePlaceholder}
              value={displayName}
              disabled={pending}
              aria-invalid={!!error}
              aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`}
              onChange={event => {
                setDisplayName(event.currentTarget.value);
                setError("");
              }}
              data-room-entry-display-name
              data-room-entry-direct-multiplayer-name="true"
            />
            <Text tone="muted" size="small" id={`${id}-hint`}>
              {copy.roomEntry.multiplayerNameDescription}
            </Text>

            <div id={`${id}-error`} role="alert" data-room-entry-message="true">
              {error && (
                <Notice announce={false} tone="danger">
                  {error}
                </Notice>
              )}
            </div>
            <Text size="small" tone="muted">
              {copy.roomEntry.fanNotice}
            </Text>
          </div>
          <ActionBar>
            <Button
              type="submit"
              variant="primary"
              size="touch"
              full
              disabled={pending}
              data-room-entry-direct-multiplayer-submit="true"
            >
              <span role="status">{pending ? text.pending : text.enter}</span>
              <ChevronRight size={20} aria-hidden="true" />
            </Button>
            <Text tone="muted" size="small">
              {copy.lobby.starterSelectionHint}
            </Text>
          </ActionBar>
        </form>
      </Panel>
    </section>
  );
}
