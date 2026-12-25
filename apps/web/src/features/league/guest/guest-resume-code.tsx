"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Button,
  ItemList,
  Notice,
  Overlay,
  Text,
  TextField,
} from "@/components/poke-lounge/ui-kit";
import { issueGuestResumeCode } from "../api/league";
import type { LeagueLocale } from "../contract";
import { getLeagueCopy } from "../shell/copy";
import { leagueErrorMessage } from "../shell/league-errors";
import styles from "../shell/league-frame.module.css";

export function GuestResumeCode({
  locale,
  hasResumeCode,
}: {
  locale: LeagueLocale;
  hasResumeCode: boolean;
}) {
  const text = getLeagueCopy(locale);
  const [issuedHere, setIssuedHere] = useState(false);
  const issued = hasResumeCode || issuedHere;
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [open, setOpen] = useState(false);
  const dialogOpen = useRef(false);
  const [error, setError] = useState<unknown>(null);
  const [copyMessage, setCopyMessage] = useState("");
  const codeField = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastCopyMessage = useRef("");

  const copy = useCallback(async () => {
    const field = codeField.current;
    if (!field) return;
    clearTimeout(copyTimer.current);
    let message: string;
    try {
      await navigator.clipboard.writeText(field.value);
      message = text.guestCodeCopied;
    } catch {
      field.focus();
      field.select();
      message = text.guestCodeCopyFailed;
    }
    if (message === lastCopyMessage.current) message += "\u00a0";
    lastCopyMessage.current = message;
    setCopyMessage(message);
    copyTimer.current = setTimeout(() => setCopyMessage(""), 5000);
  }, [text.guestCodeCopied, text.guestCodeCopyFailed]);

  useEffect(() => {
    const field = codeField.current;
    const onCommand = (event: Event) => {
      if ("command" in event && event.command === "--copy") void copy();
    };
    field?.addEventListener("command", onCommand);
    return () => {
      field?.removeEventListener("command", onCommand);
      clearTimeout(copyTimer.current);
    };
  }, [code, copy]);

  async function issue() {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError(null);
    // Once rotation is requested, the old code may already have been invalidated.
    setCode("");
    setCopyMessage("");
    try {
      const result = await issueGuestResumeCode();
      if (dialogOpen.current) setCode(result.code);
      setIssuedHere(true);
    } catch (error) {
      setError(error);
    } finally {
      setPending(false);
      inFlight.current = false;
    }
  }

  const buttonText = pending ? text.loading : issued ? text.guestCodeNew : text.guestCodeGet;
  return (
    <>
      <Text role="status" size="small" tone="muted">
        {issued ? text.guestCodeIssued : text.guestCodeNotIssued}
      </Text>
      {issued && (
        <Text size="small" tone="muted">
          {text.guestCodeRotateNotice}
        </Text>
      )}
      <Overlay
        open={open}
        placement="bottom"
        title={code ? text.guestCodeLabel : issued ? text.guestCodeConfirm : text.guestCodeGet}
        description={
          code ? text.guestCodeOnce : issued ? text.guestCodeRotateNotice : text.guestCodeWarning
        }
        trigger={<Button disabled={pending}>{buttonText}</Button>}
        closeAction={<Button>{text.close}</Button>}
        onOpenChange={next => {
          dialogOpen.current = next;
          setOpen(next);
          setCode("");
          setError(null);
          setCopyMessage("");
          clearTimeout(copyTimer.current);
        }}
      >
        {code ? (
          <>
            <TextField
              label={text.guestCodeLabel}
              ref={codeField}
              id="league-issued-code"
              className={styles.resumeCode}
              type="text"
              value={code}
              readOnly
              autoComplete="off"
              spellCheck={false}
              aria-describedby="league-code-warning league-code-rotate"
            />
            <Button
              type="button"
              variant="primary"
              size="large"
              {...{ command: "--copy", commandfor: "league-issued-code" }}
              onClick={() => {
                if (!("CommandEvent" in window)) void copy();
              }}
            >
              {text.guestCodeCopy}
            </Button>
            <p role="status" className={styles.meta}>
              {copyMessage}
            </p>
            <ItemList className={styles.codeWarnings}>
              <li id="league-code-warning">{text.guestCodeWarning}</li>
              <li id="league-code-rotate">{text.guestCodeRotateNotice}</li>
            </ItemList>
          </>
        ) : (
          <Button
            type="button"
            variant="primary"
            size="large"
            disabled={pending}
            onClick={() => void issue()}
          >
            {buttonText}
          </Button>
        )}
        {error !== null && <Notice tone="danger">{leagueErrorMessage(error, locale)}</Notice>}
      </Overlay>
    </>
  );
}
