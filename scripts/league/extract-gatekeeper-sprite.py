#!/usr/bin/env python3
"""Extract the League Plateau gatekeeper's front frame from a read-only local Korean HG ROM."""
import argparse
import hashlib
from pathlib import Path
import runpy
from ndspy import color
from ndspy.narc import NARC
from ndspy.rom import NintendoDSRom

ROOT = Path(__file__).resolve().parents[2]
ROM_SHA1 = runpy.run_path(str(ROOT / "scripts/poke-lounge/rom_constants.py"))["ROM_SHA1"]
# ROM a/0/8/1 member 37 holds the policeman's 16 walking frames; frame 5 faces the viewer.
MEMBER, NAME, FRAME = 37, "policeman", 5


def extract(path):
    raw = path.read_bytes()
    if hashlib.sha1(raw).hexdigest() != ROM_SHA1:
        raise ValueError("Unexpected ROM SHA-1")
    archive = NARC(NintendoDSRom(raw).getFileByName("a/0/8/1"))
    decode = runpy.run_path(str(ROOT / "scripts/poke-lounge/nsbtx_textures.py"))["decode_member"]
    color.prepareLUTs()
    textures, palettes = decode(bytes(archive.files[MEMBER]))
    image = textures[f"{NAME}.{FRAME}"].renderAsImage(next(iter(palettes.values()))).convert("RGBA")
    if image.size != (32, 32):
        raise ValueError(f"Unexpected sprite size: {image.size}")
    # Transparent pixels keep no colour, as in the other extracted field sprites.
    image.putdata([pixel if pixel[3] else (0, 0, 0, 0) for pixel in image.getdata()])
    destination = ROOT / f"apps/web/public/assets/poke-lounge/textures/a_0_8_1_{MEMBER:04d}/{NAME}_{FRAME}.png"
    destination.parent.mkdir(parents=True, exist_ok=True)
    image.save(destination, optimize=True)
    print(destination)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("rom", type=Path)
    extract(parser.parse_args().rom)
