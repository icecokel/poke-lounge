import { normalizePokemonEvolutionTable, type PokemonEvolutionTable } from "./pokemon-evolution";
import type { RomPersonalRecordCollection } from "./wild-battle-factory";

const evolutionTableByData = new WeakMap<object, PokemonEvolutionTable>();

/** The loaded Pokémon data never changes, so its evolution table is derived once. */
export function getEvolutionTable(data: RomPersonalRecordCollection): PokemonEvolutionTable {
  let table = evolutionTableByData.get(data);
  if (!table) {
    table = normalizePokemonEvolutionTable(data);
    evolutionTableByData.set(data, table);
  }
  return table;
}
