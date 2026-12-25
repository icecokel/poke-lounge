import { withDirectionParticle, withTopicParticle } from "../../battle-message-text";
import { syncActivePartyPokemon } from "./battle-party";
import type { BattleParticipant, BattlePokemon, BattleScreenState } from "./battle-types";
import {
  applyExperienceGain,
  calculateWildBattleExpGain,
  getExperienceForLevel,
} from "./experience";
import { calculateGen4BattleStats } from "./gen4-pokemon-stats";

/** Commit only the reward already computed for a finished victory, without advancing combat. */
export function materializeResolvedWildBattleReward(state: BattleScreenState): BattleScreenState {
  const reward = state.pendingExperienceReward;
  if (
    state.battleKind !== "wild" ||
    state.result?.reason !== "faint" ||
    state.result.winnerPlayerId !== state.player.playerId ||
    !reward
  )
    return state;
  return {
    ...state,
    player: syncActivePartyPokemon(
      { ...state.player, party: reward.party ?? state.player.party },
      reward.pokemon,
    ),
    // Combat HP frames must not override level-up or evolution gains.
    messageHpSnapshots: undefined,
    pendingExperienceReward: null,
  };
}

export function planWildVictoryReward(
  state: BattleScreenState,
  player: BattleParticipant,
  defeated: BattlePokemon,
) {
  const multiplier = state.experienceMultiplier ?? 1;
  const share = state.partyExperienceRatio ?? (state.sharePartyExperience ? 1 : 0);
  const activeSlot = player.activePartySlotIndex;
  const participants = new Set([activeSlot, ...(state.participatedPartySlots ?? [])]);
  const recipients = player.party.filter(
    slot =>
      slot.pokemon && slot.pokemon.currentHp > 0 && (share > 0 || participants.has(slot.slotIndex)),
  );
  const gains = recipients.map(slot => {
    const ratio =
      share === 0
        ? multiplier / recipients.length
        : slot.slotIndex === activeSlot
          ? multiplier
          : share * multiplier;
    return {
      slotIndex: slot.slotIndex,
      ...applyWildVictoryExperience(slot.pokemon!, defeated, ratio),
    };
  });
  const active = gains.find(gain => gain.slotIndex === activeSlot);
  const others = gains.filter(gain => gain.slotIndex !== activeSlot);
  const party = player.party.map(slot => {
    const gain = gains.find(candidate => candidate.slotIndex === slot.slotIndex);
    return gain ? { ...slot, pokemon: gain.pokemon } : slot;
  });

  // Only describe a team-wide award when every occupied slot received it.
  const messages: string[] = [];
  if (
    share > 0 &&
    active &&
    others.length &&
    gains.length === player.party.filter(slot => slot.pokemon).length
  ) {
    messages.push(
      share === 1
        ? `팀 전원이 각각 ${active.experienceGained} 경험치를 얻었다!`
        : `${active.pokemon.name}: ${active.experienceGained} 경험치 · 나머지 팀원: 각각 ${others[0]!.experienceGained} 경험치를 얻었다!`,
    );
    for (const gain of [active, ...others]) {
      if (gain.levelsGained > 0)
        messages.push(formatLevelUpMessage(gain.pokemon.name, gain.pokemon.level));
    }
  } else {
    for (const gain of active ? [active, ...others] : others) {
      messages.push(formatWildVictoryRewardMessage(gain.pokemon.name, gain.experienceGained));
      if (gain.levelsGained > 0)
        messages.push(formatLevelUpMessage(gain.pokemon.name, gain.pokemon.level));
    }
  }
  return {
    messages,
    pending: messages.length
      ? { message: messages[0]!, pokemon: active?.pokemon ?? player.pokemon, party }
      : null,
    activeGain: {
      experienceGained: active?.experienceGained ?? 0,
      levelsGained: active?.levelsGained ?? 0,
    },
  };
}

export function formatLevelUpMessage(pokemonName: string, level: number): string {
  return `${withTopicParticle(pokemonName)} 레벨 ${withDirectionParticle(level)} 올랐다!`;
}

export function formatWildVictoryRewardMessage(
  pokemonName: string,
  experienceGained: number,
): string {
  const subject = withTopicParticle(pokemonName);
  const normalizedExperience = Math.max(0, Math.floor(experienceGained));
  return `${subject} ${normalizedExperience} 경험치를 얻었다!`;
}

/** Recognizes the message above for this Pokémon, whatever the amount. */
export function isWildVictoryRewardMessage(message: string, pokemonName: string): boolean {
  return (
    message.startsWith(`${withTopicParticle(pokemonName)} `) &&
    message.endsWith(" 경험치를 얻었다!")
  );
}

function applyWildVictoryExperience(
  playerPokemon: BattlePokemon,
  defeatedPokemon: BattlePokemon,
  ratio = 1,
): { pokemon: BattlePokemon; experienceGained: number; levelsGained: number } {
  const experienceGained = Math.floor(
    calculateWildBattleExpGain({
      baseExpYield: defeatedPokemon.baseExpYield,
      defeatedLevel: defeatedPokemon.level,
    }) * ratio,
  );
  const experienceResult = applyExperienceGain({
    currentExperience: playerPokemon.experience,
    currentLevel: playerPokemon.level,
    growthRate: playerPokemon.growthRate,
    gainedExperience: experienceGained,
  });
  // 레벨은 100에서 멈추므로 누적 경험치도 토너먼트 정산과 같이 Lv.100 기준치에서 멈춘다.
  const maximumExperience = getExperienceForLevel(100, playerPokemon.growthRate);
  const experience =
    maximumExperience > 0
      ? Math.min(experienceResult.experience, maximumExperience)
      : experienceResult.experience;

  if (experienceResult.level === playerPokemon.level) {
    return {
      pokemon: {
        ...playerPokemon,
        experience,
      },
      experienceGained,
      levelsGained: experienceResult.levelsGained,
    };
  }

  const nextStats = calculateGen4BattleStats(
    playerPokemon.baseStats,
    experienceResult.level,
    playerPokemon.individualValues,
    playerPokemon.effortValues,
    playerPokemon.natureId,
  );
  const maxHpIncrease = Math.max(0, nextStats.maxHp - playerPokemon.maxHp);

  return {
    pokemon: {
      ...playerPokemon,
      level: experienceResult.level,
      experience,
      maxHp: nextStats.maxHp,
      currentHp:
        playerPokemon.currentHp === 0
          ? 0
          : Math.min(nextStats.maxHp, playerPokemon.currentHp + maxHpIncrease),
      attack: nextStats.attack,
      defense: nextStats.defense,
      specialAttack: nextStats.specialAttack,
      specialDefense: nextStats.specialDefense,
      speed: nextStats.speed,
    },
    experienceGained,
    levelsGained: experienceResult.levelsGained,
  };
}
