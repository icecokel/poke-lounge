#!/usr/bin/env python3
"""Extract the Johto half of the HG trainer card's badge page from a read-only local Korean ROM.

Everything comes from NARC a/0/4/9 (NARC_a_0_4_9 = 49), read by pret/pokeheartgold
overlay_trainer_card_main (ov51):

Badges (sprites). ov51_021E7FC4 lists the main-screen sprite resources as character 46,
palette 30, cells 58 and animations 59; ov51_021E78F8 loads palette 30 as their OBJ palette.
ov51_021E7AF4 makes one sprite per badge and starts animation sequence i ("johto0".."johto7",
BADGE_ZEPHYR..BADGE_RISING), whose first frame faces the viewer: one 32x32 4bpp object that
names its palette row in OAM attribute 2 (row 0 for Johto) and is centred on the
ov51_021E801C position, (96 + 48 * column, 48 + 40 * row). Members 32..39 (ov51_021E7FDC) are
shine-state palettes that the overlay loads but never uses (it only frees them,
ov51_021E7CA4), so they are not drawn.

Page (BG). The badge page is text BG character 43 (0x2b) with screen 52 (0x34), coloured by
palette 28 (0x1c, GX_LoadBGPltt). Its Johto band holds the league emblem (also in screen 53,
copied in with CopyToBgTilemapRect) and the eight leaders' face cards in gym order. The band is
plain stripes, so its background is one column repeated; the emblem and cards are cut out with
their surrounding band pixels made transparent. A Bulbapedia capture of the page
(Trainer_Card_HGSS_2Star) lines up with this render at offset (0, 0).
"""
import argparse
import hashlib
import struct
from pathlib import Path

from ndspy.narc import NARC
from ndspy.rom import NintendoDSRom
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ROM_SHA1 = "5834fb3a2d751c48501d47d6a56898d7af6ccf9e"
NARC_PATH = "a/0/4/9"
CHARACTER, PALETTE, CELLS, ANIMATIONS = 46, 30, 58, 59
PAGE_CHARACTER, PAGE_SCREEN, PAGE_PALETTE = 43, 52, 28
# Johto band rows on the page, and where its parts sit relative to the band's top-left corner.
BAND_TOP, BAND_HEIGHT, BAND_COLUMN = 17, 86, 250
EMBLEM_BOX = (0, 7, 56, 79)
CARD_SIZE, CARD_ORIGIN, CARD_STEP = (42, 36), (55, 6), (48, 40)
LEADERS = ["falkner", "bugsy", "whitney", "morty", "chuck", "jasmine", "pryce", "clair"]
# Badge order follows the gym order (GYM_TRAINERS): Falkner, Bugsy, Whitney, Morty, Chuck,
# Jasmine, Pryce, Clair.
BADGES = ["zephyr", "hive", "plain", "fog", "storm", "mineral", "glacier", "rising"]
# Every badge sits inside this part of its 32x32 sprite; cropping all eight to the same box
# drops the empty border and keeps them aligned at the original pixel size.
CROP = (4, 4, 28, 28)
DESTINATION = ROOT / "apps/web/public/assets/poke-lounge/league/badges"
CARD_DESTINATION = ROOT / "apps/web/public/assets/poke-lounge/league/trainer-card"


def blocks(data):
    header_size, count = struct.unpack_from("<HH", data, 12)
    offset, found = header_size, {}
    for _ in range(count):
        magic, size = data[offset : offset + 4], struct.unpack_from("<I", data, offset + 4)[0]
        found[magic] = offset + 8
        offset += size
    return found


def labels(data):
    start = blocks(data)[b"LBAL"]
    size = struct.unpack_from("<I", data, start - 4)[0] - 8
    body = data[start : start + size]
    offsets = []
    while len(offsets) * 4 < len(body):
        value = struct.unpack_from("<I", body, len(offsets) * 4)[0]
        if value >= len(body) or (offsets and value <= offsets[-1]):
            break
        offsets.append(value)
    strings = body[len(offsets) * 4 :]
    return [strings[o : strings.index(b"\0", o)].decode() for o in offsets]


