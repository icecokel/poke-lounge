// Holds the field map file to the layer rules in FIELD_LAYERS.md.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const read = path => readFileSync(resolve(root, path), "utf8");
const source = name => read(`packages/poke-lounge-battle/src/adventure/world/${name}.ts`);
const mapUrl = /mapUrl: "([^"]+)"/.exec(source("field-map"))?.[1];
const layers = source("field-layers");
const list = name =>
  [...new RegExp(`${name} = (?:\\[|\\{)([^\\]}]+)`).exec(layers)[1].matchAll(/"([^"]+)"/g)].map(
    match => match[1],
  );
const [ground, groundDecor, structures, overhead] = list("FIELD_TILE_LAYER");
const requiredObjects = list("FIELD_REQUIRED_OBJECT_LAYERS");
const zoneLayers = list("FIELD_ZONE_LAYERS");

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
    errors.push(`unknown tile layer "${layer.name}": the renderer draws only the four named ones`);
for (const name of requiredObjects)
  if (!map.layers.some(l => l.name === name && l.type === "objectgroup"))
    errors.push(`missing object layer "${name}"`);

for (const layer of map.layers.filter(l => l.type === "objectgroup" && l.name.endsWith("Zones"))) {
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

if (errors.length) {
  console.error(`Field map ${mapUrl} breaks the layer rules:\n- ${errors.join("\n- ")}`);
  process.exit(1);
}
console.log(`Field map ${mapUrl} follows the layer rules (${map.layers.length} layers checked).`);
