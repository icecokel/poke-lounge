#!/usr/bin/env python3
"""Extract the Korean HeartGold TM, HM, and tutor compatibility tables."""
import argparse
import hashlib
import json
import runpy
import struct
from pathlib import Path

from ndspy import codeCompression
from ndspy.narc import NARC
from ndspy.rom import NintendoDSRom

ROOT = Path(__file__).resolve().parents[2]
DESTINATION = ROOT / "apps/web/public/game-data/lesson-data.json"
SPECIES_COUNT = 493
TM_COUNT = 92
HM_MOVE_IDS = (15, 19, 57, 70, 250, 249, 127, 431)
TUTOR_MOVE_COUNT = 52


def extract(path: Path) -> None:
    raw = path.read_bytes()
    sha1 = hashlib.sha1(raw).hexdigest()
    expected_sha1 = runpy.run_path(str(ROOT / "scripts/poke-lounge/rom_constants.py"))["ROM_SHA1"]
    if sha1 != expected_sha1:
        raise ValueError(f"Unexpected ROM SHA-1: {sha1}")
    rom = NintendoDSRom(raw)
    arm9 = codeCompression.decompress(rom.arm9)
    machine_moves = struct.unpack_from("<100H", arm9, 0x100778)
    overlay = rom.loadArm9Overlays({1})[1].data
    tutor_moves = [
        struct.unpack_from("<H", overlay, 0x23AE0 + index * 4)[0]
        for index in range(TUTOR_MOVE_COUNT)
    ]
    assert machine_moves[0] == 264, f"Unexpected TM01: {machine_moves[0]}"
    assert machine_moves[TM_COUNT:] == HM_MOVE_IDS, f"Unexpected HM order: {machine_moves[TM_COUNT:]}"
    assert (tutor_moves[0], tutor_moves[-1]) == (291, 29), f"Unexpected tutor endpoints: {tutor_moves}"

    tutor_table = rom.getFileByName("fielddata/wazaoshie/waza_oshie.bin")
    personal = NARC(rom.getFileByName("a/0/0/2")).files
    assert len(tutor_table) >= SPECIES_COUNT * 8
    assert len(personal) > SPECIES_COUNT
    tutor_compat = []
    machine_compat = []
    for species in range(1, SPECIES_COUNT + 1):
        tutor_offset = (species - 1) * 8
        tutor_compat.append(int.from_bytes(tutor_table[tutor_offset : tutor_offset + 8], "little"))
        # The personal NARC starts with an unused record at index zero.
        assert len(personal[species]) >= 0x29, f"Short personal record for species {species}"
        machine_compat.append(int.from_bytes(personal[species][0x1C:0x29], "little"))

    highest_tutor_bit = max(tutor_compat).bit_length() - 1
    assert highest_tutor_bit == 51, f"Unexpected highest tutor bit: {highest_tutor_bit}"
    tutor_counts = {species: bin(tutor_compat[species - 1]).count("1") for species in (25, 158, 6)}
    assert tutor_counts == {25: 10, 158: 12, 6: 13}, f"Unexpected tutor counts: {tutor_counts}"
    pikachu_hms = [
        machine_moves[index]
        for index in range(TM_COUNT, len(machine_moves))
        if machine_compat[25 - 1] & (1 << index)
    ]
    assert pikachu_hms == [70, 249], f"Unexpected Pikachu HMs: {pikachu_hms}"

    # Array index is species ID minus one. Hex strings preserve bits beyond JS's integer range.
    data = {
        "version": 1,
        "source": {"romSha1": sha1},
        "machineMoveIds": machine_moves,
        "tutorMoveIds": tutor_moves,
        "tutorCompat": [f"{bits:016x}" for bits in tutor_compat],
        "machineCompat": [f"{bits:026x}" for bits in machine_compat],
    }
    DESTINATION.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    print(f"ROM SHA-1: {sha1}; {SPECIES_COUNT} species")
    print(f"TM01: {machine_moves[0]}; HM order: {machine_moves[TM_COUNT:]}")
    print(f"Tutor endpoints: {tutor_moves[0]}, {tutor_moves[-1]}; highest bit: {highest_tutor_bit}")
    print(f"Tutor counts: {tutor_counts}; Pikachu HMs: {pikachu_hms}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("rom", type=Path)
    args = parser.parse_args()
    extract(args.rom)
