#!/usr/bin/env python3
"""Extract one normal-palette follower sheet per species from the Korean HeartGold ROM."""
import argparse
import hashlib
import json
import runpy
import struct
from pathlib import Path

from ndspy import codeCompression, color
from ndspy.narc import NARC
from ndspy.rom import NintendoDSRom
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
DECODERS = ROOT / "scripts/poke-lounge"
DESTINATION = ROOT / "apps/web/public/assets/poke-lounge/league/followers"
MANIFEST = ROOT / "apps/web/src/features/league/growth/follower-sprites.json"
SPECIES_COUNT = 493
FIRST_MEMBER = 297
OFFSET_TABLE = 0xFF736
FRAME_NAMES = {
    32: tuple(f"tsure_poke.{index}" for index in (1, *range(10, 17))),
    64: tuple(f"tsure_poke.{index}" for index in range(1, 9)),
}


def extract(path: Path) -> None:
    raw = path.read_bytes()
    expected_sha1 = runpy.run_path(str(DECODERS / "rom_constants.py"))["ROM_SHA1"]
    if hashlib.sha1(raw).hexdigest() != expected_sha1:
        raise ValueError("Unexpected ROM SHA-1")
    rom = NintendoDSRom(raw)
    arm9 = codeCompression.decompress(rom.arm9)
    offsets = struct.unpack_from(f"<{SPECIES_COUNT}H", arm9, OFFSET_TABLE)
    if offsets[:4] != (0, 1, 2, 4) or offsets[-1] != 548 or any(
        first >= second for first, second in zip(offsets, offsets[1:])
    ):
        raise ValueError("Unexpected follower offset table")

    archive = NARC(rom.getFileByName("a/0/8/1"))
    decode = runpy.run_path(str(DECODERS / "generate-autumn-field.py"))["decode_member"]
    color.prepareLUTs()
    DESTINATION.mkdir(parents=True, exist_ok=True)
    large_species = []
    total_bytes = 0
    for species, offset in enumerate(offsets, start=1):
        # Offsets point to variant zero. Other variants are between consecutive offsets.
        textures, palettes = decode(bytes(archive.files[FIRST_MEMBER + offset]))
        if set(palettes) != {"tsure_poke0", "tsure_poke1"}:
            raise ValueError(f"Unexpected palettes for species {species}")
        size = textures["tsure_poke.1"].width
        frames = FRAME_NAMES.get(size)
        if tuple(textures) != frames:
            raise ValueError(f"Unexpected frame names or order for species {species}")
        if size == 64:
            large_species.append(species)
        # The archive order is up, down, left, right, with two poses each.
        sheet = Image.new("RGBA", (8 * size, size))
        for index, name in enumerate(frames):
            frame = textures[name].renderAsImage(palettes["tsure_poke0"]).convert("RGBA")
            if frame.size != (size, size) or frame.getchannel("A").getextrema() != (0, 255):
                raise ValueError(f"Unexpected frame dimensions or alpha for species {species}: {name}")
            sheet.paste(frame, (index * size, 0))
        output = DESTINATION / f"{species}.png"
        sheet.save(output, optimize=True)
        total_bytes += output.stat().st_size

    MANIFEST.write_text(
        "{\n"
        f'  "speciesCount": {SPECIES_COUNT},\n'
        '  "defaultFrameSize": 32,\n'
        '  "largeFrameSize": 64,\n'
        f'  "largeSpecies": {json.dumps(large_species)}\n'
        "}\n",
        encoding="utf-8",
    )
    print(f"{SPECIES_COUNT} follower sheets ({len(large_species)} large), {total_bytes:,} bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("rom", type=Path)
    args = parser.parse_args()
    extract(args.rom)
