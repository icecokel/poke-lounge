"use client";
import { useEffect, useRef, useState } from "react";
import {
  LEAGUE_MATCH_RULES,
  startLeagueMatch,
  applyPlayerInput,
  measureLeagueMatch,
  type LeagueMatchProgress,
} from "@poke-lounge/battle/league/match";
import { leagueTrainerExperience } from "@poke-lounge/battle/league/growth/experience";
import {
  getRuntimeGrowthExperienceTable,
  getRuntimePokemonSpeciesGrowthRate,
} from "@poke-lounge/battle/adventure/data/game-data-json";
import {
  localizeMoveName,
  localizePokemonName,
} from "@/components/poke-lounge/runtime/game/i18n/runtime-game-localization";
import { applyExperienceGain } from "@poke-lounge/battle/adventure/battle/experience";
import { planLevelUpPlayerProgression } from "@poke-lounge/battle/adventure/battle/level-up-progression";
import {
  createStoredBattlePokemon,
  type RomPersonalRecordCollection,
  type RomRefinedMoveCollection,
} from "@poke-lounge/battle/adventure/battle/wild-battle-factory";
import { getPokemonIdentityKey } from "@/features/poke-lounge/domain/player/player-helpers";
import { getRuntimePokemonData } from "@poke-lounge/battle/adventure/data/game-data-json";
import {
  BATTLE_END_CONFIRM_MESSAGE,
  formatWildVictoryRewardMessage,
} from "@poke-lounge/battle/adventure/battle/battle-logic";
import { applyPlayerLevelUpEvolution } from "@poke-lounge/battle/adventure/battle/pokemon-evolution";
import { formatRomEvolutionStartMessage } from "@poke-lounge/battle/adventure/battle/evolution-presentation";
import { formatLearnedMoveMessage } from "@poke-lounge/battle/adventure/battle/level-up-moves";
import { withSubjectParticle, withTopicParticle } from "@poke-lounge/battle/battle-message-text";
import { getPokeLoungeCopy } from "@/components/poke-lounge/poke-lounge-copy";
import { MobileTaskScreen } from "@/components/poke-lounge/mobile/mobile-task-screen";
import { MoveLearningPanel } from "@/components/poke-lounge/runtime/game/ui/move-learning-panel";
import { LeagueApiError, withLeagueRetry } from "../api/core";
import { localizeGymName } from "./gym-name";
import {
  startLeagueBadge,
  submitLeagueBadge,
  type BadgeBattleView,
  type BadgeSubmission,
} from "../api/growth";
import type {
  LeagueBattleVictory,
  LeagueBattleVictoryStep,
  LeagueGrowthScreenProps,
  LeagueJudgedBattleProps,
  LeagueLocale,
} from "../contract";
import { buildLeaguePartyClaim } from "./claim";
import type { GrowthSession } from "./league-growth-screen";
import type { GrowthCopy } from "./copy";
import { LeagueMobileFieldNotice } from "./mobile-field-shell";
import { resolveLeadPartySlot } from "./lead-slot";

