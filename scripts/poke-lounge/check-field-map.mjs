// Holds the field map file to the layer rules in FIELD_LAYERS.md.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { inflateSync } from "node:zlib";

const root = resolve(import.meta.dirname, "../..");
const read = path => readFileSync(resolve(root, path), "utf8");
const source = name => read(`packages/poke-lounge-battle/src/adventure/world/${name}.ts`);
// Every season's map is held to the same rules.
const seasons = source("field-seasons");
const mapUrls = [...seasons.matchAll(/mapUrl: "([^"]+)"/g)].map(match => match[1]);
const layers = source("field-layers");
const list = name =>
  [...new RegExp(`${name} = (?:\\[|\\{)([^\\]}]+)`).exec(layers)[1].matchAll(/"([^"]+)"/g)].map(
    match => match[1],
  );
const [ground, groundDecor, structures, overhead] = list("FIELD_TILE_LAYER");
const requiredObjects = list("FIELD_REQUIRED_OBJECT_LAYERS");
const zoneLayers = list("FIELD_ZONE_LAYERS");

/** Decodes an 8-bit RGB or RGBA PNG (what the atlas is saved as) into RGBA bytes. */
function readPng(path) {
  const file = readFileSync(path);
  const chunks = [];
  let header;
  for (let at = 8; at < file.length;) {
    const length = file.readUInt32BE(at);
    const type = file.toString("latin1", at + 4, at + 8);
    if (type === "IHDR") header = file.subarray(at + 8, at + 8 + length);
    if (type === "IDAT") chunks.push(file.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  const [width, height] = [header.readUInt32BE(0), header.readUInt32BE(4)];
  const channels = { 2: 3, 6: 4 }[header[9]];
  if (header[8] !== 8 || !channels || header[12])
    throw new Error(`${path}: expected an 8-bit RGB or RGBA PNG without interlacing`);
  const packed = inflateSync(Buffer.concat(chunks));
  const stride = width * channels;
  const rowsOut = Buffer.alloc(stride * height);
  const data = Buffer.alloc(width * height * 4, 255);
  for (let y = 0; y < height; y += 1) {
    const filter = packed[y * (stride + 1)];
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? rowsOut[y * stride + x - channels] : 0;
      const up = y ? rowsOut[(y - 1) * stride + x] : 0;
      const corner = y && x >= channels ? rowsOut[(y - 1) * stride + x - channels] : 0;
      const nearest = [left, up, corner].sort(
        (a, b) => Math.abs(left + up - corner - a) - Math.abs(left + up - corner - b),
      )[0];
      const predicted = [0, left, up, (left + up) >> 1, nearest][filter];
      rowsOut[y * stride + x] = (packed[y * (stride + 1) + 1 + x] + predicted) & 255;
    }
    for (let x = 0; x < width; x += 1)
      rowsOut.copy(
        data,
        (y * width + x) * 4,
        y * stride + x * channels,
        y * stride + (x + 1) * channels,
      );
  }
  return { width, data };
}

function check(mapUrl) {
  const map = JSON.parse(read(`apps/web/public${mapUrl}`));
  const errors = [];
  const { width, height, tilewidth: tileWidth, tileheight: tileHeight } = map;
  const tileset = map.tilesets[0];
  const colliding = new Set(
    (tileset.tiles ?? [])
      .filter(tile => tile.properties?.some(p => p.name === "collides" && p.value === true))
      .map(tile => tileset.firstgid + tile.id),
  );

  for (const name of [ground, groundDecor, structures, overhead]) {
    const layer = map.layers.find(l => l.name === name && l.type === "tilelayer");
    if (!layer) {
      errors.push(`missing tile layer "${name}"`);
      continue;
    }
    if (layer.data.length !== width * height)
      errors.push(`"${name}" must hold ${width * height} tiles, has ${layer.data.length}`);
    const blocked = layer.data.filter(gid => colliding.has(gid)).length;
    if (name !== structures && blocked)
      errors.push(`"${name}" holds ${blocked} colliding tiles; only "${structures}" may block`);
  }
  for (const layer of map.layers.filter(l => l.type === "tilelayer"))
    if (![ground, groundDecor, structures, overhead].includes(layer.name))
      errors.push(
        `unknown tile layer "${layer.name}": the renderer draws only the four named ones`,
      );
  for (const name of requiredObjects)
    if (!map.layers.some(l => l.name === name && l.type === "objectgroup"))
      errors.push(`missing object layer "${name}"`);

  for (const layer of map.layers.filter(
    l => l.type === "objectgroup" && l.name.endsWith("Zones"),
  )) {
    if (!zoneLayers.includes(layer.name))
      errors.push(`"${layer.name}" is not a known zone layer; add it to FIELD_ZONE_LAYERS first`);
    for (const zone of layer.objects) {
      const label = `${layer.name} "${zone.name || zone.id}"`;
      if (
        [zone.x, zone.width].some(n => n % tileWidth) ||
        [zone.y, zone.height].some(n => n % tileHeight)
      )
        errors.push(`${label} is not aligned to the ${tileWidth}px tile grid`);
      if (!(zone.width > 0 && zone.height > 0)) errors.push(`${label} must be a rectangle`);
      if (
        zone.x < 0 ||
        zone.y < 0 ||
        zone.x + zone.width > width * tileWidth ||
        zone.y + zone.height > height * tileHeight
      )
        errors.push(`${label} reaches outside the map`);
    }
  }

  // A map built by the map editor (outside this repository) says so. One baked by hand before
  // that has no source, and only the layer rules above reach it.
  if (!map.properties?.some(p => p.name === "source"))
    return { errors, layers: map.layers.length, built: false };

  // Tall trees drawn among the trainers: each names its picture, which must be published.
  const canopyImages = new Set();
  for (const tree of map.layers.find(l => l.name === "Canopies")?.objects ?? []) {
    const image = tree.properties?.find(p => p.name === "image")?.value;
    const rootY = tree.properties?.find(p => p.name === "rootY")?.value;
    if (typeof image !== "string" || typeof rootY !== "number")
      errors.push(`canopy "${tree.name}" needs an image and a rootY`);
    else if (!existsSync(resolve(root, "apps/web/public", `.${image}`)))
      errors.push(`canopy "${tree.name}" names ${image}, which is not published`);
    else canopyImages.add(image);
  }

  // Only what the game loads is published: a built map's art folder holds no leftover files.
  const artFolder = dirname(resolve(root, "apps/web/public/maps/pokemmo-reference", tileset.image));
  for (const name of readdirSync(artFolder)) {
    const url = `/${relative(resolve(root, "apps/web/public"), resolve(artFolder, name))}`;
    if (!seasons.includes(`"${url}"`) && !canopyImages.has(url))
      errors.push(
        `${url} is published but neither field-seasons.ts nor the map uses it; remove it`,
      );
  }

  // Terrain is decided per tile: the art, the collision and the fishing zone must name the same tiles.
  const cellName = index => `(${index % width}, ${Math.floor(index / width)})`;
  const groundLayer = map.layers.find(l => l.name === ground)?.data ?? [];
  const structureLayer = map.layers.find(l => l.name === structures)?.data ?? [];
  const waterTiles = new Set(
    (tileset.tiles ?? [])
      .filter(tile => tile.properties?.some(p => p.name === "water" && p.value === true))
      .map(tile => tileset.firstgid + tile.id),
  );
  const fishing = new Set();
  for (const zone of map.layers.find(l => l.name === "FishingZones")?.objects ?? [])
    for (let y = zone.y / tileHeight; y < (zone.y + zone.height) / tileHeight; y += 1)
      for (let x = zone.x / tileWidth; x < (zone.x + zone.width) / tileWidth; x += 1)
        fishing.add(y * width + x);
  const atlas = readPng(resolve(root, `apps/web/public/maps/pokemmo-reference/${tileset.image}`));
  const { spacing = 0, margin = 0, columns } = tileset;
  const isWater = (r, g, b) => b > r + 60;
  const isRoad = (r, g) => r > g + 25 && r < 200;
  groundLayer.forEach((gid, index) => {
    const water = waterTiles.has(gid);
    if (water !== fishing.has(index))
      errors.push(`${cellName(index)}: water tiles and FishingZones must cover the same tiles`);
    if (water && !colliding.has(structureLayer[index]))
      errors.push(`${cellName(index)}: water needs a colliding tile on "${structures}"`);
    const id = gid - tileset.firstgid;
    const left = margin + (id % columns) * (tileWidth + spacing);
    const top = margin + Math.floor(id / columns) * (tileHeight + spacing);
    let wet = 0;
    let road = 0;
    for (let y = 0; y < tileHeight; y += 1)
      for (let x = 0; x < tileWidth; x += 1) {
        const at = ((top + y) * atlas.width + left + x) * 4;
        const [r, g, b] = [atlas.data[at], atlas.data[at + 1], atlas.data[at + 2]];
        if (isWater(r, g, b)) wet += 1;
        else if (isRoad(r, g)) road += 1;
      }
    const area = tileWidth * tileHeight;
    const shares = { water: wet / area, road: road / area, ground: 1 - (wet + road) / area };
    const [kind, share] = Object.entries(shares).sort((a, b) => b[1] - a[1])[0];
    if (share < 0.7)
      errors.push(
        `${cellName(index)}: a terrain edge cuts through the tile (${kind} ${Math.round(share * 100)}%)`,
      );
    if (water !== (kind === "water"))
      errors.push(`${cellName(index)}: drawn as ${kind} but ${water ? "" : "not "}marked as water`);
  });
  return { errors, layers: map.layers.length, built: true };
}

let failed = false;
for (const mapUrl of mapUrls) {
  const { errors, layers: count, built } = check(mapUrl);
  if (errors.length) {
    failed = true;
    console.error(`Field map ${mapUrl} breaks the layer rules:\n- ${errors.join("\n- ")}`);
  } else {
    const scope = built ? "built by the map editor" : "baked by hand, layer rules only";
    console.log(`Field map ${mapUrl} follows the layer rules (${count} layers checked, ${scope}).`);
  }
}
if (!mapUrls.length) throw new Error("field-seasons.ts lists no maps");
if (failed) process.exit(1);
