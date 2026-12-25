#!/usr/bin/env python3
"""Extract cries, league trainer sprites and Korean move/ability text from the local ROM."""
import hashlib
import importlib.util
import json
import struct
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

from ndspy.narc import NARC
from ndspy.rom import NintendoDSRom
from ndspy.soundArchive import SDAT
from PIL import Image

from rom_constants import ROM_SHA1

REPO_ROOT = Path(__file__).resolve().parents[2]
ROM_PATH = REPO_ROOT / "data/roms/포켓몬스터 하트골드(K).nds"
CRY_DIRECTORY = REPO_ROOT / "apps/web/public/assets/poke-lounge/audio/cries"
TRAINER_DIRECTORY = REPO_ROOT / "apps/web/public/assets/poke-lounge/trainers"
TEXT_DIRECTORY = REPO_ROOT / "apps/web/src/features/poke-lounge/presentation/battle"
SDAT_PATH = "data/sound/gs_sound_data.sdat"
TRAINER_SPRITE_NARC_PATH = "a/0/5/8"
TRAINER_SPRITE_MEMBERS_PER_CLASS = 5
MOVE_DESCRIPTION_MESSAGE_INDEX = 742
ABILITY_NAME_MESSAGE_INDEX = 715
ABILITY_DESCRIPTION_MESSAGE_INDEX = 716
MOVE_MESSAGE_COUNT = 468
ABILITY_MESSAGE_COUNT = 124
SPECIES_COUNT = 493
# League roster key -> ROM trainer class (a/0/5/5 header byte 1 of the roster's trainer id).
LEAGUE_TRAINER_CLASSES = {
    "falkner": 66,
    "bugsy": 67,
    "whitney": 70,
    "morty": 72,
    "pryce": 73,
    "jasmine": 74,
    "chuck": 75,
    "clair": 76,
    "lance": 86,
    "will": 87,
    "karen": 88,
    "koga": 89,
    "bruno": 112,
}
ADPCM_INDEX_STEPS = [-1, -1, -1, -1, 2, 4, 6, 8]
ADPCM_STEP_TABLE = [
    7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66,
    73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408,
    449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066,
    2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630,
    9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794,
    32767,
]  # fmt: skip


