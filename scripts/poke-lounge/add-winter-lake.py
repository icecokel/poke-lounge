#!/usr/bin/env python3
"""Puts a lake in the winter town's north-west corner and a road along its shore.

Usage: add-winter-lake.py <extracted HeartGold texture directory>

Terrain is decided tile by tile, as FIELD_LAYERS.md requires: the lists below say which tiles are
water and which become road, and the edges are then worn with the same recipe that drew the
town's roads (generate-autumn-map.py), so a tile's art and what the game does on it agree.
Water comes from the game's own sea textures (the `sea_un` floor with the first `sea_on` wave
frame). Forest standing in the water is removed, an invisible blocking tile on the structure
layer keeps trainers out, and FishingZones rectangles let them fish from the tile beside it.
"""
import json
import sys
from pathlib import Path
from random import Random

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
MAP = ROOT / "apps/web/public/maps/pokemmo-reference/winter-town.json"
ATLAS = ROOT / "apps/web/public/assets/poke-lounge/world/winter/town-atlas.png"
GROUND = Path(__file__).resolve().parent / "winter-ground"
MEADOW = ROOT / "apps/web/public/assets/poke-lounge/world/original-ground/01-meadow-grass.png"
TILE, CELL, COLUMNS, BASE_ROWS = 32, 34, 24, 72


def cells(x0, y0, x1, y1):
    return {(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)}


# Tiles are (column, row) from the map's top-left corner.
WATER = cells(0, 0, 12, 3) | cells(0, 4, 11, 4)
# The lakeside road: along the south shore from the old road's end, then up to the road by the tree.
ROAD = cells(2, 5, 13, 5) | cells(13, 4, 14, 4)
# What stood where the road now runs: a lone tree, and a bush the water cut in half.
CLEARED = cells(12, 4, 13, 5) | {(1, 5)}
# Only this corner is redrawn; the rest of the map keeps its tiles untouched.
REDRAWN = cells(0, 0, 16, 6)
SHORE_LINE = (169, 222, 255, 255)
# How many pixels to trim along a tree edge the water cut, so it reads as foliage.
RAGGED = (3, 1, 2, 4, 2, 0, 1, 3, 5, 2, 1, 0, 2, 4, 3, 1)

textures = Path(sys.argv[1])
floor = Image.open(textures / "a_2_6_2/0100_sea_un.png").convert("RGBA")
waves = Image.open(textures / "data_fldtanime.narc/0001_sea_on.1.png").convert("RGBA")
water_tile = Image.alpha_composite(floor, waves)

map_data = json.loads(MAP.read_text())
tileset = map_data["tilesets"][0]
first_gid = tileset["firstgid"]
layers = {layer["name"]: layer for layer in map_data["layers"]}
columns, rows = map_data["width"], map_data["height"]
size = (columns * TILE, rows * TILE)
first_new = BASE_ROWS * COLUMNS
if tileset["tilecount"] > first_new:
    raise SystemExit("The lake is already on this map; restore the map and atlas to rebuild it.")
atlas = Image.open(ATLAS).convert("RGBA")


def read_tile(tile_id):
    x, y = 1 + tile_id % COLUMNS * CELL, 1 + tile_id // COLUMNS * CELL
    return atlas.crop((x, y, x + TILE, y + TILE))


def box(cell):
    return (cell[0] * TILE, cell[1] * TILE, (cell[0] + 1) * TILE, (cell[1] + 1) * TILE)


def index(cell):
    return cell[1] * columns + cell[0]


every_cell = cells(0, 0, columns - 1, rows - 1)
ground_ids = layers["Below Player"]["data"]
structures = layers["World"]["data"]
before = Image.new("RGBA", size)
for cell in every_cell:
    before.paste(read_tile(ground_ids[index(cell)] - first_gid), box(cell)[:2])


def is_earth(pixel):
    return pixel[0] > pixel[1] + 25 and pixel[0] < 200


def share(mask, cell):
    return sum(mask.crop(box(cell)).getdata()) / 255 / TILE / TILE


earth_now = Image.new("L", size)
earth_now.putdata([255 if is_earth(pixel) else 0 for pixel in before.getdata()])
old_road = {cell for cell in every_cell if share(earth_now, cell) >= 0.5}


