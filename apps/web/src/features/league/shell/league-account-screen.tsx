"use client";

import { useRef, useState } from "react";
import {
  logoutAccount,
  type AccountProvider,
} from "@/components/poke-lounge/runtime/game/network/account-session";
import { getAccountLogoutCopy } from "@/components/poke-lounge/ui/account-logout-copy";
import { DiscordAccountButton } from "@/components/poke-lounge/ui/discord-account-button";
import { Button, Heading, Text, ConfirmDialog, Notice } from "@/components/poke-lounge/ui-kit";
import type { LeagueLocale } from "../contract";
import { getLeagueCopy } from "./copy";
import { GuestResumeCode } from "../guest/guest-resume-code";

export function LeagueAccountScreen({
  locale,
  displayName,
  isGuest,
  hasResumeCode,
  provider = isGuest ? "guest" : "discord",
  guestAllowed,
  onHome,
}: {
  locale: LeagueLocale;
  displayName: string;
  isGuest: boolean;
  hasResumeCode: boolean;
  provider?: AccountProvider;
  guestAllowed: boolean;
  onHome(): void;
}) {
  const text = getLeagueCopy(locale);
  const logoutText = getAccountLogoutCopy(locale, provider);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const inFlight = useRef(false);

  async function logout() {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setFailed(false);
    try {
      await logoutAccount();
      onHome();
    } catch {
      setFailed(true);
      setConfirmOpen(false);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <>
      <Heading>{text.account}</Heading>
      <Text tone="muted">
        {displayName}
        {isGuest && ` · ${text.guest}`}
      </Text>
      {isGuest && guestAllowed && (
        <>
          <Text tone="muted">{text.guestAccountNotice}</Text>
          <GuestResumeCode locale={locale} hasResumeCode={hasResumeCode} />
          <Text tone="muted">{text.guestDiscordNotice}</Text>
          <DiscordAccountButton locale={locale} compact />
        </>
      )}
      {failed && <Notice tone="danger">{text.logoutFailed}</Notice>}
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={open => {
          if (!inFlight.current) setConfirmOpen(open);
        }}
        placement="bottom"
        danger
        title={logoutText.title}
        description={logoutText.description}
        confirmLabel={text.logout}
        cancelLabel={text.cancel}
        trigger={<Button disabled={pending}>{text.logout}</Button>}
        pending={pending}
        closeOnConfirm={false}
        onConfirm={logout}
      >
        {pending && <Text role="status">{text.loggingOut}</Text>}
      </ConfirmDialog>
    </>
  );
}