def load_game_data_extractor():
    spec = importlib.util.spec_from_file_location(
        "extract_rom_game_data", Path(__file__).with_name("extract-rom-game-data.py")
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def decode_wave(wave_object) -> bytes:
    raw = bytes(wave_object.data)
    if wave_object.waveType == 0:
        return struct.pack(f"<{len(raw)}h", *[(v - 256 if v > 127 else v) << 8 for v in raw])
    if wave_object.waveType == 1:
        return raw[: len(raw) // 2 * 2]
    predictor, index = struct.unpack_from("<hH", raw)
    index = min(index, 88)
    samples = [predictor]
    for byte in raw[4:]:
        for nibble in (byte & 15, byte >> 4):
            step = ADPCM_STEP_TABLE[index]
            diff = step >> 3
            if nibble & 1:
                diff += step >> 2
            if nibble & 2:
                diff += step >> 1
            if nibble & 4:
                diff += step
            predictor = (
                max(-32768, predictor - diff) if nibble & 8 else min(32767, predictor + diff)
            )
            index = max(0, min(88, index + ADPCM_INDEX_STEPS[nibble & 7]))
            samples.append(predictor)
    return struct.pack(f"<{len(samples)}h", *samples)


def extract_cries(rom: NintendoDSRom) -> None:
    sdat = SDAT(rom.getFileByName(SDAT_PATH))
    # Archive position equals the national dex number; from #387 the archive *names* carry
    # development ids instead (PV432 is #387), so they cannot be used as the key.
    if sdat.waveArchives[1][0] != "WAVE_ARC_PV001" or sdat.waveArchives[493][0] != "WAVE_ARC_PV518":
        raise ValueError("Unexpected cry archive order")
    CRY_DIRECTORY.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as directory:
        for species_id in range(1, SPECIES_COUNT + 1):
            wave_object = sdat.waveArchives[species_id][1].waves[0]
            wav_path = Path(directory) / f"{species_id}.wav"
            with wave.open(str(wav_path), "wb") as output:
                output.setnchannels(1)
                output.setsampwidth(2)
                output.setframerate(wave_object.sampleRate)
                output.writeframes(decode_wave(wave_object))
            subprocess.run(
                [
                    "ffmpeg", "-y", "-loglevel", "error", "-i", str(wav_path),
                    "-ac", "1", "-ar", "22050", "-codec:a", "libmp3lame", "-b:a", "48k",
                    "-map_metadata", "-1", "-fflags", "+bitexact",
                    str(CRY_DIRECTORY / f"{species_id}.mp3"),
                ],  # fmt: skip
                check=True,
            )


def extract_trainers(rom: NintendoDSRom) -> None:
    sprites = NARC(rom.getFileByName(TRAINER_SPRITE_NARC_PATH))
    TRAINER_DIRECTORY.mkdir(parents=True, exist_ok=True)
    for key, trainer_class in LEAGUE_TRAINER_CLASSES.items():
        base = trainer_class * TRAINER_SPRITE_MEMBERS_PER_CLASS
        palette_data = bytes(sprites.files[base + 1])
        sprite_data = bytes(sprites.files[base + 4])
        if palette_data[:4] != b"RLCN" or sprite_data[:4] != b"RGCN":
            raise ValueError(f"Trainer class {trainer_class} has an unexpected sprite layout")
        palette_offset = 0x18 + struct.unpack_from("<I", palette_data, 0x24)[0]
        palette = []
        for index in range(16):
            value = struct.unpack_from("<H", palette_data, palette_offset + index * 2)[0]
            palette.append(
                (
                    (value & 31) * 255 // 31,
                    (value >> 5 & 31) * 255 // 31,
                    (value >> 10 & 31) * 255 // 31,
                    0 if index == 0 else 255,
                )
            )
        # Trainer sprites are scrambled from the last word backwards, unlike Pokemon sprites.
        words = list(struct.unpack("<3200H", sprite_data[0x30 : 0x30 + 6400]))
        key_state = words[-1]
        for index in range(len(words) - 1, -1, -1):
            words[index] ^= key_state & 0xFFFF
            key_state = (key_state * 0x41C64E6D + 0x6073) & 0xFFFFFFFF
        pixels = bytearray()
        for byte in struct.pack("<3200H", *words):
            pixels.extend(bytes(palette[byte & 15]))
            pixels.extend(bytes(palette[byte >> 4]))
        image = Image.frombytes("RGBA", (160, 80), bytes(pixels)).crop((0, 0, 80, 80))
        image.save(TRAINER_DIRECTORY / f"{key}.png", optimize=True)


def extract_text(rom: NintendoDSRom) -> None:
    extractor = load_game_data_extractor()
    messages = NARC(rom.getFileByName(extractor.MESSAGE_NARC_PATH))
    character_map = bytes(rom.getFileByName(extractor.KOREAN_CHARACTER_MAP_PATH))

    def read(index: int, label: str, count: int) -> dict[int, str]:
        return extractor.parse_message_names(
            bytes(messages.files[index]),
            character_map,
            entry_label=label,
            expected_entry_count=count,
            message_index=index,
        )

    def one_line(text: str) -> str:
        return " ".join(text.split())

    moves = read(MOVE_DESCRIPTION_MESSAGE_INDEX, "move description", MOVE_MESSAGE_COUNT)
    names = read(ABILITY_NAME_MESSAGE_INDEX, "ability name", ABILITY_MESSAGE_COUNT)
    descriptions = read(
        ABILITY_DESCRIPTION_MESSAGE_INDEX, "ability description", ABILITY_MESSAGE_COUNT
    )
    write_json(
        TEXT_DIRECTORY / "gen4-move-descriptions.ko.json",
        {str(move_id): one_line(text) for move_id, text in sorted(moves.items())},
    )
    write_json(
        TEXT_DIRECTORY / "gen4-abilities.ko.json",
        {
            str(ability_id): {"name": name, "description": one_line(descriptions[ability_id])}
            for ability_id, name in sorted(names.items())
        },
    )


def write_json(path: Path, value) -> None:
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> None:
    rom_bytes = ROM_PATH.read_bytes()
    if hashlib.sha1(rom_bytes).hexdigest() != ROM_SHA1:
        raise SystemExit(f"Unexpected ROM revision: {ROM_PATH}")
    rom = NintendoDSRom(rom_bytes)
    targets = sys.argv[1:] or ["cries", "trainers", "text"]
    if "cries" in targets:
        extract_cries(rom)
    if "trainers" in targets:
        extract_trainers(rom)
    if "text" in targets:
        extract_text(rom)


if __name__ == "__main__":
    main()