def surface(patch_path):
    """A terrain's texture over the whole map: a 128px patch mirrored into a 256px pattern."""
    patch = Image.open(patch_path).convert("RGBA")
    pattern = Image.new("RGBA", (256, 256))
    for x, y in ((0, 0), (128, 0), (0, 128), (128, 128)):
        tile = patch
        if x:
            tile = tile.transpose(Image.FLIP_LEFT_RIGHT)
        if y:
            tile = tile.transpose(Image.FLIP_TOP_BOTTOM)
        pattern.paste(tile, (x, y))
    whole = Image.new("RGBA", size)
    for y in range(0, size[1], 256):
        for x in range(0, size[0], 256):
            whole.paste(pattern, (x, y))
    return whole


# The winter town's own snow and road textures, and the meadow whose grain shaped the road edges.
snow, earth = surface(GROUND / "snow.png"), surface(GROUND / "earth.png")
meadow = surface(MEADOW)
verge = Random(241024)
variation = Image.new("L", (columns * 2 + 1, rows * 2 + 1))
variation.putdata([verge.randrange(32, 225) for _ in range(variation.width * variation.height)])
variation = variation.resize(size, Image.BICUBIC)


def worn(terrain):
    """The terrain's tiles with their outline worn exactly as generate-autumn-map.py wears roads."""
    mask = Image.new("L", size)
    draw = ImageDraw.Draw(mask)
    for cell in terrain:
        draw.rectangle((*box(cell)[:2], box(cell)[2] - 1, box(cell)[3] - 1), fill=255)
    soft = mask.filter(ImageFilter.GaussianBlur(6))
    rounded = Image.frombytes("L", size, bytes(
        255 if alpha >= 128 + (noise - 128) * 0.5 else 0
        for alpha, noise in zip(soft.getdata(), variation.getdata())
    ))  # fmt: skip
    edge = rounded.filter(ImageFilter.GaussianBlur(1.6))
    edge.putdata([
        255 if alpha == 255
        else min(255, max(0, (alpha - 170 + (pixel[1] - 150) * 3) * 5)) if inside else 0
        for alpha, inside, pixel in zip(edge.getdata(), rounded.getdata(), meadow.getdata())
    ])  # fmt: skip
    return edge.point(lambda alpha: 255 if alpha >= 128 else 0)


road_mask = worn((old_road | ROAD) - WATER)
water_mask = worn(WATER)
ground = snow.copy()
ground.paste(earth, (0, 0), road_mask)
water = Image.new("RGBA", size)
for cell in every_cell:
    water.paste(water_tile, box(cell)[:2])
ground.paste(water, (0, 0), water_mask)
shore = Image.new("L", size)
shore.putdata([
    255 if wet and not deeper else 0
    for wet, deeper in zip(water_mask.getdata(), water_mask.filter(ImageFilter.MinFilter(5)).getdata())
])  # fmt: skip
ground.paste(Image.new("RGBA", size, SHORE_LINE), (0, 0), shore)

# The rule this script exists to keep: every redrawn tile is clearly one terrain.
for cell in REDRAWN:
    wet, dirt = share(water_mask, cell), share(road_mask, cell) if cell not in WATER else 0
    kind = "water" if cell in WATER else "road" if cell in old_road | ROAD else "snow"
    cover = {"water": wet, "road": dirt, "snow": 1 - max(wet, min(1, wet + dirt))}[kind]
    assert cover >= 0.7, f"tile {cell} is only {cover:.0%} {kind}"

new_tiles = []


def add_tile(tile, like=None, properties=()):
    new_tiles.append((tile, like, dict(properties)))
    return first_gid + first_new + len(new_tiles) - 1


for cell in sorted(REDRAWN, key=index):
    tile = ground.crop(box(cell))
    if cell in WATER or tile.tobytes() != before.crop(box(cell)).tobytes():
        ground_ids[index(cell)] = add_tile(tile, properties={"water": cell in WATER})

for cell in CLEARED:
    structures[index(cell)] = 0
    layers["Above Player"]["data"][index(cell)] = 0
felled = {cell for cell in WATER if structures[index(cell)]}
for cell in WATER:
    layers["Above Player"]["data"][index(cell)] = 0
