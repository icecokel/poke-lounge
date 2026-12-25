"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/poke-lounge/ui-kit";
import { withLeagueRetry } from "../api/core";
import { submitLeagueBadge } from "../api/growth";
import type { LeagueGrowthScreenProps } from "../contract";
import {
  canDiscardBadgeResult,
  forgetBadgeResult,
  isBadgeResultRefused,
  pendingBadgeResults,
  type BadgeResult,
} from "./badge-result";
import { applyBadgeResult, refusedMessage } from "./badge-settlement";
import type { GrowthCopy } from "./copy";
import type { GrowthSession } from "./growth-session";
import { LeagueMobileFieldNotice } from "./mobile-field-shell";

/** Submits gym battles that ended without their growth reaching the save, before play goes on. */
export function BadgeResultRecovery({
  session,
  runtime,
  copy,
  onDone,
  onLater,
  onRunClosed,
}: {
  session: GrowthSession;
  runtime: LeagueGrowthScreenProps["runtime"];
  copy: GrowthCopy;
  onDone(message: string, lost: boolean): void;
  onLater(): void;
  onRunClosed(): void;
}) {
  const [failed, setFailed] = useState<{ result: BadgeResult; canDiscard: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let message = "";
      let lost = false;
      for (const result of pendingBadgeResults(session.storage.getEnvelope())) {
        try {
          const response = await withLeagueRetry(() =>
            submitLeagueBadge(result.battleId, result.submission),
          );
          if (cancelled) return;
          // The returned steps only replay the growth in the battle scene, which is gone. Evolutions
          // are in the save already, and the field offers its deferredMoveLearnings by itself.
          applyBadgeResult(session, result, response, runtime);
          lost = response.status !== "won";
          message = copy.resultRecovered(lost ? copy.defeat : copy.victory);
        } catch (error) {
          if (!isBadgeResultRefused(error)) {
            if (!cancelled)
              setFailed({ result, canDiscard: canDiscardBadgeResult(error, attempt) });
            return;
          }
          forgetBadgeResult(result);
          if (error.code === "LEAGUE_RUN_NOT_ACTIVE") {
            onRunClosed();
            return;
          }
          if (cancelled) return;
          message = refusedMessage(error, copy);
        }
      }
      onDoneRef.current(message, lost);
    })();
    return () => {
      cancelled = true;
    };
  }, [session, runtime, copy, attempt, onRunClosed]);
  const submitAgain = () => {
    setFailed(null);
    setAttempt(n => n + 1);
  };
  return (
    // The help text and three buttons do not fit in the field of a small phone.
    <LeagueMobileFieldNotice coversDock>
      <div className="space-y-4">
        {failed ? (
          <div role="alert">
            <p>{copy.resultError}</p>
            <p>{copy.resultKept}</p>
            {failed.canDiscard && <p>{copy.discardHelp}</p>}
          </div>
        ) : (
          <p role="status">{copy.resultSubmitting}</p>
        )}
        <div className="flex flex-wrap gap-3">
          {failed && (
            <Button variant="primary" onClick={submitAgain}>
              {copy.resubmit}
            </Button>
          )}
          <Button onClick={onLater}>{copy.submitLater}</Button>
          {failed?.canDiscard && (
            <Button
              variant="danger"
              onClick={() => {
                forgetBadgeResult(failed.result);
                submitAgain();
              }}
            >
              {copy.discardResult}
            </Button>
          )}
        </div>
      </div>
    </LeagueMobileFieldNotice>
  );
}
