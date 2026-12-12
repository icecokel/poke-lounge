"use client";

import { useRef, useState } from "react";
import { DiscordAccountButton } from "@/components/poke-lounge/ui/discord-account-button";
import { Button, Notice, Overlay, Panel, Text, TextField } from "@/components/poke-lounge/ui-kit";
import type { AccountSession } from "@/components/poke-lounge/runtime/game/network/account-session";
import { startGuest, resumeGuest } from "../api/league";
import { LeagueApiError } from "../api/core";
import type { LeagueLocale } from "../contract";
import { getLeagueCopy } from "../shell/copy";
import { getGuideCopy } from "../shell/guide-copy";
import { leagueErrorMessage } from "../shell/league-errors";
import styles from "../shell/league-frame.module.css";

export function LeagueGuestLoginPanel({
  locale,
  guestAllowed,
  account,
  onLogin,
}: {
  locale: LeagueLocale;
  guestAllowed: boolean;
  account: AccountSession | null;
  onLogin(): Promise<void>;
}) {
  const text = getLeagueCopy(locale);
  const guideText = getGuideCopy(locale);
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [code, setCode] = useState("");
  const [resumeOpen, setResumeOpen] = useState(false);
  const [resumeError, setResumeError] = useState<unknown>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const invalidCode =
    resumeError instanceof LeagueApiError && resumeError.code === "LEAGUE_GUEST_RESUME_INVALID";

  async function login(resuming: boolean) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError(null);
    setResumeError(null);
    try {
      if (resuming) await resumeGuest(code);
      else await startGuest();
      setCode("");
      setResumeOpen(false);
      await onLogin();
    } catch (error) {
      if (resuming) {
        setResumeError(error);
        codeInput.current?.focus();
      } else setError(error);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <Panel className={styles.login} padding={4}>
      {guestAllowed && (
        <>
          <Button
            type="button"
            variant="primary"
            size="large"
            disabled={pending}
            onClick={() => void login(false)}
          >
            {pending ? text.guestStarting : text.guestStart}
          </Button>
          {error !== null && <Notice tone="danger">{leagueErrorMessage(error, locale)}</Notice>}
          <Overlay
            open={resumeOpen}
            onOpenChange={setResumeOpen}
            title={text.guestResumeInput}
            description={<span id="league-resume-help">{text.guestResumeHelp}</span>}
            trigger={
              <Button size="large" disabled={pending}>
                {text.guestResumeInput}
              </Button>
            }
            closeAction={<Button>{text.close}</Button>}
            className={styles.entryDialog}
            onOpenAutoFocus={event => {
              event.preventDefault();
              codeInput.current?.focus();
            }}
          >
            <form
              method="post"
              className={styles.modalForm}
              onSubmit={event => {
                event.preventDefault();
                void login(true);
              }}
            >
              <TextField
                label={text.guestCodeLabel}
                ref={codeInput}
                id="league-resume-code"
                name="code"
                type="text"
                value={code}
                onChange={event => {
                  setCode(event.target.value);
                  setResumeError(null);
                }}
                autoComplete="off"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
                maxLength={256}
                required
                readOnly={pending}
                aria-invalid={invalidCode || undefined}
                aria-describedby={`league-resume-help${resumeError !== null ? " league-resume-error" : ""}`}
              />
              {resumeError !== null && (
                <Notice id="league-resume-error" tone="danger">
                  {leagueErrorMessage(resumeError, locale)}
                </Notice>
              )}
              <Button type="submit" variant="primary" size="large" disabled={pending}>
                {pending ? text.loading : text.guestResumeSubmit}
              </Button>
            </form>
          </Overlay>
        </>
      )}
      <DiscordAccountButton locale={locale} compact initialSession={account} />
      <div className={styles.loginSummary}>
        {guestAllowed && (
          <Text size="small" tone="muted">
            {text.guestSummary}
          </Text>
        )}
        <Overlay
          placement="bottom"
          title={text.loginInfo}
          description={guideText.discordWhy}
          trigger={
            <Button variant="link" size="small">
              {text.details}
            </Button>
          }
          closeAction={<Button>{text.close}</Button>}
        >
          {guestAllowed && (
            <Text size="small" tone="muted">
              {text.guestNotice}
            </Text>
          )}
        </Overlay>
      </div>
    </Panel>
  );
}
