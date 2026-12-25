"use client";

import { recordPlayStep } from "@/lib/client-diagnostics";
import { useEffect, useRef, useState } from "react";
import { LEAGUE_MATCH_RULES } from "@poke-lounge/battle/league/match";
import { Button } from "@/components/poke-lounge/ui-kit";
import { LeagueApiError, withLeagueRetry } from "../api/core";
import { localizeGymName } from "./gym-name";
import { startLeagueBadge, submitLeagueBadge, type BadgeBattleView } from "../api/growth";
import type { LeagueBattleEnding, LeagueGrowthScreenProps } from "../contract";
import { buildLeaguePartyClaim } from "./claim";
import type { GrowthSession } from "./growth-session";
import {
  forgetBadgeResult,
  isBadgeResultRefused,
  keepBadgeResult,
  type BadgeResult,
} from "./badge-result";
import { applyBadgeResult, createBadgeResult, refusedMessage } from "./badge-settlement";
import type { GrowthCopy } from "./copy";
import { LeagueMobileFieldNotice } from "./mobile-field-shell";
import { resolveLeadPartySlot } from "./lead-slot";

export function BadgeFlow({
  session,
  runtime,
  JudgedBattle,
  copy,
  onDone,
  onBack,
  onRunClosed,
  onFightingChange,
  isSessionOpen,
}: {
  session: GrowthSession;
  runtime: LeagueGrowthScreenProps["runtime"];
  JudgedBattle: LeagueGrowthScreenProps["JudgedBattle"];
  copy: GrowthCopy;
  onDone(message: string): void;
  onBack(): void;
  onRunClosed(): void;
  /** True while leaving would lose the battle: from its start until its result is kept in the
   *  browser or, when it could not be kept, until the server has answered it. */
  onFightingChange(fighting: boolean): void;
  /** Whether changes to the session's save are still written and uploaded. */
  isSessionOpen(): boolean;
}) {
  const requestKey = useRef(crypto.randomUUID());
  const [battle, setBattle] = useState<BadgeBattleView | null>(null);
  const [error, setError] = useState("");
  const [finished, setFinished] = useState<{ result: BadgeResult; kept: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [refused, setRefused] = useState(false);
  const [ending, setEnding] = useState<LeagueBattleEnding>();
  const applied = useRef(false);
  const submitting = useRef(false);
  const mounted = useRef(false);
  const fighting = battle !== null && !finished?.kept && !ending && !refused;
  useEffect(() => {
    onFightingChange(fighting);
    return () => onFightingChange(false);
  }, [fighting, onFightingChange]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    let cancelled = false;
    const save = session.storage.getEnvelope();
    const claim = buildLeaguePartyClaim(save);
    if (!claim.ok) {
      setError(copy.mintError);
      return;
    }
    // The server materializes every member at full HP, so choose from the field save first.
    const lead = resolveLeadPartySlot(save.game.playersById[save.game.currentPlayerId]);
    if (!lead) {
      setError(copy.noBattleReadyPokemon);
      return;
    }
    void withLeagueRetry(() =>
      startLeagueBadge(
        save.runId,
        { ...claim.claim, leadSlot: lead.slotIndex },
        requestKey.current,
      ),
    )
      .then(result => {
        if (cancelled) return;
        recordPlayStep("league.gym.start", result.badgeIndex);
        setBattle(result);
      })
      .catch(error => {
        if (cancelled) return;
        if (error instanceof LeagueApiError && error.code === "LEAGUE_RUN_NOT_ACTIVE")
          onRunClosed();
        else
          setError(
            error instanceof LeagueApiError && error.code === "LEAGUE_PARTY_IMPLAUSIBLE"
              ? `${copy.partyError} ${JSON.stringify(error.detail)}`
              : copy.error,
          );
      });
    return () => {
      cancelled = true;
    };
  }, [session, copy, attempt, onRunClosed]);
  async function submit({ result, kept }: NonNullable<typeof finished>) {
    if (submitting.current || applied.current) return;
    submitting.current = true;
    setError("");
    const gymName = battle ? localizeGymName(battle.npc.displayName, runtime.locale) : "";
    try {
      const response = await withLeagueRetry(() =>
        submitLeagueBadge(result.battleId, result.submission),
      );
      if (applied.current) return;
      if (kept && !isSessionOpen()) {
        // A closed session no longer saves; the next one starts by applying the kept result.
        if (mounted.current) onBack();
        return;
      }
      const shown = applyBadgeResult(session, result, response, runtime, {
        won: copy.gymDefeated(gymName),
        lost: copy.gymLost(gymName),
        draw: copy.gymDrawn(gymName),
      });
      applied.current = true;
      // The player left meanwhile and may be in another battle, which onDone would close.
      if (!mounted.current) return;
      const { client } = result.submission;
      const localStatus = client.winner === 0 ? "won" : client.winner === 1 ? "lost" : "draw";
      // Keeps this render's onDone: it compares the badge count from before the battle.
      const done = () => {
        const text = response.status === "won" ? copy.victory : copy.defeat;
        const corrected =
          response.status !== localStatus || response.measure.endHash !== client.endHash;
        onDone(corrected ? copy.serverResult(text) : text);
      };
      if (shown) setEnding({ ...shown, onDone: done });
      else done();
    } catch (error) {
      const final = isBadgeResultRefused(error);
      if (final) {
        forgetBadgeResult(result);
        setRefused(true);
      }
      if (final && error.code === "LEAGUE_RUN_NOT_ACTIVE") onRunClosed();
      else setError(final ? refusedMessage(error, copy) : copy.resultError);
    } finally {
      submitting.current = false;
    }
  }
  if (error && !finished)
    return (
      <LeagueMobileFieldNotice>
        <div role="alert">
          {error}
          <button
            onClick={() => {
              setError("");
              setAttempt(n => n + 1);
            }}
          >
            {copy.retry}
          </button>
          <button onClick={onBack}>{copy.back}</button>
        </div>
      </LeagueMobileFieldNotice>
    );
  if (!battle)
    return (
      <LeagueMobileFieldNotice>
        <p role="status">{copy.loading}</p>
      </LeagueMobileFieldNotice>
    );
  return (
    <>
      <JudgedBattle
        mode="badge"
        runtime={runtime}
        init={{
          seed: battle.seed,
          challenger: battle.challengerParty,
          opponent: battle.npc.party,
          rules: LEAGUE_MATCH_RULES,
        }}
        opponent={{
          displayName: localizeGymName(battle.npc.displayName, runtime.locale),
          npcKey: battle.npc.npcKey,
        }}
        growthPlayer={session.store.getCurrentLocalPlayer()}
        // Not "badge N/8": the badge is only earned by winning this battle.
        matchLabel={copy.gymTitle(battle.badgeIndex)}
        ending={ending}
        submitFailed={Boolean(finished && error)}
        onFinished={end => {
          const result = createBadgeResult(session.storage.getEnvelope(), battle, end);
          const next = { result, kept: keepBadgeResult(result) };
          setFinished(next);
          void submit(next);
        }}
        onAbort={onBack}
      />
      {/* Covers the finished battle, which goes on to its ending once a retry succeeds. */}
      {finished && error && (
        <LeagueMobileFieldNotice>
          <div className="space-y-4">
            <div role="alert">
              <p>{error}</p>
              {!refused && <p>{finished.kept ? copy.resultKept : copy.resultNotKept}</p>}
            </div>
            <div className="flex flex-wrap gap-3">
              {!refused && (
                <Button variant="primary" onClick={() => void submit(finished)}>
                  {copy.resubmit}
                </Button>
              )}
              <Button onClick={onBack}>
                {!refused && finished.kept ? copy.submitLater : copy.back}
              </Button>
            </div>
          </div>
        </LeagueMobileFieldNotice>
      )}
    </>
  );
}
