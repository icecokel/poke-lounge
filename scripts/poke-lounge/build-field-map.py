#!/usr/bin/env python3
"""Builds a field map from its data: which terrain each tile is, and which object stands where.

Usage: build-field-map.py [map folder under scripts/poke-lounge/field-maps, default winter-town]

A map folder holds `map.json` (the tile grid, object placements and points of interest),
`assets.json` (what each terrain and object looks like and whether it blocks) and `assets/`.
This script maps those assets onto the grid and writes the map file and tile atlas the game
loads. Never edit those two outputs by hand: change the data and build again. FIELD_LAYERS.md
has the rules; `pnpm check:field-map` fails when the outputs are older than the data.
"""
import hashlib
import json
import sys
from pathlib import Path
from random import Random

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SOURCE = Path(__file__).resolve().parent / "field-maps" / (sys.argv[1] if len(sys.argv) > 1 else "winter-town")
ATLAS_COLUMNS = 24
LAYER_IDS = {"Below Player": 1, "World": 2, "Above Player": 3, "Ground Leaves": 9}

data = json.loads((SOURCE / "map.json").read_text())
assets = json.loads((SOURCE / "assets.json").read_text())
columns, rows, TILE = data["columns"], data["rows"], data["tileSize"]
size = (columns * TILE, rows * TILE)
every_cell = [(x, y) for y in range(rows) for x in range(columns)]
legend = data["legend"]
assert len(data["cells"]) == rows and all(len(row) == columns for row in data["cells"])


def image(name):
    return Image.open(SOURCE / "assets" / name).convert("RGBA")


def box(cell):
    return (cell[0] * TILE, cell[1] * TILE, (cell[0] + 1) * TILE, (cell[1] + 1) * TILE)


def cells_where(key, value):
    return {cell for cell in every_cell if legend[data["cells"][cell[1]][cell[0]]].get(key) == value}


def surface(terrain):
    """A terrain's texture laid over the whole map, repeating in map coordinates."""
    pattern = image(terrain["texture"])
    if terrain.get("mirrored"):
        patch, (w, h) = pattern, pattern.size
        pattern = Image.new("RGBA", (w * 2, h * 2))
        pattern.paste(patch, (0, 0))
        pattern.paste(patch.transpose(Image.FLIP_LEFT_RIGHT), (w, 0))
        pattern.paste(patch.transpose(Image.FLIP_TOP_BOTTOM), (0, h))
        pattern.paste(patch.transpose(Image.FLIP_LEFT_RIGHT).transpose(Image.FLIP_TOP_BOTTOM), (w, h))
    whole = Image.new("RGBA", size)
    for y in range(0, size[1], pattern.height):
        for x in range(0, size[0], pattern.width):
            whole.paste(pattern, (x, y))
    return whole


# The same wear the town's roads have always had (generate-autumn-map.py): tiles decide where a
# terrain is, and only its outline is roughened, by a fixed noise and the grain of the old meadow.
grain = surface({"texture": assets["edgeGrain"], "mirrored": True})
noise_source = Random(241024)
noise = Image.new("L", (columns * 2 + 1, rows * 2 + 1))
noise.putdata([noise_source.randrange(32, 225) for _ in range(noise.width * noise.height)])
noise = noise.resize(size, Image.BICUBIC)


def worn(terrain_cells):
    mask = Image.new("L", size)
    draw = ImageDraw.Draw(mask)
    for cell in terrain_cells:
        draw.rectangle((*box(cell)[:2], box(cell)[2] - 1, box(cell)[3] - 1), fill=255)
    soft = mask.filter(ImageFilter.GaussianBlur(6))
    rounded = Image.frombytes("L", size, bytes(
        255 if alpha >= 128 + (level - 128) * 0.5 else 0
        for alpha, level in zip(soft.getdata(), noise.getdata())
    ))  # fmt: skip
    edge = rounded.filter(ImageFilter.GaussianBlur(1.6))
    edge.putdata([
        255 if alpha == 255
        else min(255, max(0, (alpha - 170 + (pixel[1] - 150) * 3) * 5)) if inside else 0
        for alpha, inside, pixel in zip(edge.getdata(), rounded.getdata(), grain.getdata())
    ])  # fmt: skip
    return edge.point(lambda alpha: 255 if alpha >= 128 else 0)