# Trees left beside the water lose the straight edge where their neighbour was cut away.
sides = {(0, -1): "top", (-1, 0): "left", (0, 1): "bottom", (1, 0): "right"}
for cell in sorted(every_cell - WATER, key=index):
    if not structures[index(cell)]:
        continue
    cut = [side for step, side in sides.items() if (cell[0] + step[0], cell[1] + step[1]) in felled]
    if not cut:
        continue
    source = structures[index(cell)] - first_gid
    tile = read_tile(source)
    if sum(1 for pixel in tile.getdata() if pixel[3]) < 120:
        structures[index(cell)] = 0  # only scraps of a felled bush or branch
        continue
    for side in cut:
        for step in range(TILE):
            for depth in range(RAGGED[step % len(RAGGED)]):
                far = TILE - 1 - depth
                tile.putpixel(
                    {"left": (depth, step), "top": (step, depth),
                     "right": (far, step), "bottom": (step, far)}[side],
                    (0, 0, 0, 0),
                )  # fmt: skip
    structures[index(cell)] = add_tile(tile, like=source)
barrier = add_tile(Image.new("RGBA", (TILE, TILE)), properties={"collides": True})
for cell in WATER:
    structures[index(cell)] = barrier

extra_rows = -(-len(new_tiles) // COLUMNS)
sheet = Image.new("RGBA", (atlas.width, (BASE_ROWS + extra_rows) * CELL))
sheet.paste(atlas.crop((0, 0, atlas.width, BASE_ROWS * CELL)), (0, 0))
originals = {tile["id"]: tile for tile in tileset["tiles"]}
tileset["tiles"] = [tile for tile in tileset["tiles"] if tile["id"] < first_new]
for number in range(extra_rows * COLUMNS):
    tile, like, properties = new_tiles[number] if number < len(new_tiles) else (None, None, {})
    described = {"collides": False, **properties}
    entry = {
        "properties": [
            {"name": name, "type": "bool", "value": value}
            for name, value in sorted(described.items())
            if value or name == "collides"
        ]
    }
    # A trimmed tree blocks exactly as the tree it was cut from.
    tileset["tiles"].append({**entry, **originals.get(like, {}), "id": first_new + number})
    if tile is None:
        continue
    left, top = number % COLUMNS * CELL, (BASE_ROWS + number // COLUMNS) * CELL
    # Repeat the border pixels into the 1px gutter, like every other atlas tile.
    sheet.paste(tile.resize((CELL, CELL), Image.NEAREST), (left, top))
    sheet.paste(tile.crop((0, 0, TILE, 1)), (left + 1, top))
    sheet.paste(tile.crop((0, TILE - 1, TILE, TILE)), (left + 1, top + CELL - 1))
    sheet.paste(tile.crop((0, 0, 1, TILE)), (left, top + 1))
    sheet.paste(tile.crop((TILE - 1, 0, TILE, TILE)), (left + CELL - 1, top + 1))
    for cx, sx in ((0, 0), (CELL - 1, TILE - 1)):
        for cy, sy in ((0, 0), (CELL - 1, TILE - 1)):
            sheet.putpixel((left + cx, top + cy), tile.getpixel((sx, sy)))
    sheet.paste(tile, (left + 1, top + 1))
sheet.save(ATLAS, optimize=True)
tileset.update(imageheight=sheet.height, tilecount=first_new + extra_rows * COLUMNS)

zones = []
next_id = map_data.get("nextobjectid", 1)
for y in range(rows):
    x = 0
    while x < columns:
        if (x, y) not in WATER:
            x += 1
            continue
        start = x
        while (x, y) in WATER:
            x += 1
        zones.append(
            {
                "height": TILE,
                "id": next_id + len(zones),
                "name": f"winter-northwest-water-{len(zones) + 1}",
                "rotation": 0,
                "type": "fishing-water",
                "visible": True,
                "width": (x - start) * TILE,
                "x": start * TILE,
                "y": y * TILE,
            }
        )
map_data["layers"].append(
    {
        "draworder": "topdown",
        "id": max(layer["id"] for layer in map_data["layers"]) + 1,
        "name": "FishingZones",
        "objects": zones,
        "opacity": 1,
        "type": "objectgroup",
        "visible": True,
        "x": 0,
        "y": 0,
    }
)
map_data["nextobjectid"] = next_id + len(zones)
map_data["nextlayerid"] = map_data["layers"][-1]["id"] + 1
MAP.write_text(json.dumps(map_data, ensure_ascii=False, indent=2) + "\n")
print(f"{len(WATER)} water tiles, {len(felled)} forest tiles removed, {len(new_tiles)} new atlas tiles.")
