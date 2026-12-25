"""Reads the textures and palettes out of a HeartGold NSBTX archive member."""
from __future__ import annotations

import struct
from types import SimpleNamespace

from ndspy import _common, texture


def decode_member(data: bytes) -> tuple[dict, dict]:
    assert data[:4] == b"BTX0", "Expected an uncompressed NSBTX member"
    btx = texture.NSBTX(data)
    block = data[0x14:]
    assert block[:4] == b"TEX0"
    values = struct.unpack_from("<IHH3IHH4IHH2I", block, 8)
    palette_length, palette_offset, palette_data = values[-4] * 8, values[-2], values[-1]
    records = [
        (name, palette_data + struct.unpack("<HH", header)[0] * 8)
        for name, _, _, header in _common.loadInfoBlock(block, palette_offset, 4)
    ]
    # Shared palette offsets must end at the next greater offset; ndspy 4.2 uses the next entry.
    ends = sorted({offset for _, offset in records} | {palette_data + palette_length})
    palettes = {}
    for name, start in records:
        end = next(offset for offset in ends if offset > start)
        palettes[name] = SimpleNamespace(colors=list(struct.unpack(f"<{(end - start) // 2}H", block[start:end])))
    return dict(btx.textures), palettes