# Terrains are painted in the order assets.json lists them, each over the ones before.
ground = Image.new("RGBA", size)
blocked, zone_cells, tile_property = set(), {}, {}
for terrain in assets["terrains"]:
    terrain_cells = cells_where("terrain", terrain["name"])
    mask = worn(terrain_cells) if terrain.get("edge") == "worn" else Image.new("L", size, 255)
    ground.paste(surface(terrain), (0, 0), mask)
    if "shoreline" in terrain:
        inner = mask.filter(ImageFilter.MinFilter(5))
        line = Image.new("L", size)
        line.putdata([255 if a and not b else 0 for a, b in zip(mask.getdata(), inner.getdata())])
        ground.paste(Image.new("RGBA", size, terrain["shoreline"]), (0, 0), line)
    if terrain.get("blocks"):
        blocked |= terrain_cells
    if "zone" in terrain:
        zone_cells.setdefault(terrain["zone"], set()).update(terrain_cells)
    if "tileProperty" in terrain:
        tile_property.update({cell: terrain["tileProperty"] for cell in terrain_cells})
for name in assets["zones"]:
    zone_cells.setdefault(name, set()).update(cells_where("zone", name))

tiles, tile_ids = [], {}


def tile_id(art, **properties):
    """The atlas tile with this art and behaviour, added once however many tiles use it."""
    key = (art.tobytes(), json.dumps(properties, sort_keys=True))
    if key not in tile_ids:
        tile_ids[key] = len(tiles) + 1
        tiles.append((art, properties))
    return tile_ids[key]


layers = {name: [0] * (columns * rows) for name in LAYER_IDS}
for index, cell in enumerate(every_cell):
    extra = {tile_property[cell]: True} if cell in tile_property else {}
    layers["Below Player"][index] = tile_id(ground.crop(box(cell)), **extra)

empty = Image.new("RGBA", (TILE, TILE))
for placement in data["objects"]:
    thing = assets["objects"][placement["asset"]]
    art = image(thing["image"])
    overhead = image(thing["overhead"]) if "overhead" in thing else None
    for dy, row in enumerate(thing["blocks"]):
        for dx, mark in enumerate(row):
            cell = (placement["at"][0] + dx, placement["at"][1] + dy)
            index = cell[1] * columns + cell[0]
            piece = art.crop(box((dx, dy)))
            if piece.getbbox() or mark == "#":
                assert not layers["World"][index], f"two objects share tile {cell}"
                hitbox = thing.get("hitboxes", {}).get(f"{dx},{dy}")
                extra = {"hitbox": hitbox} if hitbox else {}
                layers["World"][index] = tile_id(piece, collides=mark == "#", **extra)
            if overhead and overhead.crop(box((dx, dy))).getbbox():
                assert not layers["Above Player"][index], f"two objects overhang tile {cell}"
                layers["Above Player"][index] = tile_id(overhead.crop(box((dx, dy))))
for cell in blocked:
    index = cell[1] * columns + cell[0]
    assert not layers["World"][index], f"an object stands on blocked tile {cell}"
    layers["World"][index] = tile_id(empty, collides=True)

