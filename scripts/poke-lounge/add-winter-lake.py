#!/usr/bin/env python3
"""Fills the winter town's north-west corner with water and lays the road along its shore.

Usage: add-winter-lake.py <extracted HeartGold texture directory>

The corner was left as open snow for this. Water comes from the game's own sea textures (the
`sea_un` floor with the first `sea_on` wave frame over it) and is painted on the ground art inside
a curved shore; the road that used to stop short of it now runs along the south shore. Only the
ground tiles that changed get new atlas tiles. Forest standing in the water is removed, an
invisible blocking tile on the structure layer keeps trainers out of it, and FishingZones
rectangles let them fish from the bank (see FIELD_LAYERS.md).
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
MAP = ROOT / "apps/web/public/maps/pokemmo-reference/winter-town.json"
ATLAS = ROOT / "apps/web/public/assets/poke-lounge/world/winter/town-atlas.png"
TILE, CELL, COLUMNS, BASE_ROWS = 32, 34, 24, 72
# The shore, clockwise from the map's corner, in map pixels.
SHORE = [(0, 0), (455, 0), (454, 51), (443, 77), (436, 89), (435, 107), (425, 132), (415, 148),
         (385, 158), (327, 164), (260, 167), (168, 164), (0, 180)]  # fmt: skip
# The lakeside road: from the old road's end it follows the south shore, then turns up the east
# shore to meet the road by the big tree.
ROAD = [(62, 202), (64, 192), (112, 184), (130, 168), (188, 167), (204, 177), (260, 178), (327, 175), (385, 169),
        (418, 157), (433, 139), (441, 116), (462, 110), (466, 150), (448, 174), (420, 190),
        (385, 200), (327, 207), (260, 209), (200, 208), (192, 216), (128, 216), (118, 208),
        (76, 212)]  # fmt: skip
# What stood where the road now runs: a lone tree, and a bush the water cut in half.
CLEARED = ((12, 4), (13, 4), (12, 5), (13, 5), (1, 5), (2, 5))
# A stretch of plain road to take the earth texture from.
EARTH = (560, 368, 592, 400)
SHORE_LINE = (169, 222, 255, 255)
# How many pixels to trim along a tree edge the water cut, so it reads as foliage.
RAGGED = (3, 1, 2, 4, 2, 0, 1, 3, 5, 2, 1, 0, 2, 4, 3, 1)


def smooth(points):
    """A closed outline through the points, rounded like the hand-drawn roads."""
    track = []
    for i in range(len(points)):
        a, b, c, d = (points[(i + k) % len(points)] for k in (-1, 0, 1, 2))
        for step in range(8):
            t = step / 8
            track.append(tuple(
                0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t
                       + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3)
                for k in (0, 1)
            ))  # fmt: skip
    return track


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


def cell_box(cell):
    x, y = cell % columns * TILE, cell // columns * TILE
    return (x, y, x + TILE, y + TILE)


ground_ids = layers["Below Player"]["data"]
structures = layers["World"]["data"]
before = Image.new("RGBA", size)
for cell, gid in enumerate(ground_ids):
    before.paste(read_tile(gid - first_gid), cell_box(cell)[:2])

# Road first, then water over it, so the shore is one clean line.
ground = before.copy()
road_mask = Image.new("L", size, 0)
ImageDraw.Draw(road_mask).polygon(smooth(ROAD), fill=255)
earth = Image.new("RGBA", size)
patch = before.crop(EARTH)
# Shuffle small blocks of it so the copy shows no repeat and no seams.
blocks = [patch.crop((x, y, x + 4, y + 4)) for y in range(0, patch.height, 4) for x in range(0, patch.width, 4)]
for y in range(0, size[1], 4):
    for x in range(0, size[0], 4):
        earth.paste(blocks[(x * 7 + y * 13 + x * y // 16) % len(blocks)], (x, y))
ground.paste(earth, (0, 0), road_mask)

# Water stops a few pixels inside the outline, leaving a strip of snowy bank.
outline = Image.new("L", size, 0)
ImageDraw.Draw(outline).polygon(SHORE, fill=255)
bank = Image.new("L", (size[0] + 32, size[1] + 32), 255)
bank.paste(outline, (16, 16))
water_mask = bank.filter(ImageFilter.MinFilter(13)).crop((16, 16, size[0] + 16, size[1] + 16))
water = Image.new("RGBA", size)
for y in range(0, size[1], TILE):
    for x in range(0, size[0], TILE):
        water.paste(water_tile, (x, y))
ground.paste(water, (0, 0), water_mask)
shore_line = ImageChops.subtract(water_mask, water_mask.filter(ImageFilter.MinFilter(5)))
ground.paste(Image.new("RGBA", size, SHORE_LINE), (0, 0), shore_line)

new_tiles = []


def add_tile(tile, like=None):
    new_tiles.append((tile, like))
    return first_gid + first_new + len(new_tiles) - 1


for cell in range(columns * rows):
    box = cell_box(cell)
    if before.crop(box).tobytes() != ground.crop(box).tobytes():
        ground_ids[cell] = add_tile(ground.crop(box))

# A tile is water when most of it is: trainers stand on the bank, never in the lake.
wet = {
    cell
    for cell in range(columns * rows)
    if sum(water_mask.crop(cell_box(cell)).getdata()) >= 255 * TILE * TILE / 2
}
for x, y in CLEARED:
    structures[y * columns + x] = 0
    layers["Above Player"]["data"][y * columns + x] = 0
felled = {cell for cell in wet if structures[cell]}
for cell in wet:
    layers["Above Player"]["data"][cell] = 0
# Trees left beside the water lose the straight edge where their neighbour was cut away.
sides = {-columns: "top", -1: "left", columns: "bottom", 1: "right"}
for cell in range(columns * rows):
    if cell in wet or not structures[cell]:
        continue
    cut = [side for step, side in sides.items() if cell + step in felled]
    if not cut:
        continue
    source = structures[cell] - first_gid
    tile = read_tile(source)
    if sum(1 for pixel in tile.getdata() if pixel[3]) < 120:
        structures[cell] = 0  # only scraps of a felled bush or branch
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
    structures[cell] = add_tile(tile, like=source)
barrier = add_tile(Image.new("RGBA", (TILE, TILE)))
for cell in wet:
    structures[cell] = barrier

extra_rows = -(-len(new_tiles) // COLUMNS)
sheet = Image.new("RGBA", (atlas.width, BASE_ROWS * CELL + extra_rows * CELL))
sheet.paste(atlas.crop((0, 0, atlas.width, BASE_ROWS * CELL)), (0, 0))
originals = {tile["id"]: tile for tile in tileset["tiles"]}
tileset["tiles"] = [tile for tile in tileset["tiles"] if tile["id"] < first_new]
for index, (tile, like) in enumerate(new_tiles):
    left, top = index % COLUMNS * CELL, (BASE_ROWS + index // COLUMNS) * CELL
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
    tile_id = first_new + index
    blocks = {"properties": [{"name": "collides", "type": "bool", "value": False}]}
    if first_gid + tile_id == barrier:
        blocks["properties"][0]["value"] = True
    # A trimmed tree blocks exactly as the tree it was cut from.
    tileset["tiles"].append({**blocks, **originals.get(like, {}), "id": tile_id})
for tile_id in range(first_new + len(new_tiles), first_new + extra_rows * COLUMNS):
    tileset["tiles"].append(
        {"id": tile_id, "properties": [{"name": "collides", "type": "bool", "value": False}]}
    )
sheet.save(ATLAS, optimize=True)
tileset.update(imageheight=sheet.height, tilecount=first_new + extra_rows * COLUMNS)

zones = []
next_id = map_data.get("nextobjectid", 1)
for y in range(rows):
    x = 0
    while x < columns:
        if y * columns + x not in wet:
            x += 1
            continue
        start = x
        while x < columns and y * columns + x in wet:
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
print(f"{len(wet)} water tiles, {len(felled)} forest tiles removed, {len(new_tiles)} new atlas tiles.")
