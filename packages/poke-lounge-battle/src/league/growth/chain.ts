import {
  isSupportedKnownMoveEvolution,
  LEVEL_UP_EVOLUTION_METHOD,
} from "../../adventure/battle/pokemon-evolution";
import type { LeagueGrowthData } from "./data";

/**
 * The species a Pokémon passed through, or null when it cannot have become `toSpecies` by `level`.
 *
 * A known-move evolution needs a tutor lesson of that move: no Pokémon in the league starts with,
 * is caught with or levels into Ancient Power as Piloswine. The lesson counts even if the move was
 * forgotten since. It also needs a level gained as Piloswine, because one battle evolves a Pokémon
 * only once (level-up-progression.ts).
 */
export function levelUpEvolutionChain(
  data: LeagueGrowthData,
  from: { speciesId: number; level: number },
  toSpecies: number,
  level: number,
  lessonMoveIds: readonly number[],
): number[] | null {
  const queue = [{ path: [from.speciesId], threshold: 0, earliestLevel: from.level }];
  let best: { path: number[]; threshold: number } | undefined;
  while (queue.length) {
    const current = queue.shift()!;
    const species = current.path[current.path.length - 1]!;
    if (species === toSpecies && (!best || current.threshold < best.threshold)) best = current;
    if (current.path.length > 3) continue;
    for (const evolution of data.species[species]?.evolutions ?? []) {
      if (current.path.includes(evolution.targetSpeciesId)) continue;
      const path = [...current.path, evolution.targetSpeciesId];
      const nextLevel = current.earliestLevel + 1;
      if (isSupportedKnownMoveEvolution(species, evolution)) {
        if (nextLevel > level || !lessonMoveIds.includes(evolution.parameter)) continue;
        queue.push({ path, threshold: current.threshold, earliestLevel: nextLevel });
      } else if (evolution.method === LEVEL_UP_EVOLUTION_METHOD && evolution.parameter <= level) {
        queue.push({
          path,
          threshold: Math.max(current.threshold, evolution.parameter),
          earliestLevel: Math.max(nextLevel, evolution.parameter),
        });
      }
    }
  }
  return best?.path ?? null;
}