def palette(data, index):
    start = blocks(data)[b"TTLP"]
    offset = start + struct.unpack_from("<I", data, start + 12)[0]
    colours = []
    for slot in range(16):
        value = struct.unpack_from("<H", data, offset + index * 32 + slot * 2)[0]
        rgb = tuple((value >> shift & 31) * 255 // 31 for shift in (0, 5, 10))
        colours.append((0, 0, 0, 0) if slot == 0 else (*rgb, 255))
    return colours


def first_cell(animations, sequence):
    start = blocks(animations)[b"KNBA"]
    count, _, sequences, frames, frame_data = struct.unpack_from("<HHIII", animations, start)
    if sequence >= count:
        raise ValueError(f"Missing animation sequence {sequence}")
    entry = start + sequences + sequence * 16
    _, _, kind, _, frame_offset = struct.unpack_from("<HHIII", animations, entry)
    if kind & 0xFFFF != 0:
        raise ValueError("Unexpected animation frame type")
    data_offset = struct.unpack_from("<I", animations, start + frames + frame_offset)[0]
    return struct.unpack_from("<H", animations, start + frame_data + data_offset)[0]


def render_cell(cells, character, index, palettes):
    start = blocks(cells)[b"KBEC"]
    count, extended, cell_offset, mapping, _ = struct.unpack_from("<HHIII", cells, start)
    if extended:
        raise ValueError("Unexpected extended cell bank")
    objects, _, object_offset = struct.unpack_from("<HHI", cells, start + cell_offset + index * 8)
    oam = start + cell_offset + count * 8 + object_offset
    attr0, attr1, attr2 = struct.unpack_from("<HHH", cells, oam)
    # One square 32x32 4bpp object, unflipped, drawn from its centre.
    if objects != 1 or attr0 >> 13 != 0 or attr1 >> 12 != 0b1000:
        raise ValueError(f"Unexpected badge cell {index}")
    tiles_start = blocks(character)[b"RAHC"]
    if struct.unpack_from("<I", character, tiles_start + 4)[0] != 3:
        raise ValueError("Unexpected character depth")
    tiles = character[tiles_start + 24 :]
    base = (attr2 & 0x3FF) << (5 + mapping)
    colours = palette(palettes, attr2 >> 12)
    image = Image.new("RGBA", (32, 32))
    for tile in range(16):
        for y in range(8):
            for x in range(8):
                byte = tiles[base + tile * 32 + y * 4 + x // 2]
                value = byte >> 4 if x & 1 else byte & 15
                image.putpixel((tile % 4 * 8 + x, tile // 4 * 8 + y), colours[value])
    return image


def render_page(character, screen, palettes):
    tiles_start = blocks(character)[b"RAHC"]
    if struct.unpack_from("<I", character, tiles_start + 4)[0] != 3:
        raise ValueError("Unexpected page character depth")
    tiles = character[tiles_start + 24 :]
    start = blocks(screen)[b"NRCS"]
    width, height, mode, size = struct.unpack_from("<HHII", screen, start)
    if (width, height, mode) != (256, 192, 0):
        raise ValueError("Unexpected page screen")
    rows = [palette(palettes, row) for row in range(16)]
    image = Image.new("RGBA", (width, height))
    pixels = image.load()
    for index, entry in enumerate(struct.unpack_from(f"<{size // 2}H", screen, start + 12)):
        tile, flip_x, flip_y, row = entry & 0x3FF, entry >> 10 & 1, entry >> 11 & 1, entry >> 12
        for y in range(8):
            for x in range(8):
                source_x, source_y = 7 - x if flip_x else x, 7 - y if flip_y else y
                byte = tiles[tile * 32 + source_y * 4 + source_x // 2]
                value = byte >> 4 if source_x & 1 else byte & 15
                pixels[index % 32 * 8 + x, index // 32 * 8 + y] = rows[row][value]
    return image


def cut_out(band, background, box):
    """Crop a part of the band, clearing the band pixels connected to the crop's edge."""
    image = band.crop(box)
    pixels = image.load()
    width, height = image.size
    left, top = box[:2]
    pending = [(x, y) for x in range(width) for y in (0, height - 1)]
    pending += [(x, y) for y in range(height) for x in (0, width - 1)]
    seen = set()
    while pending:
        x, y = pending.pop()
        if (x, y) in seen or not (0 <= x < width and 0 <= y < height):
            continue
        seen.add((x, y))
        if pixels[x, y] != background[top + y]:
            continue
        pixels[x, y] = (0, 0, 0, 0)
        pending += [(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)]
    return image


def extract_page(files):
    page = render_page(files[PAGE_CHARACTER], files[PAGE_SCREEN], files[PAGE_PALETTE])
    band = page.crop((0, BAND_TOP, 256, BAND_TOP + BAND_HEIGHT))
    background = [band.getpixel((BAND_COLUMN, y)) for y in range(BAND_HEIGHT)]
    if any(colour[3] == 0 for colour in background):
        raise ValueError("Unexpected transparent band")
    strip = Image.new("RGBA", (1, BAND_HEIGHT))
    strip.putdata(background)
    parts = {"band": strip, "emblem": cut_out(band, background, EMBLEM_BOX)}
    for index, leader in enumerate(LEADERS):
        x = CARD_ORIGIN[0] + index % 4 * CARD_STEP[0]
        y = CARD_ORIGIN[1] + index // 4 * CARD_STEP[1]
        box = (x, y, x + CARD_SIZE[0], y + CARD_SIZE[1])
        parts[f"faces/{leader}"] = cut_out(band, background, box)
    for name, image in parts.items():
        destination = CARD_DESTINATION / f"{name}.png"
        destination.parent.mkdir(parents=True, exist_ok=True)
        image.save(destination, optimize=True)
        print(f"{destination.relative_to(ROOT)} {image.size[0]}x{image.size[1]}")
    return band


def extract(path, preview):
    raw = path.read_bytes()
    if hashlib.sha1(raw).hexdigest() != ROM_SHA1:
        raise ValueError("Unexpected ROM SHA-1")
    archive = NARC(NintendoDSRom(raw).getFileByName(NARC_PATH))
    files = [bytes(member) for member in archive.files]
    character, cells, animations = files[CHARACTER], files[CELLS], files[ANIMATIONS]
    magics = (character[:4], files[PALETTE][:4], cells[:4], animations[:4])
    if magics != (b"RGCN", b"RLCN", b"RECN", b"RNAN"):
        raise ValueError("Unexpected badge resources")
    if labels(animations)[:8] != [f"johto{index}" for index in range(8)]:
        raise ValueError("Unexpected badge animation labels")
    DESTINATION.mkdir(parents=True, exist_ok=True)
    images = []
    for index, name in enumerate(BADGES):
        image = render_cell(cells, character, first_cell(animations, index), files[PALETTE])
        bounds = image.getbbox()
        left, top, right, bottom = bounds or (0, 0, 32, 32)
        if left < CROP[0] or top < CROP[1] or right > CROP[2] or bottom > CROP[3]:
            raise ValueError(f"{name} badge leaves the crop: {bounds}")
        image = image.crop(CROP)
        destination = DESTINATION / f"{name}.png"
        image.save(destination, optimize=True)
        images.append(image)
        print(f"{destination.relative_to(ROOT)} {image.size[0]}x{image.size[1]}")
    band = extract_page(files)
    if preview:
        sheet = band.copy()
        for index, image in enumerate(images):
            # Sprites are centred on (96 + 48 * column, 48 + 40 * row) on the page.
            x = 96 + index % 4 * 48 - 16 + CROP[0]
            y = 48 + index // 4 * 40 - BAND_TOP - 16 + CROP[1]
            sheet.alpha_composite(image, (x, y))
        preview.parent.mkdir(parents=True, exist_ok=True)
        sheet.resize((sheet.width * 3, sheet.height * 3), Image.Resampling.NEAREST).save(preview)
        print(preview)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("rom", type=Path)
    parser.add_argument(
        "--preview", type=Path, nargs="?", const=ROOT / "output/league-badges/johto-band.png"
    )
    args = parser.parse_args()
    extract(args.rom, args.preview)