function applyBadgeGrowth(
  session: GrowthSession,
  progress: LeagueMatchProgress,
  participants: number[],
  won: boolean,
  runtime: LeagueGrowthScreenProps["runtime"],
): LeagueBattleVictoryStep[] {
  const player = session.store.getCurrentLocalPlayer();
  if (!won) {
    session.store.healCurrentParty();
    return [];
  }
  const rewards: LeagueBattleVictoryStep[] = [];
  const progressions: LeagueBattleVictoryStep[] = [];
  const perOpponent = new Map<number, Set<number>>();
  function seen(opponent: number, slot: number) {
    let set = perOpponent.get(opponent);
    if (!set) {
      set = new Set();
      perOpponent.set(opponent, set);
    }
    set.add(slot);
  }
  let replay = startLeagueMatch(progress.init);
  seen(replay.frame.parties[1].activeSlotIndex, replay.frame.parties[0].activeSlotIndex);
  for (const input of progress.inputs) {
    replay = applyPlayerInput(replay, input);
    for (const step of replay.steps) seen(step.opponentSlotIndex, step.playerSlotIndex);
    seen(replay.frame.parties[1].activeSlotIndex, replay.frame.parties[0].activeSlotIndex);
  }
  const end = progress.frame.parties[0];
  const raw = getRuntimePokemonData() as {
    species?: Record<string, { baseExpYield: number }>;
  } | null;
  const gainBySlot = new Map<number, number>();
  for (const opponent of progress.frame.parties[1].members.filter(m => (m.currentHp ?? 0) === 0)) {
    const eligible = [...(perOpponent.get(opponent.slotIndex) ?? new Set(participants))].filter(
      slot => end.members.some(m => m.slotIndex === slot && (m.currentHp ?? 0) > 0),
    );
    const gained = leagueTrainerExperience(
      raw?.species?.[opponent.speciesId]?.baseExpYield ?? 0,
      opponent.level,
      session.storage.getEnvelope().league.growth.expMultiplierPermille,
      eligible.length,
    );
    for (const slot of eligible) gainBySlot.set(slot, (gainBySlot.get(slot) ?? 0) + gained);
  }
  const pending = player.deferredMoveLearnings?.slice() ?? [];
  const party = player.party.map(slot => {
    const pokemon = slot.pokemon;
    const final = end.members.find(m => m.slotIndex === slot.slotIndex);
    if (!pokemon || !final) return slot;
    const growthRate =
      pokemon.growthRate ?? getRuntimePokemonSpeciesGrowthRate(pokemon.speciesId) ?? 0;
    const gainedExperience = gainBySlot.get(slot.slotIndex) ?? 0;
    const gain = applyExperienceGain({
      currentExperience: pokemon.experience ?? 0,
      currentLevel: pokemon.level,
      growthRate,
      gainedExperience,
    });
    if (gain.level === 100)
      gain.experience = getRuntimeGrowthExperienceTable(growthRate)[100] ?? gain.experience;
    const after = {
      ...pokemon,
      ...gain,
      currentHp: final.currentHp,
      status: final.status ?? "normal",
      statusTurns: final.statusTurns,
      moves: pokemon.moves?.map(move => ({
        ...move,
        pp: final.moves.find(m => m.moveId === move.id)?.pp ?? move.pp,
      })),
    };
    const result = planLevelUpPlayerProgression({
      pokemon: after,
      pokemonData: getRuntimePokemonData(),
      previousLevel: pokemon.level,
    });
    if (gainedExperience > 0)
      rewards.push({ text: formatWildVictoryRewardMessage(pokemon.name, gainedExperience) });
    if (gain.levelsGained > 0)
      rewards.push({
        text: `${withTopicParticle(pokemon.name)} Lv.${withSubjectParticle(gain.level)} 되었다!`,
      });
    // One win can pass several evolution levels; each form gets its own scene.
    const forms = [pokemon];
    for (let level = pokemon.level + 1; level <= gain.level; level++) {
      for (;;) {
        const next = applyPlayerLevelUpEvolution({
          pokemon: forms.at(-1)!,
          previousLevel: level - 1,
          currentLevel: level,
          pokemonData: getRuntimePokemonData(),
        });
        if (!next.evolved) break;
        forms.push(next.pokemon);
      }
    }
    const learned = result.pokemon.moves?.filter(
      move => !pokemon.moves?.some(known => known.id === move.id),
    );
    for (const text of result.messages) {
      const learner = forms.find(form =>
        learned?.some(move => text === formatLearnedMoveMessage(form.name, move.name)),
      );
      const move =
        learner &&
        learned?.find(move => text === formatLearnedMoveMessage(learner.name, move.name));
      const form = forms.findIndex(form => text === formatRomEvolutionStartMessage(form.name));
      const evolved = form < 0 ? undefined : forms[form + 1];
      progressions.push({
        text,
        learnedMove: move && {
          pokemonName: learner.name,
          newMoveId: move.id,
          newMoveName: move.name,
          newMoveMaxPp: move.maxPp,
        },
        evolution: evolved && {
          slotIndex: slot.slotIndex,
          fromSpeciesId: forms[form]!.speciesId,
          toSpeciesId: evolved.speciesId,
        },
      });
    }
    const stats = createStoredBattlePokemon({
      pokemon: result.pokemon,
      personalRecords: runtime.runtimeAssets.json.get(
        "romPersonalData",
      ) as RomPersonalRecordCollection,
      moveRecords: runtime.runtimeAssets.json.get(
        "romRefinedBattleRecords",
      ) as RomRefinedMoveCollection,
    });
    const currentHp =
      (final.currentHp ?? 0) === 0
        ? 0
        : Math.min(
            stats.maxHp,
            Math.max(
              1,
              (result.pokemon.currentHp ?? 0) + stats.maxHp - (result.pokemon.maxHp ?? stats.maxHp),
            ),
          );
    for (const move of result.pendingMoveReplacements)
      pending.push({ pokemonKey: getPokemonIdentityKey(pokemon)!, move });
    return {
      ...slot,
      pokemon: {
        ...result.pokemon,
        maxHp: stats.maxHp,
        currentHp,
        attack: stats.attack,
        defense: stats.defense,
        speed: stats.speed,
      },
    };
  });
  session.store.upsertLocalPlayer({
    ...player,
    party,
    activePartySlotIndex: end.activeSlotIndex,
    deferredMoveLearnings: pending,
  });
  // As in a wild battle, a move to replace opens its own screen instead of the closing message.
  const closing = pending.length > 0 ? [] : [{ text: BATTLE_END_CONFIRM_MESSAGE }];
  return [...rewards, { text: "승리했다!" }, ...progressions, ...closing];
}
export function BadgeFlow({
  session,
  runtime,
  JudgedBattle,
  copy,
  onDone,
  onBack,
  onRunClosed,
}: {
  session: GrowthSession;
  runtime: LeagueGrowthScreenProps["runtime"];
  JudgedBattle: LeagueGrowthScreenProps["JudgedBattle"];
  copy: GrowthCopy;
  onDone(message: string): void;
  onBack(): void;
  onRunClosed(): void;
}) {
  const requestKey = useRef(crypto.randomUUID());
  const [battle, setBattle] = useState<BadgeBattleView | null>(null);
  const [error, setError] = useState("");
  const [finished, setFinished] = useState<
    Parameters<LeagueJudgedBattleProps["onFinished"]>[0] | null
  >(null);
  const [attempt, setAttempt] = useState(0);
  const [retired, setRetired] = useState(false);
  const [victory, setVictory] = useState<LeagueBattleVictory>();
  const applied = useRef(false);
  const submitting = useRef(false);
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
        if (!cancelled) setBattle(result);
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
  async function submit(result: NonNullable<typeof finished>) {
    if (!battle || submitting.current || applied.current) return;
    submitting.current = true;
    setError("");
    const local = measureLeagueMatch(result.progress);
    const body: BadgeSubmission = {
      contractVersion: 1,
      engineVersion: battle.engineVersion,
      leadSlot: result.leadSlot,
      startHash: battle.carryHash,
      inputs: [...result.progress.inputs],
      client: {
        winner: local.status === "won" ? 0 : local.status === "lost" ? 1 : null,
        turns: local.turns,
        endHash: local.endHash,
      },
    };
    try {
      const response = await withLeagueRetry(() => submitLeagueBadge(battle.battleId, body));
      if (applied.current) return;
      applied.current = true;
      const steps = applyBadgeGrowth(
        session,
        result.progress,
        result.participants,
        response.status === "won",
        runtime,
      );
      session.storage.updateLeague(l => {
        l.badges = response.run.badges;
      });
      // Keeps this render's onDone: it compares the badge count from before the battle.
      const done = () =>
        onDone(
          `${response.status !== local.status || response.measure.endHash !== local.endHash ? copy.serverResult + " · " : ""}${response.status === "won" ? copy.victory : copy.defeat}`,
        );
      if (steps.length > 0)
        setVictory({ player: session.store.getCurrentLocalPlayer(), steps, onDone: done });
      else done();
    } catch (error) {
      if (error instanceof LeagueApiError && error.code === "LEAGUE_RUN_NOT_ACTIVE") onRunClosed();
      else if (
        error instanceof LeagueApiError &&
        (error.code === "LEAGUE_ENGINE_RETIRED" || error.code === "LEAGUE_ENGINE_VERSION_MISMATCH")
      ) {
        setRetired(true);
        setError(copy.retired);
      } else setError(copy.error);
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
        victory={victory}
        onFinished={result => {
          setFinished(result);
          void submit(result);
        }}
        onAbort={onBack}
      />
      {/* Covers the finished battle, which goes on to its victory scene once a retry succeeds. */}
      {finished && error && (
        <LeagueMobileFieldNotice>
          <div className="space-y-4">
            <p role="alert">{error}</p>
            {!retired && (
              <button className="rounded border px-4 py-2" onClick={() => void submit(finished)}>
                {copy.submitLater}
              </button>
            )}
            <button className="ml-3 rounded border px-4 py-2" onClick={onBack}>
              {copy.back}
            </button>
          </div>
        </LeagueMobileFieldNotice>
      )}
    </>
  );
}

/** Offers a move left unchosen by a badge or interrupted wild battle, on the wild battle's screen. */
export function BadgeMoveLearning({
  session,
  locale,
}: {
  session: GrowthSession;
  locale: LeagueLocale;
}) {
  const [chosen, setChosen] = useState<number | null>(null);
  const player = session.store.getCurrentLocalPlayer();
  const learning = player.deferredMoveLearnings?.[0];
  if (!learning) return null;
  const pokemon = [
    ...player.party.flatMap(s => (s.pokemon ? [s.pokemon] : [])),
    ...player.pokemonBox,
  ].find(p => getPokemonIdentityKey(p) === learning.pokemonKey);
  const copy = getPokeLoungeCopy(locale);
  const resolve = (index: number | null) => {
    setChosen(null);
    session.store.resolveDeferredMoveLearning(learning, index);
  };
  return (
    <MobileTaskScreen
      title={copy.game.moveReplacementTitle}
      name="battle-move-replacement"
      backLabel={copy.mobile.back}
    >
      <MoveLearningPanel
        key={`${learning.pokemonKey}:${learning.move.id}`}
        copy={copy}
        className="h-full"
        pending={{
          pokemonName: localizePokemonName(pokemon?.name ?? "", locale),
          newMoveId: learning.move.id,
          newMoveName: localizeMoveName(learning.move.name, locale),
          newMoveMaxPp: learning.move.maxPp,
          confirmationIndex: chosen,
        }}
        moves={(pokemon?.moves ?? []).map((move, index) => ({
          ...move,
          index,
          name: localizeMoveName(move.name, locale),
        }))}
        onSelect={setChosen}
        onConfirm={() => resolve(chosen)}
        onCancel={() => setChosen(null)}
        onSkip={() => resolve(null)}
      />
    </MobileTaskScreen>
  );
}
