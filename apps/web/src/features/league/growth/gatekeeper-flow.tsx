"use client";

import { useId, useState } from "react";
import {
  MessageBox,
  PixelButton,
  PixelPanel,
} from "@/components/poke-lounge/ui/poke-lounge-ui-primitives";
import type { LeagueLocale, MeView, StatusView } from "../contract";
import { sameLeagueEngine } from "../test-mode/engine";
import { buildLeaguePartyClaim } from "./claim";
import { gatekeeperCopy } from "./gatekeeper-copy";
import type { LeagueSaveEnvelope } from "./league-save";
import { TutorPanel } from "./tutor-flow";

const ACTION_CLASS = "min-h-10 px-3 py-2 text-start whitespace-normal [overflow-wrap:anywhere]";

type Verdict = { kind: "ask"; required: number } | { kind: "line"; text: string };

function formatClock(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(unit => String(unit).padStart(2, "0"))
    .join(":");
}

/**
 * The gatekeeper checks what the League home's entry button used to: the badges, the season, the
 * re-entry wait and the game version, and that the party is six strong. The entry screen and the
 * server still check everything again.
 */
function judge({
  locale,
  status,
  me,
  save,
  nowMs,
}: {
  locale: LeagueLocale;
  status: StatusView;
  me: MeView;
  save: LeagueSaveEnvelope;
  nowMs: number;
}): Verdict {
  const copy = gatekeeperCopy(locale);
  const required = status.test?.badgesRequired ?? 8;
  const season = status.season;
  const open =
    !!season &&
    season.phase !== "settled" &&
    nowMs >= season.startsAtMs &&
    (season.openEnded || (season.closesAtMs !== null && nowMs < season.closesAtMs));
  const waitSeconds = Math.max(0, Math.ceil(((me.nextEntryAtMs ?? nowMs) - nowMs) / 1000));
  if (status.engineVersion && !sameLeagueEngine(status.engineVersion))
    return { kind: "line", text: copy.version };
  if (save.league.badges < required)
    return { kind: "line", text: copy.needBadges(required, save.league.badges) };
  if (!open) return { kind: "line", text: copy.closed };
  if (waitSeconds > 0) return { kind: "line", text: copy.cooldown(formatClock(waitSeconds)) };
  const claim = buildLeaguePartyClaim(save, true);
  if (!claim.ok && claim.reason === "PARTY_SIZE") return { kind: "line", text: copy.party };
  return { kind: "ask", required };
}

export function GatekeeperFlow({
  locale,
  status,
  me,
  save,
  confirmLabel,
  onEnter,
  onClose,
}: {
  locale: LeagueLocale;
  status: StatusView;
  me: MeView;
  save: LeagueSaveEnvelope;
  confirmLabel: string;
  onEnter(): void;
  onClose(): void;
}) {
  const id = useId();
  const copy = gatekeeperCopy(locale);
  const [verdict, setVerdict] = useState<Verdict>(() =>
    judge({ locale, status, me, save, nowMs: Date.now() }),
  );
  if (verdict.kind === "line")
    return (
      <TutorPanel key="line" labelId={id} onBack={onClose}>
        <MessageBox
          aria-labelledby={`${id}-confirm`}
          aria-describedby={`${id}-text`}
          className="w-full justify-start gap-2 px-3 py-2 text-sm leading-snug [overflow-wrap:anywhere]"
          onClick={onClose}
        >
          <span className="grid min-w-0 flex-1 gap-1">
            <strong id={id}>{copy.name}</strong>
            <span id={`${id}-text`}>{verdict.text}</span>
            <span id={`${id}-confirm`} className="justify-self-end text-xs font-black">
              {confirmLabel} <span aria-hidden="true">▼</span>
            </span>
          </span>
        </MessageBox>
      </TutorPanel>
    );
  const cooldownMinutes = status.test?.entryCooldownMinutes ?? 480;
  const wait = new Intl.NumberFormat(locale, {
    style: "unit",
    unit: cooldownMinutes % 60 ? "minute" : "hour",
    unitDisplay: "long",
  }).format(cooldownMinutes % 60 ? cooldownMinutes : cooldownMinutes / 60);
  const decline = () => setVerdict({ kind: "line", text: copy.declined });
  return (
    <TutorPanel key="ask" labelId={id} onBack={decline}>
      <PixelPanel className="grid min-h-full content-start gap-3 p-3 text-sm leading-snug">
        <strong>{copy.name}</strong>
        <p id={id}>{copy.ask(verdict.required, wait)}</p>
        <div className="flex flex-wrap content-start gap-2">
          <PixelButton className={ACTION_CLASS} onClick={onEnter}>
            {copy.challenge}
          </PixelButton>
          <PixelButton className={ACTION_CLASS} onClick={decline}>
            {copy.notYet}
          </PixelButton>
        </div>
      </PixelPanel>
    </TutorPanel>
  );
}
