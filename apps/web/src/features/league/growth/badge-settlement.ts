import { measureLeagueMatch } from "@poke-lounge/battle/league/match";
import {
  getRuntimeGrowthExperienceTable,
  getRuntimePokemonData,
  getRuntimePokemonSpeciesGrowthRate,
} from "@poke-lounge/battle/adventure/data/game-data-json";
import { applyExperienceGain } from "@poke-lounge/battle/adventure/battle/experience";
import { planLevelUpPlayerProgression } from "@poke-lounge/battle/adventure/battle/level-up-progression";
import {
  getPokemonIdentityKey,
  healLocalPlayer,
} from "@/features/poke-lounge/domain/player/player-helpers";
import {
  BATTLE_END_CONFIRM_MESSAGE,
  formatWildVictoryRewardMessage,
} from "@poke-lounge/battle/adventure/battle/battle-logic";
import { createBlackoutMessages } from "@poke-lounge/battle/adventure/battle/battle-texts";
import { formatLevelUpMessage } from "@poke-lounge/battle/adventure/battle/wild-reward";
import { formatRomEvolutionStartMessage } from "@poke-lounge/battle/adventure/battle/evolution-presentation";
import { formatLearnedMoveMessage } from "@poke-lounge/battle/adventure/battle/level-up-moves";
import type { PlayerPokemon } from "@/features/poke-lounge/contracts/game-state";
import type { LeagueApiError } from "../api/core";
import type { BadgeBattleView, submitLeagueBadge } from "../api/growth";
import type {
  LeagueBattleEnding,
  LeagueBattleEndingStep,
  LeagueGrowthScreenProps,
  LeagueJudgedBattleProps,
} from "../contract";
import {
  fieldPartyState,
  isBadgeResultApplied,
  markBadgeResultApplied,
  type BadgeResult,
} from "./badge-result";
import type { GrowthCopy } from "./copy";
import type { GrowthSession } from "./growth-session";
import { gymExperienceBySlot } from "./gym-experience";
import type { LeagueSaveEnvelope } from "./league-save";
import { createLeagueStoredPokemon } from "./stored-pokemon";

/** Everything the growth needs, so it can still be applied after a reload. */
export function createBadgeResult(
  save: LeagueSaveEnvelope,
  battle: BadgeBattleView,
  { progress, leadSlot }: Parameters<LeagueJudgedBattleProps["onFinished"]>[0],
): BadgeResult {
  const local = measureLeagueMatch(progress);
  const end = progress.frame.parties[0];
  const gainBySlot = gymExperienceBySlot(progress, save.league.growth.expMultiplierPermille);
  const party = save.game.playersById[save.game.currentPlayerId]?.party ?? [];
  return {
    version: 1,
    userId: save.userId,
    runId: save.runId,
    battleId: battle.battleId,
    finishedAtMs: Date.now(),
    submission: {
      contractVersion: 1,
      engineVersion: battle.engineVersion,
      leadSlot,
      startHash: battle.carryHash,
      inputs: [...progress.inputs],
      client: {
        winner: local.status === "won" ? 0 : local.status === "lost" ? 1 : null,
        turns: local.turns,
        endHash: local.endHash,
      },
    },
    fieldParty: fieldPartyState(save),
    members: party.flatMap(({ slotIndex, pokemon }) => {
      const final = end.members.find(m => m.slotIndex === slotIndex);
      const monId = pokemon && save.league.monIds[getPokemonIdentityKey(pokemon) ?? ""];
      if (!final || !monId) return [];
      return [
        {
          slotIndex,
          monId,
          gainedExperience: gainBySlot.get(slotIndex) ?? 0,
          currentHp: final.currentHp ?? 0,
          status: final.status ?? "normal",
          statusTurns: final.statusTurns,
          moves: final.moves.map(({ moveId, pp }) => ({ moveId, pp })),
        },
      ];
    }),
  };
}

/**
 * Applies a judged battle to the save, a loss as well as a win. The growth and the battle ID that
 * marks it as applied are one write, so a reload, another tab or a repeated submission cannot
 * apply the same battle twice. Returns null when it was applied before.
 */
