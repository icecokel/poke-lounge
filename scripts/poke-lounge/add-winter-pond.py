#!/usr/bin/env python3
"""Adds the fishing pond to the winter town map.

Usage: add-winter-pond.py <extracted HeartGold texture directory>

Water comes from the game's own sea textures (the `sea_un` floor with the first `sea_on` wave
frame over it). Each pond tile is the snow already at that spot with water painted inside the
water's outline, so the bank follows the painted ground. The water fills the map's top-left
corner and replaces the forest edge there. The tiles go in extra atlas rows and on the ground
layer; an invisible blocking tile on the structure layer keeps trainers out, and a FishingZones
rectangle lets them fish from the bank (see FIELD_LAYERS.md).
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
MAP = ROOT / "apps/web/public/maps/pokemmo-reference/winter-town.json"
ATLAS = ROOT / "apps/web/public/assets/poke-lounge/world/winter/town-atlas.png"
TILE, CELL, COLUMNS, BASE_ROWS = 32, 34, 24, 72
# The map's top-left corner, in tiles: x, y, width, height. It ends where the forest art has gaps.
POND = (0, 0, 9, 5)
SHORE = (169, 222, 255, 255)
# Forest tiles left beside the water whose trees were cut by it: (x, y, side that was cut).
CUT_TREES = ((9, 0, "left"), (9, 1, "left"), (0, 5, "top"))
# A bush that stood half inside the water, and the few pixels of it on the next tile.
REMOVED = ((1, 5), (2, 5))
# How many pixels to trim on each row or column of a cut edge, so it reads as foliage.
RAGGED = (3, 1, 2, 4, 2, 0, 1, 3, 5, 2, 1, 0, 2, 4, 3, 1)

textures = Path(sys.argv[1])
floor = Image.open(textures / "a_2_6_2/0100_sea_un.png").convert("RGBA")
waves = Image.open(textures / "data_fldtanime.narc/0001_sea_on.1.png").convert("RGBA")
water_tile = Image.alpha_composite(floor, waves)

map_data = json.loads(MAP.read_text())
tileset = map_data["tilesets"][0]
layers = {layer["name"]: layer for layer in map_data["layers"]}
width = map_data["width"]
atlas = Image.open(ATLAS).convert("RGBA").crop((0, 0, COLUMNS * CELL, BASE_ROWS * CELL))
first_new = BASE_ROWS * COLUMNS  # tile id of the first tile in the new row


def read_tile(tile_id):
    x, y = 1 + tile_id % COLUMNS * CELL, 1 + tile_id // COLUMNS * CELL
    return atlas.crop((x, y, x + TILE, y + TILE))


px, py, pw, ph = POND
ground = layers["Below Player"]["data"]
if tileset["tilecount"] > first_new:
    raise SystemExit("The pond is already on this map; restore the map and atlas to rebuild it.")

water = Image.new("RGBA", (pw * TILE, ph * TILE))
for ty in range(ph):
    for tx in range(pw):
        water.paste(water_tile, (tx * TILE, ty * TILE))
# The outline: water runs off the map's edges and keeps a strip of bank on its two inland sides.
mask = Image.new("L", water.size, 0)
ImageDraw.Draw(mask).rounded_rectangle((-40, -40, water.width - 4, water.height - 4), 18, fill=255)
edge = ImageChops.subtract(mask, mask.filter(ImageFilter.MinFilter(5)))
rows = -(-(pw * ph + len(CUT_TREES) + 1) // COLUMNS)

new_rows = Image.new("RGBA", (COLUMNS * CELL, rows * CELL))


def place(tile, index):
    # Repeat the border pixels into the 1px gutter, like every other atlas tile.
    extruded = tile.resize((CELL, CELL), Image.NEAREST)
    extruded.paste(tile.crop((0, 0, TILE, 1)).resize((TILE, 1)), (1, 0))
    extruded.paste(tile.crop((0, TILE - 1, TILE, TILE)), (1, CELL - 1))
    extruded.paste(tile.crop((0, 0, 1, TILE)), (0, 1))
    extruded.paste(tile.crop((TILE - 1, 0, TILE, TILE)), (CELL - 1, 1))
    for cx, sx in ((0, 0), (CELL - 1, TILE - 1)):
        for cy, sy in ((0, 0), (CELL - 1, TILE - 1)):
            extruded.putpixel((cx, cy), tile.getpixel((sx, sy)))
    extruded.paste(tile, (1, 1))
    new_rows.paste(extruded, (index % COLUMNS * CELL, index // COLUMNS * CELL))


for index in range(pw * ph):
    tx, ty = index % pw, index // pw
    cell = (py + ty) * width + px + tx
    box = (tx * TILE, ty * TILE, (tx + 1) * TILE, (ty + 1) * TILE)
    tile = read_tile(ground[cell] - tileset["firstgid"])
    tile.paste(water.crop(box), (0, 0), mask.crop(box))
    tile.paste(Image.new("RGBA", (TILE, TILE), SHORE), (0, 0), edge.crop(box))
    place(tile, index)
    ground[cell] = tileset["firstgid"] + first_new + index

# The last new tile stays empty: it only blocks the way. It replaces the trees that stood here.
barrier_id = first_new + rows * COLUMNS - 1
for index in range(pw * ph):
    cell = (py + index // pw) * width + px + index % pw
    layers["World"]["data"][cell] = tileset["firstgid"] + barrier_id
    layers["Above Player"]["data"][cell] = 0

structures = layers["World"]["data"]
for x, y in REMOVED:
    structures[y * width + x] = 0
patched = {}
for offset, (x, y, side) in enumerate(CUT_TREES):
    source_id = structures[y * width + x] - tileset["firstgid"]
    tile = read_tile(source_id)
    for step in range(TILE):
        for depth in range(RAGGED[step % len(RAGGED)]):
            tile.putpixel((depth, step) if side == "left" else (step, depth), (0, 0, 0, 0))
    place(tile, pw * ph + offset)
    patched[first_new + pw * ph + offset] = source_id
    structures[y * width + x] = tileset["firstgid"] + first_new + pw * ph + offset

combined = Image.new("RGBA", (atlas.width, atlas.height + rows * CELL))
combined.paste(atlas, (0, 0))
combined.paste(new_rows, (0, atlas.height))
combined.save(ATLAS, optimize=True)
tileset.update(imageheight=combined.height, tilecount=first_new + rows * COLUMNS)
tileset["tiles"] = [tile for tile in tileset["tiles"] if tile["id"] < first_new]
originals = {tile["id"]: tile for tile in tileset["tiles"]}
for tile_id in range(first_new, first_new + rows * COLUMNS):
    blocks = {"properties": [{"name": "collides", "type": "bool", "value": tile_id == barrier_id}]}
    # A trimmed tree blocks exactly as the tree it was cut from.
    tileset["tiles"].append({**blocks, **originals.get(patched.get(tile_id), {}), "id": tile_id})

next_id = map_data.get("nextobjectid", 1)
map_data["layers"].append(
    {
        "draworder": "topdown",
        "id": max(layer["id"] for layer in map_data["layers"]) + 1,
        "name": "FishingZones",
        "objects": [
            {
                "height": ph * TILE,
                "id": next_id,
                "name": "winter-northwest-water",
                "rotation": 0,
                "type": "fishing-water",
                "visible": True,
                "width": pw * TILE,
                "x": px * TILE,
                "y": py * TILE,
            }
        ],
        "opacity": 1,
        "type": "objectgroup",
        "visible": True,
        "x": 0,
        "y": 0,
    }
)
map_data["nextobjectid"] = next_id + 1
map_data["nextlayerid"] = map_data["layers"][-1]["id"] + 1
MAP.write_text(json.dumps(map_data, ensure_ascii=False, indent=1) + "\n")
print(f"Pond placed at tiles {POND}; atlas is now {combined.size}.")
