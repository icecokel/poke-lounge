"use client";
import { useState } from "react";
import { setLeagueNickname } from "../api/profile";
import { LeagueApiError } from "../api/core";
import { ChevronRight } from "lucide-react";
import { Button, Heading, Panel, Text, TextField } from "@/components/poke-lounge/ui-kit";

import type { LeagueLocale } from "../contract";
import { getGuideCopy } from "../shell/guide-copy";
import styles from "../shell/league-frame.module.css";
import type { GrowthCopy } from "./copy";
export function NicknameForm({
  copy,
  locale,
  onSaved,
}: {
  copy: GrowthCopy;
  locale: LeagueLocale;
  onSaved(nickname: string): void;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const guide = getGuideCopy(locale);
  return (
    <Panel asChild padding={4}>
      <form
        className={`${styles.content} ${styles.nicknameForm}`}
        onSubmit={async e => {
          e.preventDefault();
          setPending(true);
          setError("");
          try {
            // Some keyboards send decomposed Hangul; the server compares composed text.
            const result = await setLeagueNickname(value.normalize("NFC"));
            onSaved(result.nickname);
          } catch (error) {
            const detail = error instanceof LeagueApiError ? error.detail : undefined;
            const fields =
              detail && typeof detail === "object" ? (detail as Record<string, unknown>) : {};
            const message =
              error instanceof LeagueApiError
                ? error.code === "LEAGUE_NICKNAME_TAKEN"
                  ? copy.nicknameTaken
                  : error.code === "LEAGUE_NICKNAME_COOLDOWN"
                    ? copy.nicknameCooldown
                    : copy.nicknameInvalid
                : copy.nicknameNetwork;
            const when =
              typeof fields.changeableAtMs === "number" && Number.isFinite(fields.changeableAtMs)
                ? new Date(fields.changeableAtMs).toLocaleString(locale)
                : "";
            setError(
              [message, when, message === copy.nicknameInvalid ? copy.nicknameHelp : ""]
                .filter(Boolean)
                .join(" · "),
            );
          } finally {
            setPending(false);
          }
        }}
      >
        <header className={styles.menuIntro}>
          <Heading>{guide.nicknameLine}</Heading>
          <Text tone="muted">{guide.nicknameLead}</Text>
        </header>
        <TextField
          label={copy.nickname}
          hint={copy.nicknameHelp}
          error={error}
          id="league-nickname"
          name="nickname"
          value={value}
          onChange={e => {
            setValue(e.target.value);
            setError("");
          }}
          autoComplete="nickname"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          maxLength={12}
          required
        />
        <Button type="submit" variant="primary" size="large" disabled={pending}>
          {pending ? copy.loading : copy.confirm}
          <ChevronRight size={18} aria-hidden="true" />
        </Button>
      </form>
    </Panel>
  );
}