# The atlas keeps a 1px copy of each tile's border around it so scaling never shows a seam.
CELL = TILE + 2
sheet = Image.new("RGBA", (ATLAS_COLUMNS * CELL, -(-len(tiles) // ATLAS_COLUMNS) * CELL))
described = []
for number, (art, properties) in enumerate(tiles):
    left, top = number % ATLAS_COLUMNS * CELL, number // ATLAS_COLUMNS * CELL
    sheet.paste(art.resize((CELL, CELL), Image.NEAREST), (left, top))
    sheet.paste(art.crop((0, 0, TILE, 1)), (left + 1, top))
    sheet.paste(art.crop((0, TILE - 1, TILE, TILE)), (left + 1, top + CELL - 1))
    sheet.paste(art.crop((0, 0, 1, TILE)), (left, top + 1))
    sheet.paste(art.crop((TILE - 1, 0, TILE, TILE)), (left + CELL - 1, top + 1))
    for cx, sx in ((0, 0), (CELL - 1, TILE - 1)):
        for cy, sy in ((0, 0), (CELL - 1, TILE - 1)):
            sheet.putpixel((left + cx, top + cy), art.getpixel((sx, sy)))
    sheet.paste(art, (left + 1, top + 1))
    hitbox = properties.pop("hitbox", None)
    entry = {
        "id": number,
        "properties": [
            {"name": name, "type": "bool", "value": value}
            for name, value in sorted({"collides": False, **properties}.items())
        ],
    }
    if hitbox:
        shape = {"id": 1, "name": "", "rotation": 0, "type": "", "visible": True, **hitbox}
        entry["objectgroup"] = {
            "draworder": "index",
            "name": "",
            "objects": [shape],
            "opacity": 1,
            "type": "objectgroup",
            "visible": True,
            "x": 0,
            "y": 0,
        }
    described.append(entry)
sheet.save(ROOT / data["output"]["atlas"], optimize=True)

next_id = max(o["id"] for layer in data["objectLayers"] for o in layer["objects"]) + 1
zone_layers = []
for name, zone in assets["zones"].items():
    zones = []
    for y in range(rows):
        x = 0
        while x < columns:
            start = x
            while (x, y) in zone_cells[name]:
                x += 1
            if x > start:
                zones.append(
                    {
                        "height": TILE,
                        "id": next_id,
                        "name": f"{zone['name']}-{len(zones) + 1}",
                        "rotation": 0,
                        "type": zone["type"],
                        "visible": True,
                        "width": (x - start) * TILE,
                        "x": start * TILE,
                        "y": y * TILE,
                    }
                )
                next_id += 1
            x += x == start
    zone_layers.append({"name": zone["layer"], "objects": zones})
object_layers = [*data["objectLayers"], *zone_layers]
layer_id = max(max(LAYER_IDS.values()), *(layer.get("id", 0) for layer in object_layers))
for layer in object_layers:
    if "id" not in layer:
        layer_id += 1
        layer.update(draworder="topdown", id=layer_id, opacity=1, type="objectgroup", visible=True, x=0, y=0)

# check-field-map.mjs computes the same digest to tell whether the data changed after this build.
sources = ["map.json", "assets.json", *(f"assets/{path.name}" for path in (SOURCE / "assets").glob("*.png"))]
digest = hashlib.sha256()
for name in sorted(sources):
    digest.update(name.encode() + b"\0" + (SOURCE / name).read_bytes())
tile_layer = lambda name: {
    "data": layers[name],
    "height": rows,
    "id": LAYER_IDS[name],
    "name": name,
    "opacity": 1,
    "type": "tilelayer",
    "visible": True,
    "width": columns,
    "x": 0,
    "y": 0,
}
built = {
    "compressionlevel": 0,
    "height": rows,
    "infinite": False,
    "layers": [
        tile_layer("Below Player"),
        tile_layer("World"),
        tile_layer("Above Player"),
        *object_layers,
        tile_layer("Ground Leaves"),
    ],
    "nextlayerid": layer_id + 1,
    "nextobjectid": next_id,
    "orientation": "orthogonal",
    "properties": [
        {"name": "edges", "type": "string", "value": "clamped"},
        {"name": "source", "type": "string", "value": SOURCE.relative_to(ROOT).as_posix()},
        {"name": "sourceHash", "type": "string", "value": digest.hexdigest()},
    ],
    "renderorder": "right-down",
    "tiledversion": "1.3.1",
    "tileheight": TILE,
    "tilesets": [
        {
            "columns": ATLAS_COLUMNS,
            "firstgid": 1,
            "image": data["output"]["atlasUrl"],
            "imageheight": sheet.height,
            "imagewidth": sheet.width,
            "margin": 1,
            "name": data["output"]["tileset"],
            "spacing": 2,
            "tilecount": len(tiles),
            "tileheight": TILE,
            "tiles": described,
            "tilewidth": TILE,
        }
    ],
    "tilewidth": TILE,
    "type": "map",
    "version": 1.2,
    "width": columns,
}
(ROOT / data["output"]["map"]).write_text(json.dumps(built, ensure_ascii=False, indent=2) + "\n")
print(f"{data['output']['map']}: {len(tiles)} tiles for {columns}x{rows}, {len(data['objects'])} objects.")
