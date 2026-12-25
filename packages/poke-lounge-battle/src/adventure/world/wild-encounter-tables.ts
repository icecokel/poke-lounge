import { MAX_POKEMON_LEVEL, MIN_POKEMON_LEVEL, type WildEncounterSlot } from "./wild-encounters";
export const WILD_ENCOUNTER_TABLES_JSON_ASSET = [
  "wildEncounterTables",
  "/game-data/wild-encounter-tables.json",
] as const;

export interface WildEncounterTableData {
  version: 1 | 2;
  defaultTableId: string;
  tables: WildEncounterTable[];
}

/** How the player meets the table's Pokémon. A table without a method is for tall grass. */
export type WildEncounterMethod = "grass" | "fishing";

export interface WildEncounterTable {
  id: string;
  method: WildEncounterMethod;
  mapKeys: string[];
  areaIds?: string[];
  encounterRate?: number;
  slots: WildEncounterSlot[];
}

export interface WildEncounterConfig {
  encounterRate?: number;
  slots: ReadonlyArray<WildEncounterSlot>;
}

interface WildEncounterSpeciesRange {
  startNationalDexId: number;
  endNationalDexId: number;
}

interface EncounterPokemonRecord {
  speciesId: number;
  nationalDexId: number;
  name: string;
  catchRate: number;
}

export function selectWildEncounterConfig(
  data: unknown,
  mapKey: string,
  areaId?: string | null,
  pokemonData?: unknown,
  method: WildEncounterMethod = "grass",
): WildEncounterConfig | undefined {
  const table = selectWildEncounterTable(data, mapKey, areaId, pokemonData, method);

  return table
    ? {
        ...(table.encounterRate !== undefined ? { encounterRate: table.encounterRate } : {}),
        slots: table.slots,
      }
    : undefined;
}

function selectWildEncounterTable(
  data: unknown,
  mapKey: string,
  areaId?: string | null,
  pokemonData?: unknown,
  method: WildEncounterMethod = "grass",
): WildEncounterTable | undefined {
  const allTables = normalizeWildEncounterTableData(data, pokemonData);

  if (!allTables) {
    return undefined;
  }

  // Each method only ever draws from its own tables: water never yields grass Pokémon.
  const tableData = {
    ...allTables,
    tables: allTables.tables.filter(function filterItem(table) {
      return table.method === method;
    }),
  };

  const areaTable = areaId
    ? tableData.tables.find(function findItem(table) {
        return table.mapKeys.includes(mapKey) && table.areaIds?.includes(areaId);
      })
    : undefined;
  const mapTable = tableData.tables.find(function findItem(table) {
    return table.mapKeys.includes(mapKey) && !table.areaIds?.length;
  });
  const defaultTable = tableData.tables.find(function findItem(table) {
    return table.id === tableData.defaultTableId;
  });

  return areaTable ?? mapTable ?? defaultTable;
}

export function normalizeWildEncounterTableData(
  data: unknown,
  pokemonData?: unknown,
): WildEncounterTableData | null {
  if (!isRecord(data)) {
    return null;
  }

  const version = data.version;

  if ((version !== 1 && version !== 2) || typeof data.defaultTableId !== "string") {
    return null;
  }

  if (!Array.isArray(data.tables)) {
    return null;
  }

  const pokemonRecords = version === 2 ? normalizeEncounterPokemonRecords(pokemonData) : null;

  if (version === 2 && !pokemonRecords) {
    return null;
  }

  const tables = data.tables
    .map(function mapItem(table) {
      return normalizeWildEncounterTable(table, version, pokemonRecords ?? []);
    })
    .filter(function filterItem(table): table is WildEncounterTable {
      return table !== null;
    });

  if (tables.length === 0) {
    return null;
  }

  return {
    version,
    defaultTableId: data.defaultTableId,
    tables,
  };
}

function normalizeWildEncounterTable(
  data: unknown,
  version: 1 | 2,
  pokemonRecords: ReadonlyArray<EncounterPokemonRecord>,
): WildEncounterTable | null {
  if (!isRecord(data) || typeof data.id !== "string" || data.id.length === 0) {
    return null;
  }

  const slots =
    version === 1
      ? normalizeExplicitEncounterSlots(data.slots)
      : expandEncounterSpeciesRanges(
          data.speciesRanges,
          data.nationalDexIds,
          pokemonRecords,
          data.commonNationalDexIds,
          data.rarePoolWeight,
        );

  if (slots.length === 0) {
    return null;
  }

  return {
    id: data.id,
    method: data.method === "fishing" ? "fishing" : "grass",
    ...(Array.isArray(data.areaIds)
      ? {
          areaIds: data.areaIds.filter(function filterItem(areaId): areaId is string {
            return typeof areaId === "string";
          }),
        }
      : {}),
    mapKeys: Array.isArray(data.mapKeys)
      ? data.mapKeys.filter(function filterItem(mapKey): mapKey is string {
          return typeof mapKey === "string";
        })
      : [],
    slots,
    ...(typeof data.encounterRate === "number" && Number.isFinite(data.encounterRate)
      ? { encounterRate: Math.max(0, Math.min(1, data.encounterRate)) }
      : {}),
  };
}

function normalizeExplicitEncounterSlots(data: unknown): WildEncounterSlot[] {
  if (!Array.isArray(data)) {
    return [];
  }

  return data
    .map(normalizeWildEncounterSlot)
    .filter(function filterItem(slot): slot is WildEncounterSlot {
      return slot !== null;
    });
}

