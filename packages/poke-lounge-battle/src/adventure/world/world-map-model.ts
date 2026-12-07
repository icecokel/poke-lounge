import { FIELD_MAP } from "./field-map";

export interface WorldMapTile {
  gid: number;
  key: string;
  x: number;
  y: number;
}

export interface WorldMapLayerModel {
  name: "Below Player" | "World" | "Above Player" | "Ground Leaves";
  tiles: WorldMapTile[];
}

export interface WorldMapNpcModel {
  displayName: string;
  imageUrl: string;
  name: keyof typeof FIELD_MAP.npcs;
  role: string;
  x: number;
  y: number;
}

/**
 * A tall tree drawn among the trainers rather than in the map tiles, so a trainer can walk behind
 * it. Only its trunk blocks (a collision tile in "World"); `rootY` is where the trunk meets the
 * ground, and trainers whose feet are south of it pass in front.
 */
export interface WorldCanopyModel {
  imageUrl: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rootY: number;
}

/**
 * A way off this map into another (the `Worlds` layer): stepping into the rectangle leads to the
 * map `target`, at its spawn point `spawnPoint`. A field that does not know `target` ignores it.
 */
export interface WorldMapExitModel {
  target: string;
  spawnPoint: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WorldMapModel {
  canopies: WorldCanopyModel[];
  collisionBounds: ReadonlyMap<
    string,
    { left: number; top: number; right: number; bottom: number }
  >;
  collisionGids: ReadonlySet<number>;
  exits: WorldMapExitModel[];
  /** Water tiles ("x,y") that can be fished in from a neighbouring tile. */
  fishingCoordinates: ReadonlySet<string>;
  height: number;
  heightInPixels: number;
  layers: WorldMapLayerModel[];
  npcs: WorldMapNpcModel[];
  spawnPoints: ReadonlyMap<string, { x: number; y: number }>;
  tallGrassBase: WorldMapTile[];
  tallGrassCoordinates: ReadonlySet<string>;
  tallGrassForeground: WorldMapTile[];
  tileHeight: number;
  tileset: {
    columns: number;
    firstGid: number;
    imageUrl: string;
    margin: number;
    spacing: number;
    tileHeight: number;
    tileWidth: number;
  };
  tileWidth: number;
  width: number;
  widthInPixels: number;
}

export interface WorldPlayerAtlasFrame {
  height: number;
  width: number;
  x: number;
  y: number;
}

export interface WorldPlayerAtlasModel {
  frames: ReadonlyMap<string, WorldPlayerAtlasFrame>;
  height: number;
  imageUrl: string;
  width: number;
}

interface TiledProperty {
  name?: unknown;
  value?: unknown;
}

interface TiledObject {
  height?: unknown;
  name?: unknown;
  properties?: unknown;
  type?: unknown;
  width?: unknown;
  x?: unknown;
  y?: unknown;
}

interface TiledLayer {
  data?: unknown;
  name?: unknown;
  objects?: unknown;
  type?: unknown;
}

interface TiledTileset {
  columns?: unknown;
  firstgid?: unknown;
  margin?: unknown;
  spacing?: unknown;
  tileheight?: unknown;
  tiles?: unknown;
  tilewidth?: unknown;
}

const TILE_LAYER_NAMES = ["Below Player", "World", "Above Player", "Ground Leaves"] as const;

/**
 * `tilesetUrl` names the tileset picture of a map other than the season's town map, whose own
 * tileset path is relative to where the map file lies.
 */
export function createWorldMapModel(
  value: unknown,
  { tilesetUrl = FIELD_MAP.tilesetUrl }: { tilesetUrl?: string } = {},
): WorldMapModel {
  const map = asRecord(value, "world map");
  const width = readPositiveInteger(map.width, "world map width");
  const height = readPositiveInteger(map.height, "world map height");
  const tileWidth = readPositiveInteger(map.tilewidth, "world map tile width");
  const tileHeight = readPositiveInteger(map.tileheight, "world map tile height");
  const layers = readArray<TiledLayer>(map.layers, "world map layers");
  const tilesets = readArray<TiledTileset>(map.tilesets, "world map tilesets");
  const tileset = tilesets[0];
  if (!tileset) throw new Error("World map tileset is missing.");

  const firstGid = readPositiveInteger(tileset.firstgid, "world map first GID");
  const tilesetModel = {
    columns: readPositiveInteger(tileset.columns, "world map tileset columns"),
    firstGid,
    imageUrl: tilesetUrl,
    margin: readNonNegativeInteger(tileset.margin, "world map tileset margin"),
    spacing: readNonNegativeInteger(tileset.spacing, "world map tileset spacing"),
    tileHeight: readPositiveInteger(tileset.tileheight, "world map tileset tile height"),
    tileWidth: readPositiveInteger(tileset.tilewidth, "world map tileset tile width"),
  };

  const tileLayers = TILE_LAYER_NAMES.map(function mapItem(name) {
    const layer = findLayer(layers, name, "tilelayer");
    const data = readArray<unknown>(layer.data, `${name} tile data`);
    if (data.length !== width * height) {
      throw new Error(`${name} tile data must contain ${width * height} entries.`);
    }
    return {
      name,
      tiles: data.flatMap(function mapItem(rawGid, index) {
        const gid = readNonNegativeInteger(rawGid, `${name} tile GID`);
        return gid === 0
          ? []
          : [{ gid, key: `${name}-${index}`, x: index % width, y: Math.floor(index / width) }];
      }),
    };
  });

  const readZoneCoordinates = (objects: TiledObject[], label: string) => {
    const coordinates = new Set<string>();
    for (const object of objects) {
      const x = readGridNumber(object.x, tileWidth, `${label} x`);
      const y = readGridNumber(object.y, tileHeight, `${label} y`);
      const regionWidth = readGridNumber(object.width, tileWidth, `${label} width`);
      const regionHeight = readGridNumber(object.height, tileHeight, `${label} height`);
      if (regionWidth <= 0 || regionHeight <= 0) {
        throw new Error(`${label} region dimensions must be positive.`);
      }
      for (let tileY = y; tileY < y + regionHeight; tileY += 1) {
        for (let tileX = x; tileX < x + regionWidth; tileX += 1) {
          coordinates.add(`${tileX},${tileY}`);
        }
      }
    }
    return coordinates;
  };
  const grassLayer = findLayer(layers, FIELD_MAP.tallGrass.regionLayerName, "objectgroup");
  const tallGrassCoordinates = readZoneCoordinates(
    readArray<TiledObject>(grassLayer.objects, "tall grass objects"),
    "Tall grass",
  );
  // A map without water simply has no fishing.
  const fishingLayer = layers.find(function findItem(layer) {
    return layer.name === FIELD_MAP.fishing.regionLayerName && layer.type === "objectgroup";
  });
  const fishingCoordinates = readZoneCoordinates(
    fishingLayer ? readArray<TiledObject>(fishingLayer.objects, "fishing objects") : [],
    "Fishing",
  );
  const createGrassTiles = (gid: number, layer: string) =>
    [...tallGrassCoordinates].map(function mapItem(coordinate) {
      const [x, y] = coordinate.split(",").map(Number) as [number, number];
      return { gid, key: `${layer}-${coordinate}`, x, y };
    });

  // A map without tall trees has no Canopies layer.
  const canopyLayer = layers.find(function findItem(layer) {
    return layer.name === "Canopies" && layer.type === "objectgroup";
  });
  const canopies = readArray<TiledObject>(canopyLayer?.objects ?? [], "canopy objects").map(
    function mapItem(object) {
      const properties = readProperties(object.properties);
      const imageUrl = readOptionalProperty(properties, "image");
      const rootY = properties.get("rootY");
      if (!imageUrl?.startsWith("/") || typeof rootY !== "number" || !Number.isFinite(rootY))
        throw new Error("Canopy needs an image path and a rootY.");
      return {
        imageUrl,
        x: readFiniteNumber(object.x, "canopy x"),
        y: readFiniteNumber(object.y, "canopy y"),
        width: readFiniteNumber(object.width, "canopy width"),
        height: readFiniteNumber(object.height, "canopy height"),
        rootY,
      };
    },
  );

  const npcLayer = findLayer(layers, "Npcs", "objectgroup");
  const npcs = readArray<TiledObject>(npcLayer.objects, "world NPC objects").map(
    function mapItem(object) {
      const name = readString(object.name, "world NPC name");
      if (!Object.hasOwn(FIELD_MAP.npcs, name)) {
        throw new Error(`Unsupported world NPC: ${name}`);
      }
      const properties = readProperties(object.properties);
      return {
        displayName: readOptionalProperty(properties, "displayName") ?? name,
        imageUrl: FIELD_MAP.npcs[name as keyof typeof FIELD_MAP.npcs].imageUrl,
        name: name as keyof typeof FIELD_MAP.npcs,
        role: readOptionalProperty(properties, "role") ?? readString(object.type, `${name} role`),
        x: readFiniteNumber(object.x, `${name} x`),
        y: readFiniteNumber(object.y, `${name} y`),
      };
    },
  );

  const spawnLayer = findLayer(layers, "SpawnPoints", "objectgroup");
  const spawnPoints = new Map(
    readArray<TiledObject>(spawnLayer.objects, "world spawn objects").map(function mapItem(object) {
      return [
        readString(object.name, "world spawn name"),
        {
          x: readFiniteNumber(object.x, "world spawn x"),
          y: readFiniteNumber(object.y, "world spawn y"),
        },
      ];
    }),
  );
  // A map without a Worlds layer has no exits. Only the League field follows them, so an exit it
  // cannot read is left out rather than failing the map for everyone.
  const exitLayer = layers.find(function findItem(layer) {
    return layer.name === "Worlds" && layer.type === "objectgroup";
  });
  const exits = (
    Array.isArray(exitLayer?.objects) ? (exitLayer.objects as TiledObject[]) : []
  ).flatMap(function mapItem(object) {
    const spawnPoint = Array.isArray(object.properties)
      ? readOptionalProperty(readProperties(object.properties), "spawnPoint")
      : null;
    const { name, x, y, width, height } = object;
    return typeof name === "string" &&
      name &&
      spawnPoint &&
      [x, y, width, height].every(n => typeof n === "number" && Number.isFinite(n))
      ? [{ target: name, spawnPoint, x, y, width, height } as WorldMapExitModel]
      : [];
  });
  const collisionGids = new Set<number>();
  const tileCollisionBounds = new Map<
    number,
    { x: number; y: number; width: number; height: number }
  >();
  for (const tile of readArray<Record<string, unknown>>(tileset.tiles, "world tileset tiles")) {
    const properties = readProperties(tile.properties);
    if (properties.get("collides") === true) {
      const gid = firstGid + readNonNegativeInteger(tile.id, "world tileset tile id");
      collisionGids.add(gid);
      let bounds = { x: 0, y: 0, width: tileWidth, height: tileHeight };
      if (tile.objectgroup !== undefined) {
        const group = asRecord(tile.objectgroup, "tile collision group");
        const objects = readArray<unknown>(group.objects, "tile collision objects");
        if (objects.length !== 1) throw new Error("Tile collision must contain one rectangle.");
        const object = asRecord(objects[0], "tile collision rectangle");
        bounds = {
          x: readNonNegativeInteger(object.x, "tile collision x"),
          y: readNonNegativeInteger(object.y, "tile collision y"),
          width: readPositiveInteger(object.width, "tile collision width"),
          height: readPositiveInteger(object.height, "tile collision height"),
        };
        if (bounds.x + bounds.width > tileWidth || bounds.y + bounds.height > tileHeight)
          throw new Error("Tile collision rectangle must fit inside its tile.");
      }
      tileCollisionBounds.set(gid, bounds);
    }
  }
  const worldLayer = tileLayers.find(function findItem(layer) {
    return layer.name === "World";
  });
  const collisionBounds = new Map(
    worldLayer?.tiles
      .filter(function filterItem(tile) {
        return collisionGids.has(tile.gid);
      })
      .map(function mapItem(tile) {
        const bounds = tileCollisionBounds.get(tile.gid)!;
        const left = tile.x * tileWidth + bounds.x;
        const top = tile.y * tileHeight + bounds.y;
        return [
          `${tile.x},${tile.y}`,
          { left, top, right: left + bounds.width, bottom: top + bounds.height },
        ] as const;
      }) ?? [],
  );

  return {
    canopies,
    collisionBounds,
    collisionGids,
    exits,
    fishingCoordinates,
    height,
    heightInPixels: height * tileHeight,
    layers: tileLayers,
    npcs,
    spawnPoints,
    tallGrassBase: createGrassTiles(FIELD_MAP.tallGrass.baseTileIndex, "grass-base"),
    tallGrassCoordinates,
    tallGrassForeground: createGrassTiles(
      FIELD_MAP.tallGrass.foregroundTileIndex,
      "grass-foreground",
    ),
    tileHeight,
    tileset: tilesetModel,
    tileWidth,
    width,
    widthInPixels: width * tileWidth,
  };
}

export function getWorldTileSourcePosition(model: WorldMapModel, gid: number) {
  const tileIndex = gid - model.tileset.firstGid;
  if (tileIndex < 0) throw new Error(`World tile GID ${gid} is outside the tileset.`);
  return {
    x:
      model.tileset.margin +
      (tileIndex % model.tileset.columns) * (model.tileset.tileWidth + model.tileset.spacing),
    y:
      model.tileset.margin +
      Math.floor(tileIndex / model.tileset.columns) *
        (model.tileset.tileHeight + model.tileset.spacing),
  };
}

export function createWorldPlayerAtlasModel(value: unknown): WorldPlayerAtlasModel {
  const atlas = asRecord(value, "world player atlas");
  const frames = asRecord(atlas.frames, "world player atlas frames");
  const meta = asRecord(atlas.meta, "world player atlas metadata");
  const size = asRecord(meta.size, "world player atlas size");

  return {
    frames: new Map(
      Object.entries(frames).map(function mapItem([name, rawFrame]) {
        const entry = asRecord(rawFrame, `${name} atlas entry`);
        const frame = asRecord(entry.frame, `${name} atlas frame`);
        return [
          name,
          {
            height: readPositiveInteger(frame.h, `${name} frame height`),
            width: readPositiveInteger(frame.w, `${name} frame width`),
            x: readNonNegativeInteger(frame.x, `${name} frame x`),
            y: readNonNegativeInteger(frame.y, `${name} frame y`),
          },
        ];
      }),
    ),
    height: readPositiveInteger(size.h, "world player atlas height"),
    imageUrl: FIELD_MAP.player.atlasUrl,
    width: readPositiveInteger(size.w, "world player atlas width"),
  };
}

function findLayer(layers: TiledLayer[], name: string, type: string): TiledLayer {
  const layer = layers.find(function findItem(candidate) {
    return candidate.name === name && candidate.type === type;
  });
  if (!layer) throw new Error(`Missing ${type} layer: ${name}`);
  return layer;
}

function readProperties(value: unknown): Map<string, unknown> {
  return new Map(
    readArray<TiledProperty>(value ?? [], "Tiled properties").map(function mapItem(property) {
      return [readString(property.name, "Tiled property name"), property.value];
    }),
  );
}

function readOptionalProperty(properties: Map<string, unknown>, name: string): string | null {
  const value = properties.get(name);
  return typeof value === "string" && value ? value : null;
}

function readArray<T>(value: unknown, label: string): T[] {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array.`);
  return value as T[];
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`);
  }
  return value as Record<string, unknown>;
}

function readString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value) throw new Error(`${label} must be a string.`);
  return value;
}

function readFiniteNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${label} must be finite.`);
  }
  return value;
}

function readPositiveInteger(value: unknown, label: string): number {
  const number = readNonNegativeInteger(value, label);
  if (number === 0) throw new Error(`${label} must be positive.`);
  return number;
}

function readNonNegativeInteger(value: unknown, label: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    throw new Error(`${label} must be a non-negative integer.`);
  }
  return value as number;
}

function readGridNumber(value: unknown, gridSize: number, label: string): number {
  const number = readFiniteNumber(value, label);
  if (number % gridSize !== 0) throw new Error(`${label} must align to the tile grid.`);
  return number / gridSize;
}
