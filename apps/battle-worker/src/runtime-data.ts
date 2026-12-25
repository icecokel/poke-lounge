import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { createHash } from "node:crypto";
import { canonicalize } from "@poke-lounge/battle/canonical-json";
import { GEN4_ROM_SHA1 } from "@poke-lounge/battle/gen4/rom-catalog.generated";
import { loadRuntimeGameDataJson } from "@poke-lounge/battle/adventure/data/game-data-json";
import { resolveFieldSeason } from "@poke-lounge/battle/adventure/world/field-seasons";
import { createWorldMapModel } from "@poke-lounge/battle/adventure/world/world-map-model";
import type { AiAdventureContext } from "@poke-lounge/battle/adventure/ai-world";

const contexts = new Map<string, Promise<AiAdventureContext>>();
export function getContext(): Promise<AiAdventureContext> {
  // The worker outlives a change of season, so it asks which map is in force on every call.
  const { mapUrl } = resolveFieldSeason(new Date(), process.env.NEXT_PUBLIC_FIELD_SEASON);
  let context = contexts.get(mapUrl);
  if (!context) {
    context = load(mapUrl);
    contexts.set(mapUrl, context);
  }
  return context;
}
async function load(mapUrl: string): Promise<AiAdventureContext> {
  const webRoot = resolve(process.env.BATTLE_WEB_ROOT ?? "../web");
  const publicRoot = resolve(webRoot, "public");
  const readAsset = async (pathname: string): Promise<unknown> => {
    const file = resolve(publicRoot, `.${pathname}`);
    if (!file.startsWith(`${publicRoot}${sep}`)) throw new Error("Asset outside public root");
    return JSON.parse(await readFile(file, "utf8")) as unknown;
  };
  const sources = [
    ["pokemon-data", "public/game-data/pokemon-data.json"],
    ["item-data", "public/game-data/item-data.json"],
    ["level-up-move-table", "public/game-data/level-up-move-table.json"],
    ["growth-table", "src/components/poke-lounge/runtime/game/battle/growthTable.json"],
  ] as const;
  const documents = await Promise.all(
    sources.map(async ([documentKey, path]) => {
      const payload = JSON.parse(await readFile(resolve(webRoot, path), "utf8")) as Record<
        string,
        unknown
      >;
      const source = payload.source as Record<string, unknown> | undefined;
      if (payload.version !== 1 || source?.romSha1 !== GEN4_ROM_SHA1)
        throw new Error("Invalid ROM metadata");
      return {
        documentKey,
        schemaVersion: 1,
        romSha1: source.romSha1,
        contentSha256: createHash("sha256").update(canonicalize(payload)).digest("hex"),
        payload,
      };
    }),
  );
  const data = await loadRuntimeGameDataJson(
    async input => {
      const path =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.pathname
            : new URL(input.url).pathname;
      return new Response(JSON.stringify(await readAsset(path)), { status: 200 });
    },
    async () => ({ documents }),
  );
  return {
    model: createWorldMapModel(await readAsset(mapUrl)),
    encounterData: await readAsset("/game-data/wild-encounter-tables.json"),
    pokemonData: data.pokemonData as AiAdventureContext["pokemonData"],
    moveData: data.pokemonData as AiAdventureContext["moveData"],
  };
}
