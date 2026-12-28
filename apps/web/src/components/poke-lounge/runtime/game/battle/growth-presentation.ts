import {
  formatLevelUpMessage,
  isWildVictoryRewardMessage,
} from "@poke-lounge/battle/adventure/battle/wild-reward";
import type { BattlePokemon, BattleScreenState } from "./battle-types";

/** Rewards are already in the battle state, so the HP box keeps these until their messages. */
export interface HeldBattleGrowth {
  slotIndex: number;
  before: BattlePokemon;
  /**
   * Messages about party members of the same species that follow this Pokémon's own. The text
   * alone cannot tell them apart.
   */
  laterNamesakes: { experience: number; level: number };
}

/** Must run while `next` still queues every reward message. */
export function holdPlayerGrowth(
  previous: BattleScreenState,
  next: BattleScreenState,
  before: BattlePokemon,
): HeldBattleGrowth {
  const { activePartySlotIndex: slotIndex, party } = next.player;
  // Effort values can change HP before the wild reward applies its level gain.
  const grown = next.pendingExperienceReward?.pokemon ?? next.player.pokemon;
  // Wild rewards report the active Pokémon first, server battles go through the party in order.
  const earlier =
    next.battleKind === "wild" ? [] : party.filter(slot => slot.slotIndex < slotIndex);
  const earlierNamesakes = earlier.flatMap(({ slotIndex, pokemon }) => {
    const old = previous.player.party.find(slot => slot.slotIndex === slotIndex)?.pokemon;
    return old && pokemon?.name === grown.name && pokemon.experience !== old.experience
      ? [{ level: pokemon.level, leveledUp: pokemon.level > old.level }]
      : [];
  });
  const countAfterOwn = (total: number, earlier: number) => Math.max(0, total - earlier - 1);
  return {
    slotIndex,
    before,
    laterNamesakes: {
      experience: countAfterOwn(
        countExperienceMessages(next.messageQueue, grown.name),
        earlierNamesakes.length,
      ),
      level: countAfterOwn(
        countLevelMessages(next.messageQueue, grown),
        earlierNamesakes.filter(({ level, leveledUp }) => leveledUp && level === grown.level)
          .length,
      ),
    },
  };
}

/**
 * The Pokémon as the HP box shows it. The bar fills within the old level with the experience
 * message; the level, HP and the rest of the bar change with the level message. `messages` is the
 * queue from the message on screen, or null while rewards are pending or never reported.
 */
export function getShownGrowth(
  held: HeldBattleGrowth,
  grown: BattlePokemon,
  messages: readonly string[] | null,
): BattlePokemon {
  const { before, laterNamesakes } = held;
  const upcoming = messages?.slice(1);
  const experienceReported =
    upcoming !== undefined &&
    countExperienceMessages(upcoming, grown.name) <= laterNamesakes.experience;
  if (
    experienceReported &&
    (grown.level === before.level || countLevelMessages(upcoming, grown) <= laterNamesakes.level)
  )
    return grown;
  return {
    ...grown,
    level: before.level,
    maxHp: before.maxHp,
    // A reward raises both HP values by the same amount and never revives.
    currentHp:
      grown.currentHp > 0 ? Math.max(1, grown.currentHp - (grown.maxHp - before.maxHp)) : 0,
    experience: experienceReported ? grown.experience : before.experience,
  };
}

// Team-wide wild messages are left out on purpose: a wild state gains its reward only when the
// first reward message is on screen, so the bar has none to wait for.
function countExperienceMessages(messages: readonly string[], pokemonName: string): number {
  return messages.filter(text => isWildVictoryRewardMessage(text, pokemonName)).length;
}

function countLevelMessages(
  messages: readonly string[],
  { name, level }: Pick<BattlePokemon, "name" | "level">,
): number {
  const message = formatLevelUpMessage(name, level);
  return messages.filter(text => text === message).length;
}
