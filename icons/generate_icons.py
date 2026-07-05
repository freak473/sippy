#!/usr/bin/env python3
"""Generate Sippy's droplet icons (16/48/128) as PNGs with no third-party deps.

Draws an antialiased blue water droplet on a transparent background using only
the standard library (struct + zlib). Run: python3 icons/generate_icons.py
"""
import struct
import zlib
from pathlib import Path

TOP = (0x5B, 0xB0, 0xF5)      # lighter blue (top)
BOTTOM = (0x1E, 0x6F, 0xD0)   # deeper blue (bottom)
SS = 4                         # supersampling factor for antialiasing

# Droplet geometry in normalized [0,1] coordinates.
CX, CY, R, V_TIP = 0.50, 0.62, 0.30, 0.10
HL_X, HL_Y, HL_R = 0.40, 0.50, 0.11  # highlight blob


def inside(u, v):
    if v >= CY:
        return (u - CX) ** 2 + (v - CY) ** 2 <= R * R
    if v < V_TIP:
        return False
    half = R * (v - V_TIP) / (CY - V_TIP)
    return abs(u - CX) <= half


def lerp(a, b, t):
    return int(round(a + (b - a) * t))


def pixel(px, py, n):
    # Coverage via supersampling.
    covered = 0
    for iy in range(SS):
        for ix in range(SS):
            u = (px + (ix + 0.5) / SS) / n
            v = (py + (iy + 0.5) / SS) / n
            if inside(u, v):
                covered += 1
    alpha = covered / (SS * SS)
    if alpha == 0:
        return (0, 0, 0, 0)

    v = (py + 0.5) / n
    t = max(0.0, min(1.0, (v - V_TIP) / (0.92 - V_TIP)))
    r = lerp(TOP[0], BOTTOM[0], t)
    g = lerp(TOP[1], BOTTOM[1], t)
    b = lerp(TOP[2], BOTTOM[2], t)

    # Soft white highlight in the upper-left of the bulb.
    u = (px + 0.5) / n
    d = ((u - HL_X) ** 2 + (v - HL_Y) ** 2) ** 0.5
    if d < HL_R:
        mix = (1 - d / HL_R) * 0.55
        r = lerp(r, 255, mix)
        g = lerp(g, 255, mix)
        b = lerp(b, 255, mix)

    return (r, g, b, int(round(alpha * 255)))


def png_chunk(tag, data):
    return (
        struct.pack(">I", len(data))
        + tag
        + data
        + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    )


def write_png(path, n):
    raw = bytearray()
    for py in range(n):
        raw.append(0)  # filter type 0 (none)
        for px in range(n):
            raw.extend(pixel(px, py, n))
    ihdr = struct.pack(">IIBBBBB", n, n, 8, 6, 0, 0, 0)  # 8-bit RGBA
    png = (
        b"\x89PNG\r\n\x1a\n"
        + png_chunk(b"IHDR", ihdr)
        + png_chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + png_chunk(b"IEND", b"")
    )
    Path(path).write_bytes(png)
    print(f"wrote {path} ({n}x{n}, {len(png)} bytes)")


if __name__ == "__main__":
    here = Path(__file__).resolve().parent
    for size in (16, 48, 128):
        write_png(here / f"icon-{size}.png", size)
