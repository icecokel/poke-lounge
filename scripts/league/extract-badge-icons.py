#!/usr/bin/env python3
"""Extract the eight Johto badge pictures from a read-only local Korean HG ROM.

pret/pokeheartgold overlay_trainer_card_main (ov51): the trainer card's badge sprites come from
NARC a/0/4/9 (NARC_a_0_4_9 = 49). ov51_021E7FC4 lists the main-screen sprite resources as
character 46, palette 30, cells 58 and animations 59; animation sequence i ("johto0".."johto7")
spins badge i (BADGE_ZEPHYR..BADGE_RISING), and its first frame is the badge facing the viewer.
Palette 30 is blank: ov51_021E7FDC loads each badge's colours from members 32..39, one palette
per shine state, where state 1 is the colour of a newly earned badge (0 is the polished sparkle,
2 and 3 are tarnished).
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
CHARACTER, CELLS, ANIMATIONS, FIRST_BADGE_PALETTE = 46, 58, 59, 32
SHINE_STATE = 1
# Badge order follows the gym order (GYM_TRAINERS): Falkner, Bugsy, Whitney, Morty, Chuck,
# Jasmine, Pryce, Clair.
BADGES = ["zephyr", "hive", "plain", "fog", "storm", "mineral", "glacier", "rising"]
# Every badge sits inside this part of its 32x32 sprite; cropping all eight to the same box
# drops the empty border and keeps them aligned at the original pixel size.
CROP = (4, 4, 28, 28)
DESTINATION = ROOT / "apps/web/public/assets/poke-lounge/league/badges"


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


def render_cell(cells, character, index, colours):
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
    image = Image.new("RGBA", (32, 32))
    for tile in range(16):
        for y in range(8):
            for x in range(8):
                byte = tiles[base + tile * 32 + y * 4 + x // 2]
                value = byte >> 4 if x & 1 else byte & 15
                image.putpixel((tile % 4 * 8 + x, tile // 4 * 8 + y), colours[value])
    return image


def extract(path, preview):
    raw = path.read_bytes()
    if hashlib.sha1(raw).hexdigest() != ROM_SHA1:
        raise ValueError("Unexpected ROM SHA-1")
    archive = NARC(NintendoDSRom(raw).getFileByName(NARC_PATH))
    files = [bytes(member) for member in archive.files]
    character, cells, animations = files[CHARACTER], files[CELLS], files[ANIMATIONS]
    if (character[:4], cells[:4], animations[:4]) != (b"RGCN", b"RECN", b"RNAN"):
        raise ValueError("Unexpected badge resources")
    if labels(animations)[:8] != [f"johto{index}" for index in range(8)]:
        raise ValueError("Unexpected badge animation labels")
    DESTINATION.mkdir(parents=True, exist_ok=True)
    images = []
    for index, name in enumerate(BADGES):
        colours = palette(files[FIRST_BADGE_PALETTE + index], SHINE_STATE)
        image = render_cell(cells, character, first_cell(animations, index), colours)
        bounds = image.getbbox()
        left, top, right, bottom = bounds or (0, 0, 32, 32)
        if left < CROP[0] or top < CROP[1] or right > CROP[2] or bottom > CROP[3]:
            raise ValueError(f"{name} badge leaves the crop: {bounds}")
        image = image.crop(CROP)
        destination = DESTINATION / f"{name}.png"
        image.save(destination, optimize=True)
        images.append(image)
        print(f"{destination.relative_to(ROOT)} {image.size[0]}x{image.size[1]}")
    if preview:
        width, height = images[0].size
        sheet = Image.new("RGBA", (width * 8, height), (0, 0, 0, 0))
        for index, image in enumerate(images):
            sheet.alpha_composite(image, (index * width, 0))
        preview.parent.mkdir(parents=True, exist_ok=True)
        sheet.resize((sheet.width * 4, sheet.height * 4), Image.Resampling.NEAREST).save(preview)
        print(preview)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("rom", type=Path)
    parser.add_argument(
        "--preview", type=Path, nargs="?", const=ROOT / "output/league-badges/badges.png"
    )
    args = parser.parse_args()
    extract(args.rom, args.preview)