function expandEncounterSpeciesRanges(
  data: unknown,
  nationalDexIdsData: unknown,
  pokemonRecords: ReadonlyArray<EncounterPokemonRecord>,
  commonNationalDexIdsData: unknown,
  rarePoolWeightData: unknown,
): WildEncounterSlot[] {
  const ranges = (Array.isArray(data) ? data : [])
    .map(normalizeEncounterSpeciesRange)
    .filter(function filterItem(range): range is WildEncounterSpeciesRange {
      return range !== null;
    });
  // A table may also name its species one by one.
  const listed = new Set(
    Array.isArray(nationalDexIdsData) ? nationalDexIdsData.filter(isPositiveInteger) : [],
  );

  const records = pokemonRecords.filter(function filterItem(record) {
    return (
      listed.has(record.nationalDexId) ||
      ranges.some(function testItem(range) {
        return (
          record.nationalDexId >= range.startNationalDexId &&
          record.nationalDexId <= range.endNationalDexId
        );
      })
    );
  });
  const commonNationalDexIds = Array.isArray(commonNationalDexIdsData)
    ? new Set(commonNationalDexIdsData.filter(isPositiveInteger))
    : null;
  const rareRecords = commonNationalDexIds
    ? records.filter(function filterItem(record) {
        return !commonNationalDexIds.has(record.nationalDexId);
      })
    : [];
  const rareSlotWeight =
    commonNationalDexIds &&
    commonNationalDexIds.size > 0 &&
    rareRecords.length > 0 &&
    typeof rarePoolWeightData === "number" &&
    Number.isFinite(rarePoolWeightData) &&
    rarePoolWeightData > 0
      ? rarePoolWeightData / rareRecords.length
      : null;

  return records.map(function mapItem(record) {
    return {
      speciesId: record.speciesId,
      name: record.name,
      minLevel: MIN_POKEMON_LEVEL,
      maxLevel: MAX_POKEMON_LEVEL,
      weight:
        rareSlotWeight !== null && !commonNationalDexIds?.has(record.nationalDexId)
          ? rareSlotWeight
          : resolveWildEncounterWeight(record.catchRate),
    };
  });
}

function normalizeEncounterSpeciesRange(data: unknown): WildEncounterSpeciesRange | null {
  if (
    !isRecord(data) ||
    !isPositiveInteger(data.startNationalDexId) ||
    !isPositiveInteger(data.endNationalDexId) ||
    data.startNationalDexId > data.endNationalDexId
  ) {
    return null;
  }

  return {
    startNationalDexId: data.startNationalDexId,
    endNationalDexId: data.endNationalDexId,
  };
}

function normalizeEncounterPokemonRecords(data: unknown): EncounterPokemonRecord[] | null {
  if (!isRecord(data) || data.version !== 1 || !isRecord(data.species)) {
    return null;
  }

  const records = Object.values(data.species)
    .map(normalizeEncounterPokemonRecord)
    .filter(function filterItem(record): record is EncounterPokemonRecord {
      return record !== null;
    })
    .sort(function compareItems(left, right) {
      return left.nationalDexId - right.nationalDexId || left.speciesId - right.speciesId;
    });
  const recordsByNationalDexId = new Map<number, EncounterPokemonRecord>();

  for (const record of records) {
    if (!recordsByNationalDexId.has(record.nationalDexId)) {
      recordsByNationalDexId.set(record.nationalDexId, record);
    }
  }

  return recordsByNationalDexId.size > 0 ? [...recordsByNationalDexId.values()] : null;
}

function normalizeEncounterPokemonRecord(data: unknown): EncounterPokemonRecord | null {
  if (
    !isRecord(data) ||
    !isPositiveInteger(data.speciesId) ||
    !isPositiveInteger(data.nationalDexId) ||
    data.encounterable !== true ||
    typeof data.name !== "string" ||
    data.name.trim().length === 0 ||
    typeof data.catchRate !== "number" ||
    !Number.isFinite(data.catchRate) ||
    data.catchRate < 0
  ) {
    return null;
  }

  return {
    speciesId: data.speciesId,
    nationalDexId: data.nationalDexId,
    name: data.name.trim(),
    catchRate: data.catchRate,
  };
}

function resolveWildEncounterWeight(catchRate: number): number {
  if (catchRate >= 190) {
    return 8;
  }

  if (catchRate >= 120) {
    return 6;
  }

  if (catchRate >= 60) {
    return 4;
  }

  if (catchRate >= 30) {
    return 2;
  }

  return 1;
}

function normalizeWildEncounterSlot(data: unknown): WildEncounterSlot | null {
  if (!isRecord(data)) {
    return null;
  }

  if (
    typeof data.speciesId !== "number" ||
    !Number.isInteger(data.speciesId) ||
    data.speciesId < 1 ||
    typeof data.name !== "string" ||
    data.name.length === 0 ||
    typeof data.minLevel !== "number" ||
    !Number.isFinite(data.minLevel) ||
    typeof data.maxLevel !== "number" ||
    !Number.isFinite(data.maxLevel) ||
    typeof data.weight !== "number" ||
    !Number.isFinite(data.weight) ||
    data.weight <= 0
  ) {
    return null;
  }

  const minLevel = Math.max(1, Math.min(100, Math.round(data.minLevel)));
  const maxLevel = Math.max(1, Math.min(100, Math.round(data.maxLevel)));

  return {
    speciesId: data.speciesId,
    name: data.name,
    minLevel: Math.min(minLevel, maxLevel),
    maxLevel: Math.max(minLevel, maxLevel),
    weight: data.weight,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}
