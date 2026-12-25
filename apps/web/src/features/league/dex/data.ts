import {
  getRuntimeLevelUpMoveTable,
  getRuntimePokemonData,
  getRuntimePokemonMoveDetails,
  getRuntimePokemonSpeciesSummary,
} from "@/components/poke-lounge/runtime/game/data/game-data-json";
import { DEX_TOTAL } from "../api/dex";

/** What the ROM species record carries beyond the runtime summary. */
interface RawSpecies {
  types?: { ids?: unknown; names?: unknown };
  eggCycles?: unknown;
  abilities?: { primary?: unknown; secondary?: unknown };
  evolutions?: unknown;
}
export interface DexEvolution {
  method: number;
  parameter: number;
  targetSpeciesId: number;
}
export interface DexSpecies {
  id: number;
  name: string;
  types: { id: number; name: string }[];
  baseStats: [hp: number, atk: number, def: number, spa: number, spd: number, spe: number];
  catchRate: number;
  genderRatio: number;
  growthRate: number;
  eggCycles: number | null;
  abilityIds: number[];
}
export interface DexMove {
  level: number;
  moveId: number;
  typeId: number | null;
  typeName: string | null;
}

function rawSpecies(id: number): RawSpecies | null {
  const data = getRuntimePokemonData() as { species?: Record<string, unknown> } | null;
  const record = data?.species?.[String(id)];
  return record && typeof record === "object" ? (record as RawSpecies) : null;
}
const isId = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0;

export function getDexSpecies(id: number): DexSpecies | null {
  const summary = getRuntimePokemonSpeciesSummary(id);
  if (!summary) return null;
  const raw = rawSpecies(id);
  const names = Array.isArray(raw?.types?.names) ? (raw.types.names as unknown[]) : [];
  const seenTypes = new Set<number>();
  const types = summary.typeIds.flatMap((typeId, index) => {
    if (seenTypes.has(typeId)) return [];
    seenTypes.add(typeId);
    const name = names[index];
    return typeof name === "string" ? [{ id: typeId, name }] : [];
  });
  const { hp, attack, defense, specialAttack, specialDefense, speed } = summary.baseStats;
  const abilityIds = [raw?.abilities?.primary, raw?.abilities?.secondary].filter(isId);
  return {
    id,
    name: summary.name,
    types,
    baseStats: [hp, attack, defense, specialAttack, specialDefense, speed],
    catchRate: summary.catchRate,
    genderRatio: summary.genderRatio,
    growthRate: summary.growthRate,
    eggCycles: Number.isInteger(raw?.eggCycles) ? (raw!.eggCycles as number) : null,
    abilityIds: [...new Set(abilityIds)],
  };
}

function evolutionsOf(id: number): DexEvolution[] {
  const list = rawSpecies(id)?.evolutions;
  if (!Array.isArray(list)) return [];
  return list.filter(
    (item): item is DexEvolution =>
      !!item &&
      typeof item === "object" &&
      Number.isInteger(item.method) &&
      Number.isInteger(item.parameter) &&
      Number.isInteger(item.targetSpeciesId) &&
      item.targetSpeciesId >= 1 &&
      item.targetSpeciesId <= DEX_TOTAL,
  );
}

let parents: Map<number, number> | null = null;
function parentOf(id: number) {
  if (!parents) {
    const next = new Map<number, number>();
    for (let source = 1; source <= DEX_TOTAL; source++)
      for (const evolution of evolutionsOf(source))
        if (!next.has(evolution.targetSpeciesId)) next.set(evolution.targetSpeciesId, source);
    // Built only once the data is loaded; an empty map would hide every evolution line.
    if (getRuntimePokemonData()) parents = next;
    return next.get(id);
  }
  return parents.get(id);
}

/** One member of an evolution line with how it was reached from its parent. */
export interface DexEvolutionNode {
  speciesId: number;
  via: DexEvolution | null;
  children: DexEvolutionNode[];
}

/** The whole family, from its first stage, built from the forward-only evolution records. */
export function getDexEvolutionTree(id: number): DexEvolutionNode {
  let root = id;
  const visited = new Set([root]);
  for (let parent = parentOf(root); parent !== undefined; parent = parentOf(root)) {
    if (visited.has(parent)) break;
    visited.add(parent);
    root = parent;
  }
  const seen = new Set<number>();
  const build = (speciesId: number, via: DexEvolution | null): DexEvolutionNode => {
    seen.add(speciesId);
    const children: DexEvolutionNode[] = [];
    for (const evolution of evolutionsOf(speciesId)) {
      if (seen.has(evolution.targetSpeciesId)) continue;
      children.push(build(evolution.targetSpeciesId, evolution));
    }
    return { speciesId, via, children };
  };
  return build(root, null);
}

/** Level written for evolutions whose parameter is a level (Gen 4 method numbers). */
export function evolutionLevel(evolution: DexEvolution | null): number | null {
  if (!evolution) return null;
  return [4, 8, 9, 10, 11, 12, 13, 14, 22, 23].includes(evolution.method) && evolution.parameter > 0
    ? evolution.parameter
    : null;
}

export function getDexLevelUpMoves(id: number): DexMove[] {
  const rows = getRuntimeLevelUpMoveTable()[id] ?? [];
  return rows.map(({ level, moveId }) => {
    const details = getRuntimePokemonMoveDetails(moveId);
    return {
      level,
      moveId,
      typeId: details?.typeId ?? null,
      typeName: details?.typeName ?? null,
    };
  });
}