export function applyBadgeResult(
  session: GrowthSession,
  result: BadgeResult,
  response: Awaited<ReturnType<typeof submitLeagueBadge>>,
  runtime: LeagueGrowthScreenProps["runtime"],
  // A result applied on return has no battle scene to end.
  resultMessages: Record<typeof response.status, string> = { won: "", lost: "", draw: "" },
): Omit<LeagueBattleEnding, "onDone"> | null {
  const save = session.storage.getEnvelope();
  if (isBadgeResultApplied(save, result.battleId)) return null;
  const won = response.status === "won";
  // A stored response can be older than a badge won since then on another device.
  const badges = Math.max(save.league.badges, response.run.badges);
  const player = session.store.getCurrentLocalPlayer();
  // HP and PP describe the end of the battle; a party used since then keeps its own.
  const untouched = fieldPartyState(save) === result.fieldParty;
  const rewards: LeagueBattleEndingStep[] = [];
  const progressions: LeagueBattleEndingStep[] = [];
  const pending = player.deferredMoveLearnings?.slice() ?? [];
  const grow = (pokemon: PlayerPokemon, slotIndex: number): PlayerPokemon => {
    const monId = save.league.monIds[getPokemonIdentityKey(pokemon) ?? ""];
    const final = result.members.find(member => member.monId === monId);
    if (!final) return pokemon;
    const growthRate =
      pokemon.growthRate ?? getRuntimePokemonSpeciesGrowthRate(pokemon.speciesId) ?? 0;
    // Level 100 gains nothing, yet it counted when the experience was divided.
    const gainedExperience = pokemon.level >= 100 ? 0 : final.gainedExperience;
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
      ...(untouched && {
        currentHp: final.currentHp,
        status: final.status,
        statusTurns: final.statusTurns,
        moves: pokemon.moves?.map(move => ({
          ...move,
          pp: Math.min(move.maxPp, final.moves.find(m => m.moveId === move.id)?.pp ?? move.pp),
        })),
      }),
    };
    // The planned Pokémon has already evolved; the steps returned below only present that.
    const planned = planLevelUpPlayerProgression({
      pokemon: after,
      pokemonData: getRuntimePokemonData(),
      previousLevel: pokemon.level,
      evolves: won,
    });
    const createStoredPokemon = (pokemon: PlayerPokemon) =>
      createLeagueStoredPokemon(pokemon, runtime.runtimeAssets);
    if (gainedExperience > 0)
      rewards.push({
        text: formatWildVictoryRewardMessage(pokemon.name, gainedExperience),
        growth: { slotIndex },
      });
    if (gain.levelsGained > 0)
      rewards.push({
        text: formatLevelUpMessage(pokemon.name, gain.level),
        // An evolution follows later, so this is the old form at its new level.
        growth: {
          slotIndex,
          level: { value: gain.level, maxHp: createStoredPokemon(after).maxHp },
        },
      });
    const forms = planned.evolved ? [pokemon, planned.pokemon] : [pokemon];
    const learned = planned.pokemon.moves?.filter(
      move => !pokemon.moves?.some(known => known.id === move.id),
    );
    for (const text of planned.messages) {
      const learner = forms.find(form =>
        learned?.some(move => text === formatLearnedMoveMessage(form.name, move.name)),
      );
      const move =
        learner &&
        learned?.find(move => text === formatLearnedMoveMessage(learner.name, move.name));
      progressions.push({
        text,
        learnedMove: move && {
          pokemonName: learner.name,
          newMoveId: move.id,
          newMoveName: move.name,
          newMoveMaxPp: move.maxPp,
        },
        evolution:
          planned.evolved && text === formatRomEvolutionStartMessage(pokemon.name)
            ? {
                slotIndex,
                fromSpeciesId: pokemon.speciesId,
                toSpeciesId: planned.pokemon.speciesId,
              }
            : undefined,
      });
    }
    const stats = createStoredPokemon(planned.pokemon);
    const currentHp =
      (after.currentHp ?? after.maxHp ?? 0) === 0
        ? 0
        : Math.min(
            stats.maxHp,
            Math.max(
              1,
              (planned.pokemon.currentHp ?? planned.pokemon.maxHp ?? 0) +
                stats.maxHp -
                (planned.pokemon.maxHp ?? stats.maxHp),
            ),
          );
    // Moves can only be replaced in the party; a boxed Pokémon keeps the four it knows.
    if (slotIndex >= 0)
      for (const move of planned.pendingMoveReplacements)
        pending.push({ pokemonKey: getPokemonIdentityKey(pokemon)!, move });
    return {
      ...planned.pokemon,
      maxHp: stats.maxHp,
      currentHp,
      attack: stats.attack,
      defense: stats.defense,
      speed: stats.speed,
    };
  };
  const grownPlayer = {
    ...player,
    party: player.party.map(slot =>
      slot.pokemon ? { ...slot, pokemon: grow(slot.pokemon, slot.slotIndex) } : slot,
    ),
    // A fighter may have been boxed before a late result arrived. The steps made here, without a
    // party slot, are never shown: only results applied after leaving the battle meet a boxed one.
    pokemonBox: player.pokemonBox.map(pokemon => grow(pokemon, -1)),
    deferredMoveLearnings: pending,
  };
  // A loss heals the party after its growth, in the same write.
  const nextPlayer = won ? grownPlayer : healLocalPlayer(grownPlayer);
  session.storage.commit(next => {
    next.game.playersById[player.playerId] = nextPlayer;
    next.league.badges = badges;
    markBadgeResultApplied(next, result, won);
  });
  // The field reads the player back, so the result stays one write and one revision.
  session.store.reloadLocalPlayersFromStorage();
  // As in a wild battle, a move to replace opens its own screen instead of the closing message.
  const closing =
    pending.length > 0 ? [] : [{ text: BATTLE_END_CONFIRM_MESSAGE, outcome: response.status }];
  const messages = (texts: string[]) => texts.map(text => ({ text }));
  // A battle drawn at the turn limit leaves Pokémon standing.
  const blackedOut = !won && result.members.every(member => member.currentHp === 0);
  return {
    won,
    // Before healing: Pokémon that fainted must not stand up again under the result messages.
    player: grownPlayer,
    steps: won
      ? [...rewards, ...messages([resultMessages.won]), ...progressions, ...closing]
      : [
          // The original gives experience and moves during the battle, before the loss is told.
          ...rewards,
          ...progressions,
          ...messages(
            blackedOut
              ? createBlackoutMessages(player.displayName)
              : [resultMessages[response.status]],
          ),
          ...closing,
        ],
  };
}
/**
 * After a server update the battle must be fought again. This page may still run the old engine, so
 * the player is told to refresh first; for a result recovered after a reload that does no harm.
 */
export function refusedMessage({ code }: LeagueApiError, copy: GrowthCopy): string {
  return code === "LEAGUE_ENGINE_RETIRED" || code === "LEAGUE_ENGINE_VERSION_MISMATCH"
    ? copy.retired
    : copy.resultRefused;
}
