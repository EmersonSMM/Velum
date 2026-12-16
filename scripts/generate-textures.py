#!/usr/bin/env python3
"""
Velum — Procedural High-Resolution Photographic Raster Texture Generator
=========================================================================
Synthesizes 33 original 1080x1350 WebP analog textures (Light Leaks, Dust &
Scratches, Paper & Tactile, Digital / Retro, Optical / Chemical) plus
180x225 WebP thumbnails into /app/public/textures/ using deterministic PRNG seeds.

100% original clean-room synthesis (no external assets copied).
"""

from __future__ import annotations

import math
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = REPO_ROOT / "app" / "public" / "textures"

W = 1080
H = 1350
THUMB_W = 180
THUMB_H = 225


def clamp_u8(arr: np.ndarray) -> np.ndarray:
    return np.clip(np.rint(arr), 0, 255).astype(np.uint8)


def save_texture(name: str, rgb: np.ndarray) -> None:
    img = Image.fromarray(clamp_u8(rgb), mode="RGB")
    full_path = OUT_DIR / f"{name}.webp"
    thumb_path = OUT_DIR / f"{name}-thumb.webp"
    img.save(full_path, format="WEBP", quality=82, method=5)
    thumb = img.resize((THUMB_W, THUMB_H), Image.Resampling.LANCZOS)
    thumb.save(thumb_path, format="WEBP", quality=80, method=5)


def make_grid() -> tuple[np.ndarray, np.ndarray]:
    y = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]
    x = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :]
    return x, y


def smooth_noise(rng: np.random.Generator, low_w: int, low_h: int) -> np.ndarray:
    base = rng.uniform(0.0, 1.0, (low_h, low_w)).astype(np.float32)
    img = Image.fromarray(clamp_u8(base * 255.0), mode="L")
    up = img.resize((W, H), Image.Resampling.BICUBIC)
    return np.asarray(up, dtype=np.float32) / 255.0


def fbm_noise(rng: np.random.Generator, scales: list[tuple[int, int, float]]) -> np.ndarray:
    acc = np.zeros((H, W), dtype=np.float32)
    w_sum = 0.0
    for lw, lh, weight in scales:
        acc += smooth_noise(rng, lw, lh) * weight
        w_sum += weight
    return acc / max(w_sum, 1e-6)


def gaussian_lobe(
    x: np.ndarray,
    y: np.ndarray,
    cx: float,
    cy: float,
    sx: float,
    sy: float,
    angle_rad: float = 0.0,
) -> np.ndarray:
    dx = x - cx
    dy = y - cy
    ca = math.cos(angle_rad)
    sa = math.sin(angle_rad)
    rx = ca * dx + sa * dy
    ry = -sa * dx + ca * dy
    d2 = (rx / sx) ** 2 + (ry / sy) ** 2
    return np.exp(-0.5 * d2).astype(np.float32)


# ── 1. LIGHT LEAKS (Black ground, Screen blend) ──────────────────────────────


def gen_leak_amber(rng: np.random.Generator) -> np.ndarray:
    x, y = make_grid()
    turb = fbm_noise(rng, [(12, 16, 0.6), (36, 45, 0.4)])
    xw = x + (turb - 0.5) * 0.08
    yw = y + (turb - 0.5) * 0.08

    edge = np.exp(-(np.maximum(0.0, 1.0 - xw) / 0.24) ** 1.7) * (0.45 + 0.55 * np.exp(-((yw - 0.35) / 0.42) ** 2))
    core = gaussian_lobe(xw, yw, 0.94, 0.28, 0.16, 0.30, -0.2)
    halo = gaussian_lobe(xw, yw, 0.72, 0.52, 0.35, 0.48, 0.15)
    streak = gaussian_lobe(xw, yw, 0.85, 0.78, 0.14, 0.26, 0.35)

    r = edge * 225.0 + core * 255.0 + halo * 165.0 + streak * 190.0
    g = edge * 105.0 + core * 190.0 + halo * 85.0 + streak * 70.0
    b = edge * 18.0 + core * 65.0 + halo * 18.0 + streak * 12.0
    return np.stack([r, g, b], axis=-1)


def gen_leak_crimson(rng: np.random.Generator) -> np.ndarray:
    x, y = make_grid()
    turb = fbm_noise(rng, [(10, 14, 0.65), (32, 40, 0.35)])
    xw = x + (turb - 0.5) * 0.09
    yw = y + (turb - 0.5) * 0.07

    hinge = np.exp(-(np.maximum(0.0, xw) / 0.22) ** 1.65)
    hot = gaussian_lobe(xw, yw, 0.08, 0.50, 0.11, 0.44, 0.0)
    bleed = gaussian_lobe(xw, yw, 0.26, 0.48, 0.24, 0.55, 0.1)
    sprocket = (0.82 + 0.18 * np.sin(yw * math.pi * 16.0)) * np.exp(-(xw / 0.14) ** 2)

    r = hinge * 220.0 + hot * 255.0 + bleed * 175.0 + sprocket * 45.0
    g = hinge * 38.0 + hot * 125.0 + bleed * 34.0
    b = hinge * 28.0 + hot * 48.0 + bleed * 42.0
    return np.stack([r, g, b], axis=-1)


def gen_leak_sunset(rng: np.random.Generator) -> np.ndarray:
    x, y = make_grid()
    turb = fbm_noise(rng, [(14, 18, 0.6), (40, 50, 0.4)])
    xw = x + (turb - 0.5) * 0.07
    yw = y + (turb - 0.5) * 0.07

    top_left = gaussian_lobe(xw, yw, 0.08, 0.12, 0.34, 0.28, -0.4)
    bot_right = gaussian_lobe(xw, yw, 0.90, 0.88, 0.36, 0.28, -0.35)
    mid_veil = gaussian_lobe(xw, yw, 0.45, 0.42, 0.46, 0.36, -0.5) * 0.45

    r = top_left * 255.0 + bot_right * 245.0 + mid_veil * 210.0
    g = top_left * 140.0 + bot_right * 78.0 + mid_veil * 105.0
    b = top_left * 55.0 + bot_right * 115.0 + mid_veil * 88.0
    return np.stack([r, g, b], axis=-1)


def gen_leak_prism(rng: np.random.Generator) -> np.ndarray:
    x, y = make_grid()
    turb = fbm_noise(rng, [(16, 20, 0.7), (44, 55, 0.3)])
    diag = (x * 0.82 + y * 0.57 - 0.68) + (turb - 0.5) * 0.06
    band_r = np.exp(-((diag - 0.045) / 0.12) ** 2)
    band_g = np.exp(-((diag - 0.000) / 0.11) ** 2)
    band_b = np.exp(-((diag + 0.055) / 0.13) ** 2)
    corner = gaussian_lobe(x, y, 0.18, 0.82, 0.28, 0.25, 0.4)

    r = band_r * 235.0 + band_g * 90.0 + corner * 170.0
    g = band_g * 215.0 + band_r * 65.0 + band_b * 75.0 + corner * 120.0
    b = band_b * 245.0 + band_g * 95.0 + corner * 200.0
    return np.stack([r, g, b], axis=-1)


def gen_leak_halo(rng: np.random.Generator) -> np.ndarray:
    x, y = make_grid()
    turb = fbm_noise(rng, [(10, 12, 0.7), (28, 36, 0.3)])
    xw = x + (turb - 0.5) * 0.06
    yw = y + (turb - 0.5) * 0.06

    flare_main = gaussian_lobe(xw, yw, 0.84, 0.14, 0.34, 0.30, 0.2)
    flare_core = gaussian_lobe(xw, yw, 0.90, 0.08, 0.12, 0.11, 0.0)
    ghost = gaussian_lobe(xw, yw, 0.38, 0.66, 0.18, 0.16, 0.0) * 0.55

    r = flare_main * 215.0 + flare_core * 255.0 + ghost * 165.0
    g = flare_main * 165.0 + flare_core * 235.0 + ghost * 115.0
    b = flare_main * 110.0 + flare_core * 185.0 + ghost * 135.0
    return np.stack([r, g, b], axis=-1)


# ── 2. DUST & SCRATCHES (Black ground, Screen blend) ─────────────────────────


def draw_organic_dust_layer(
    rng: np.random.Generator,
    speck_count: int,
    fiber_count: int,
    edge_patina: float = 0.0,
) -> np.ndarray:
    canvas = Image.new("RGB", (W, H), (0, 0, 0))
    draw = ImageDraw.Draw(canvas)

    for _ in range(speck_count):
        cx = int(rng.uniform(0, W))
        cy = int(rng.uniform(0, H))
        rx = float(rng.choice([1.0, 1.5, 2.0, 2.8, 3.8], p=[0.42, 0.28, 0.16, 0.10, 0.04]))
        ry = rx * float(rng.uniform(0.65, 1.45))
        bright = int(rng.uniform(135, 255))
        tint = (
            bright,
            int(bright * rng.uniform(0.95, 1.0)),
            int(bright * rng.uniform(0.90, 0.98)),
        )
        draw.ellipse((cx - rx, cy - ry, cx + rx, cy + ry), fill=tint)

    for _ in range(fiber_count):
        px = float(rng.uniform(0, W))
        py = float(rng.uniform(0, H))
        angle = float(rng.uniform(0, math.tau))
        segs = int(rng.integers(5, 14))
        pts: list[tuple[float, float]] = [(px, py)]
        for _s in range(segs):
            angle += float(rng.uniform(-0.65, 0.65))
            step = float(rng.uniform(3.5, 9.0))
            px += math.cos(angle) * step
            py += math.sin(angle) * step
            pts.append((px, py))
        val = int(rng.uniform(140, 235))
        draw.line(pts, fill=(val, val, int(val * 0.96)), width=int(rng.choice([1, 1, 2])))

    blurred = canvas.filter(ImageFilter.GaussianBlur(radius=0.55))
    arr = np.asarray(blurred, dtype=np.float32)

    # Fine soft micro-bloom around dust for darkroom realism
    halo = np.asarray(canvas.filter(ImageFilter.GaussianBlur(radius=2.2)), dtype=np.float32) * 0.35
    arr = np.maximum(arr, halo)

    if edge_patina > 0:
        x, y = make_grid()
        turb = fbm_noise(rng, [(18, 22, 0.5), (60, 75, 0.5)])
        border = np.maximum(np.maximum(1.0 - x * 6.0, (x - 0.83) * 6.0), np.maximum(1.0 - y * 6.0, (y - 0.83) * 6.0))
        border = np.clip(border, 0.0, 1.0) ** 1.8
        pat = border * np.clip((turb - 0.45) * 2.2, 0.0, 1.0) * (edge_patina * 210.0)
        arr[:, :, 0] += pat * 1.0
        arr[:, :, 1] += pat * 0.94
        arr[:, :, 2] += pat * 0.86

    return arr


def gen_tex_dust(rng: np.random.Generator) -> np.ndarray:
    return draw_organic_dust_layer(rng, speck_count=620, fiber_count=55, edge_patina=0.0)


def gen_tex_dust_heavy(rng: np.random.Generator) -> np.ndarray:
    return draw_organic_dust_layer(rng, speck_count=1250, fiber_count=120, edge_patina=0.55)


def gen_tex_scratches(rng: np.random.Generator) -> np.ndarray:
    canvas = Image.new("RGB", (W, H), (0, 0, 0))
    draw = ImageDraw.Draw(canvas)

    # Vertical film-transport scratches (intermittent dashed organic hairlines)
    for _ in range(42):
        x0 = float(rng.uniform(20, W - 20))
        y_curr = float(rng.uniform(-40, H * 0.5))
        y_end = float(rng.uniform(H * 0.45, H + 40))
        drift = float(rng.uniform(-1.5, 1.5))
        bright = int(rng.uniform(135, 245))
        width = int(rng.choice([1, 1, 1, 2]))
        while y_curr < y_end:
            seg_len = float(rng.uniform(35, 220))
            gap = float(rng.uniform(12, 95))
            x1 = x0 + drift * (seg_len / 200.0)
            draw.line(
                [(x0, y_curr), (x1, min(H, y_curr + seg_len))],
                fill=(bright, bright, int(bright * 0.97)),
                width=width,
            )
            x0 = x1 + float(rng.uniform(-0.8, 0.8))
            y_curr += seg_len + gap

    # Micro horizontal wear marks
    for _ in range(180):
        cx = int(rng.uniform(0, W))
        cy = int(rng.uniform(0, H))
        r = float(rng.uniform(0.8, 2.0))
        v = int(rng.uniform(110, 200))
        draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(v, v, v))

    crisp = np.asarray(canvas.filter(ImageFilter.GaussianBlur(radius=0.45)), dtype=np.float32)
    glow = np.asarray(canvas.filter(ImageFilter.GaussianBlur(radius=2.0)), dtype=np.float32) * 0.30
    return np.maximum(crisp, glow)


def gen_tex_patina(rng: np.random.Generator) -> np.ndarray:
    mottle = fbm_noise(rng, [(16, 20, 0.35), (48, 60, 0.35), (140, 175, 0.30)])
    # Subtle chemical drying marks (mostly dark, bright spots only where > 0.62)
    spots = np.clip((mottle - 0.58) * 3.4, 0.0, 1.0) ** 1.7
    dust = draw_organic_dust_layer(rng, speck_count=420, fiber_count=28, edge_patina=0.35)
    arr = dust.copy()
    arr[:, :, 0] += spots * 135.0
    arr[:, :, 1] += spots * 118.0
    arr[:, :, 2] += spots * 96.0
    return arr


def gen_tex_speckle(rng: np.random.Generator) -> np.ndarray:
    # Fine silver-gelatin darkroom pinholes & tight dust cluster
    return draw_organic_dust_layer(rng, speck_count=980, fiber_count=18, edge_patina=0.15)


# ── 3. PAPER & TACTILE (50%-gray neutral base, Overlay / SoftLight blend) ─────


def gen_tex_cotton(rng: np.random.Generator) -> np.ndarray:
    # Cotton rag multi-scale paper grain centered at 128
    fine = rng.normal(0.0, 1.0, (H, W)).astype(np.float32)
    med = fbm_noise(rng, [(180, 225, 0.5), (360, 450, 0.5)]) - 0.5
    broad = fbm_noise(rng, [(24, 30, 0.6), (72, 90, 0.4)]) - 0.5

    # Directional anisotropic fibers
    h_fib = np.asarray(
        Image.fromarray(clamp_u8(128 + fine * 28)).filter(ImageFilter.BoxBlur(radius=2)),
        dtype=np.float32,
    ) - 128.0
    height = 128.0 + fine * 14.0 + med * 58.0 + broad * 34.0 + h_fib * 0.6
    warm_r = height + broad * 8.0
    warm_g = height + broad * 3.0
    warm_b = height - broad * 6.0
    return np.stack([warm_r, warm_g, warm_b], axis=-1)


def gen_tex_archival(rng: np.random.Generator) -> np.ndarray:
    # Cold-press archival matte tooth
    x, y = make_grid()
    tooth = fbm_noise(rng, [(135, 168, 0.45), (270, 338, 0.55)]) - 0.5
    micro = rng.normal(0.0, 1.0, (H, W)).astype(np.float32)
    vign = 1.0 - 0.08 * (((x - 0.5) * 2.0) ** 2 + ((y - 0.5) * 2.0) ** 2)
    height = 128.0 * vign + tooth * 78.0 + micro * 16.0
    return np.stack([height + 2.0, height + 1.0, height - 3.0], axis=-1)


def gen_tex_newsprint(rng: np.random.Generator) -> np.ndarray:
    coarse = fbm_noise(rng, [(20, 25, 0.45), (65, 82, 0.35), (220, 275, 0.20)]) - 0.5
    specks = (rng.uniform(0.0, 1.0, (H, W)) > 0.992).astype(np.float32) * -48.0
    grain = rng.normal(0.0, 1.0, (H, W)).astype(np.float32) * 18.0
    val = 128.0 + coarse * 64.0 + grain + specks
    return np.stack([val + 4.0, val + 2.0, val - 5.0], axis=-1)


def gen_tex_crease(rng: np.random.Generator) -> np.ndarray:
    x, y = make_grid()
    base = gen_tex_cotton(rng)
    # Soft diagonal fold + crisp center crease line
    wobble = (fbm_noise(rng, [(14, 18, 0.7), (40, 50, 0.3)]) - 0.5) * 0.025
    fold1 = (y - (0.48 + (x - 0.5) * 0.14 + wobble))
    crease_hl = np.exp(-((fold1 - 0.002) / 0.0055) ** 2) * 65.0
    crease_sh = np.exp(-((fold1 + 0.004) / 0.008) ** 2) * 52.0

    fold2 = (x - (0.51 + (y - 0.5) * 0.06 + wobble * 0.8))
    crease2_hl = np.exp(-((fold2 - 0.002) / 0.005) ** 2) * 48.0
    crease2_sh = np.exp(-((fold2 + 0.004) / 0.007) ** 2) * 40.0

    delta = (crease_hl - crease_sh + crease2_hl - crease2_sh)[:, :, None]
    return base + delta


def gen_tex_linen(rng: np.random.Generator) -> np.ndarray:
    x_px = np.arange(W, dtype=np.float32)[None, :]
    y_px = np.arange(H, dtype=np.float32)[:, None]
    warp = np.sin(x_px * (math.tau / 7.0)) * np.cos(y_px * (math.tau / 14.0))
    weft = np.sin(y_px * (math.tau / 7.0)) * np.cos((x_px + 3.5) * (math.tau / 14.0))
    organic = (fbm_noise(rng, [(45, 56, 0.6), (140, 175, 0.4)]) - 0.5) * 32.0
    val = 128.0 + (warp + weft) * 24.0 + organic
    return np.stack([val + 1.5, val + 1.0, val - 2.0], axis=-1)


# ── 4. DIGITAL / RETRO ───────────────────────────────────────────────────────


def gen_tex_vhs(rng: np.random.Generator) -> np.ndarray:
    # Black ground, Screen blend: tracking snow bands, scanlines, RGB jitter lines
    _, y = make_grid()
    scan = (0.5 + 0.5 * np.sin(y * H * math.pi * 0.45)) * 26.0
    band_center = 0.82
    tracking = np.exp(-((y - band_center) / 0.065) ** 2)
    row_jitter = rng.uniform(0.0, 1.0, (H, 1)).astype(np.float32)
    snow = rng.uniform(0.0, 1.0, (H, W)).astype(np.float32)

    band_noise = tracking * ((snow > 0.45).astype(np.float32) * 210.0 * row_jitter)
    glitches = ((row_jitter > 0.965).astype(np.float32)) * ((snow > 0.35).astype(np.float32)) * 165.0

    r = scan * 0.9 + band_noise * 1.0 + glitches * 1.0
    g = scan * 1.0 + band_noise * 0.96 + glitches * 0.72
    b = scan * 1.1 + band_noise * 1.05 + glitches * 0.95
    return np.stack([r, g, b], axis=-1)


def gen_tex_crt(rng: np.random.Generator) -> np.ndarray:
    # 50%-gray Overlay blend: CRT horizontal scanlines + subtle triad aperture grille
    x_px = np.arange(W, dtype=np.float32)[None, :]
    y_px = np.arange(H, dtype=np.float32)[:, None]
    scanline = np.sin(y_px * (math.tau / 5.0)) * 38.0
    sub_r = np.sin((x_px + 0.0) * (math.tau / 6.0)) * 18.0
    sub_g = np.sin((x_px + 2.0) * (math.tau / 6.0)) * 18.0
    sub_b = np.sin((x_px + 4.0) * (math.tau / 6.0)) * 18.0
    hum = (fbm_noise(rng, [(8, 12, 1.0)]) - 0.5) * 14.0
    return np.stack([128.0 + scanline + sub_r + hum, 128.0 + scanline + sub_g + hum, 128.0 + scanline + sub_b + hum], axis=-1)


def gen_tex_chroma(rng: np.random.Generator) -> np.ndarray:
    # Black ground, Screen blend: iridescent optical dispersion sheen
    x, y = make_grid()
    turb = fbm_noise(rng, [(10, 12, 0.7), (30, 38, 0.3)])
    phase = (x * 1.35 + y * 0.95 + turb * 0.55) * math.tau
    mask = np.clip(0.35 + 0.65 * (0.5 + 0.5 * np.sin(phase * 0.7)), 0.0, 1.0)
    r = (0.5 + 0.5 * np.sin(phase + 0.0)) * 145.0 * mask
    g = (0.5 + 0.5 * np.sin(phase + 2.094)) * 125.0 * mask
    b = (0.5 + 0.5 * np.sin(phase + 4.188)) * 160.0 * mask
    return np.stack([r, g, b], axis=-1)


def gen_tex_halftone(rng: np.random.Generator) -> np.ndarray:
    # 50%-gray Overlay blend: editorial offset-print rotated halftone dot screen
    x_px = np.arange(W, dtype=np.float32)[None, :]
    y_px = np.arange(H, dtype=np.float32)[:, None]
    theta = math.radians(22.5)
    u = x_px * math.cos(theta) - y_px * math.sin(theta)
    v = x_px * math.sin(theta) + y_px * math.cos(theta)
    freq = math.tau / 7.5
    dots = np.cos(u * freq) * np.cos(v * freq)
    paper = (fbm_noise(rng, [(40, 50, 0.5), (120, 150, 0.5)]) - 0.5) * 20.0
    val = 128.0 + dots * 36.0 + paper
    return np.stack([val, val, val], axis=-1)


def gen_tex_ccd(rng: np.random.Generator) -> np.ndarray:
    # 50%-gray Overlay blend: early-2000s high-ISO chromatic CCD sensor noise + subtle hot pixels
    chroma_r = rng.normal(0.0, 1.0, (H // 2, W // 2)).astype(np.float32)
    chroma_g = rng.normal(0.0, 1.0, (H // 2, W // 2)).astype(np.float32)
    chroma_b = rng.normal(0.0, 1.0, (H // 2, W // 2)).astype(np.float32)

    def upsample_noise(arr: np.ndarray) -> np.ndarray:
        img = Image.fromarray(clamp_u8(128.0 + arr * 32.0), mode="L")
        return np.asarray(img.resize((W, H), Image.Resampling.BILINEAR), dtype=np.float32) - 128.0

    fine_l = rng.normal(0.0, 1.0, (H, W)).astype(np.float32) * 22.0
    r = 128.0 + fine_l + upsample_noise(chroma_r) * 1.15
    g = 128.0 + fine_l + upsample_noise(chroma_g) * 0.75
    b = 128.0 + fine_l + upsample_noise(chroma_b) * 1.25
    return np.stack([r, g, b], axis=-1)


def gen_leak_anamorphic(rng: np.random.Generator) -> np.ndarray:
    # Black ground, Screen blend: cinema anamorphic cyan-cobalt horizontal flare
    x, y = make_grid()
    turb = fbm_noise(rng, [(10, 14, 0.7), (28, 36, 0.3)])
    streak_core = gaussian_lobe(x, y + (turb - 0.5) * 0.03, 0.48, 0.42, 0.46, 0.022, 0.0)
    streak_wide = gaussian_lobe(x, y + (turb - 0.5) * 0.05, 0.48, 0.42, 0.56, 0.095, 0.0)
    bloom_core = gaussian_lobe(x, y, 0.24, 0.42, 0.12, 0.10, 0.0)
    rim_warm = gaussian_lobe(x, y, 0.78, 0.42, 0.16, 0.075, 0.0)
    r = bloom_core * 115.0 + rim_warm * 175.0 + streak_core * 120.0
    g = streak_core * 215.0 + streak_wide * 145.0 + bloom_core * 210.0 + rim_warm * 130.0
    b = streak_core * 255.0 + streak_wide * 235.0 + bloom_core * 255.0 + rim_warm * 95.0
    return np.stack([r, g, b], axis=-1)


def gen_leak_burn(rng: np.random.Generator) -> np.ndarray:
    # Black ground, Screen blend: intense roll-end orange-scarlet/magenta burn with sprocket glow
    x, y = make_grid()
    turb = fbm_noise(rng, [(12, 16, 0.6), (34, 42, 0.4)])
    edge_ramp = np.exp(-np.clip(x - 0.02, 0.0, 1.0) / (0.14 + 0.08 * turb))
    corner_lobe = gaussian_lobe(x, y, 0.04, 0.18, 0.18, 0.28, -0.15)
    lower_tongue = gaussian_lobe(x, y + (turb - 0.5) * 0.09, 0.06, 0.68, 0.16, 0.24, 0.2)
    r = edge_ramp * 245.0 + corner_lobe * 255.0 + lower_tongue * 225.0
    g = edge_ramp * 82.0 + corner_lobe * 110.0 + lower_tongue * 46.0
    b = edge_ramp * 32.0 + lower_tongue * 145.0 + corner_lobe * 28.0
    return np.stack([r, g, b], axis=-1)


def gen_leak_gold(rng: np.random.Generator) -> np.ndarray:
    # Black ground, Screen blend: sunlit warm honey-gold corner flare
    x, y = make_grid()
    turb = fbm_noise(rng, [(8, 10, 0.7), (22, 28, 0.3)])
    corner = gaussian_lobe(x, y + (turb - 0.5) * 0.06, 0.92, 0.12, 0.34, 0.30, -0.45)
    veil = gaussian_lobe(x, y, 0.72, 0.28, 0.36, 0.38, -0.35) * (0.65 + 0.35 * turb)
    flare_dot = gaussian_lobe(x, y, 0.86, 0.16, 0.09, 0.09, 0.0)
    r = corner * 255.0 + veil * 210.0 + flare_dot * 255.0
    g = corner * 192.0 + veil * 138.0 + flare_dot * 238.0
    b = corner * 68.0 + veil * 44.0 + flare_dot * 165.0
    return np.stack([r, g, b], axis=-1)


def gen_leak_emerald(rng: np.random.Generator) -> np.ndarray:
    # Black ground, Screen blend: nocturnal emerald-teal sodium/fluorescent edge wash
    x, y = make_grid()
    turb = fbm_noise(rng, [(10, 14, 0.65), (28, 34, 0.35)])
    side = gaussian_lobe(x + (turb - 0.5) * 0.05, y, 0.94, 0.52, 0.22, 0.44, 0.12)
    accent = gaussian_lobe(x, y, 0.88, 0.28, 0.14, 0.20, 0.0)
    cyan_wisp = gaussian_lobe(x, y, 0.80, 0.74, 0.18, 0.22, -0.3) * (0.7 + 0.3 * turb)
    r = side * 26.0 + accent * 72.0 + cyan_wisp * 30.0
    g = side * 228.0 + accent * 250.0 + cyan_wisp * 185.0
    b = side * 164.0 + accent * 195.0 + cyan_wisp * 230.0
    return np.stack([r, g, b], axis=-1)


def gen_leak_rose(rng: np.random.Generator) -> np.ndarray:
    # Black ground, Screen blend: dusty rose & soft violet twilight prism wash
    x, y = make_grid()
    turb = fbm_noise(rng, [(8, 12, 0.7), (24, 30, 0.3)])
    rose_band = gaussian_lobe(x, y + (turb - 0.5) * 0.07, 0.18, 0.82, 0.36, 0.24, -0.45)
    violet_edge = gaussian_lobe(x, y, 0.08, 0.48, 0.18, 0.34, 0.15)
    peach_kiss = gaussian_lobe(x, y, 0.32, 0.90, 0.20, 0.14, 0.0)
    r = rose_band * 238.0 + violet_edge * 172.0 + peach_kiss * 245.0
    g = rose_band * 112.0 + violet_edge * 84.0 + peach_kiss * 158.0
    b = rose_band * 156.0 + violet_edge * 228.0 + peach_kiss * 145.0
    return np.stack([r, g, b], axis=-1)


def gen_tex_emulsion(rng: np.random.Generator) -> np.ndarray:
    # Black ground, Screen blend: darkroom drying rings, subtle chemical clouding & silver specks
    x, y = make_grid()
    clouds = fbm_noise(rng, [(14, 18, 0.45), (42, 54, 0.35), (120, 150, 0.20)])
    rings = np.clip((np.abs(clouds - 0.56) < 0.022).astype(np.float32) * (0.35 + 0.65 * smooth_noise(rng, 20, 26)), 0.0, 1.0)
    img = Image.new("L", (W, H), 0)
    draw = ImageDraw.Draw(img)
    for _ in range(95):
        cx = int(rng.uniform(0, W))
        cy = int(rng.uniform(0, H))
        rx = int(rng.uniform(8, 38))
        ry = int(rng.uniform(6, 30))
        op = int(rng.uniform(18, 52))
        draw.arc([cx - rx, cy - ry, cx + rx, cy + ry], int(rng.uniform(0, 360)), int(rng.uniform(60, 240)), fill=op, width=int(rng.uniform(1, 3)))
    for _ in range(380):
        sx = int(rng.uniform(0, W))
        sy = int(rng.uniform(0, H))
        sr = int(rng.uniform(1, 3))
        op = int(rng.uniform(70, 195))
        draw.ellipse([sx - sr, sy - sr, sx + sr, sy + sr], fill=op)
    img = img.filter(ImageFilter.GaussianBlur(radius=0.8))
    chem = np.asarray(img, dtype=np.float32) + rings * 55.0 + np.clip(clouds - 0.65, 0.0, 1.0) * 95.0
    return np.stack([chem * 1.02, chem * 0.99, chem * 0.94], axis=-1)


def gen_tex_risograph(rng: np.random.Generator) -> np.ndarray:
    # 50%-gray Overlay blend: rotated stippled risograph soy-ink grain + tactile matte tooth
    x_px = np.arange(W, dtype=np.float32)[None, :]
    y_px = np.arange(H, dtype=np.float32)[:, None]
    theta = math.radians(37.5)
    u = x_px * math.cos(theta) - y_px * math.sin(theta)
    v = x_px * math.sin(theta) + y_px * math.cos(theta)
    stipple = np.cos(u * (math.tau / 4.2)) * np.cos(v * (math.tau / 4.2))
    paper = (fbm_noise(rng, [(36, 45, 0.45), (140, 175, 0.35), (360, 450, 0.20)]) - 0.5) * 44.0
    ink_grit = rng.normal(0.0, 1.0, (H, W)).astype(np.float32) * 14.0
    val = 128.0 + stipple * 22.0 + paper + ink_grit
    return np.stack([val * 1.005, val, val * 0.99], axis=-1)


def gen_tex_glitch(rng: np.random.Generator) -> np.ndarray:
    # Black ground, Screen blend: horizontal tape tracking bands + subtle RGB sync streaks
    canvas = np.zeros((H, W, 3), dtype=np.float32)
    row_noise = rng.uniform(0.0, 1.0, H).astype(np.float32)
    for _ in range(18):
        y0 = int(rng.uniform(0, H - 18))
        bh = int(rng.uniform(2, 16))
        x0 = int(rng.uniform(0, W * 0.55))
        bw = int(rng.uniform(W * 0.25, W - x0))
        strength = rng.uniform(45.0, 135.0)
        shift = int(rng.uniform(4, 22))
        x1 = min(W, x0 + bw)
        x_r1 = min(W, x1 + shift)
        canvas[y0 : y0 + bh, x0:x1, 1] += strength * 0.85
        canvas[y0 : y0 + bh, max(0, x0 - shift) : max(0, x1 - shift), 2] += strength * 1.05
        canvas[y0 : y0 + bh, min(W - 1, x0 + shift) : x_r1, 0] += strength * 0.95
    band_grain = ((row_noise > 0.91).astype(np.float32)[:, None] * rng.uniform(0.0, 1.0, (H, W)) * 55.0)
    canvas[:, :, 0] += band_grain * 0.9
    canvas[:, :, 1] += band_grain * 0.95
    canvas[:, :, 2] += band_grain * 1.05
    return canvas


def gen_tex_bokeh(rng: np.random.Generator) -> np.ndarray:
    # Black ground, Screen blend: dreamy out-of-focus specular bokeh circles with soft bright rim
    acc = np.zeros((H, W, 3), dtype=np.float32)
    x, y = make_grid()
    aspect = H / W
    palette = [
        (1.0, 0.92, 0.78),
        (1.0, 0.86, 0.68),
        (0.92, 0.96, 1.0),
        (1.0, 0.95, 0.88),
    ]
    for _ in range(38):
        cx = float(rng.uniform(0.04, 0.96))
        cy = float(rng.uniform(0.04, 0.96))
        rad = float(rng.uniform(0.032, 0.115))
        dist = np.sqrt((x - cx) ** 2 + ((y - cy) * aspect) ** 2) / rad
        disc = np.clip(1.0 - smooth_step_arr(0.86, 1.04, dist), 0.0, 1.0)
        rim = np.exp(-((dist - 0.84) / 0.12) ** 2).astype(np.float32)
        shape = disc * 0.52 + rim * 0.65
        amp = float(rng.uniform(34.0, 118.0))
        tint = palette[int(rng.integers(0, len(palette)))]
        acc[:, :, 0] += shape * amp * tint[0]
        acc[:, :, 1] += shape * amp * tint[1]
        acc[:, :, 2] += shape * amp * tint[2]
    return acc


def smooth_step_arr(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / max(edge1 - edge0, 1e-6), 0.0, 1.0)
    return (t * t * (3.0 - 2.0 * t)).astype(np.float32)


def gen_tex_rain(rng: np.random.Generator) -> np.ndarray:
    # Black ground, Screen blend: misty glass raindrop specular beads + vertical runoff trails
    img = Image.new("L", (W, H), 0)
    draw = ImageDraw.Draw(img)
    for _ in range(28):
        x0 = float(rng.uniform(20, W - 20))
        y0 = float(rng.uniform(0, H * 0.75))
        length = float(rng.uniform(90, 420))
        wobble = float(rng.uniform(-16, 16))
        op = int(rng.uniform(35, 90))
        draw.line([(x0, y0), (x0 + wobble * 0.5, y0 + length * 0.5), (x0 + wobble, y0 + length)], fill=op, width=int(rng.uniform(2, 5)))
        head_r = int(rng.uniform(4, 9))
        hy = int(min(H - 10, y0 + length))
        hx = int(x0 + wobble)
        draw.ellipse([hx - head_r, hy - head_r, hx + head_r, hy + head_r], fill=min(220, op + 95))
    for _ in range(220):
        dx = int(rng.uniform(10, W - 10))
        dy = int(rng.uniform(10, H - 10))
        dr = int(rng.uniform(2, 7))
        op = int(rng.uniform(55, 165))
        draw.ellipse([dx - dr, dy - dr, dx + dr, dy + dr], fill=op)
    blurred = img.filter(ImageFilter.GaussianBlur(radius=1.8))
    arr = np.asarray(blurred, dtype=np.float32)
    mist = fbm_noise(rng, [(10, 14, 0.7), (30, 38, 0.3)]) * 26.0
    return np.stack([arr * 0.94 + mist * 0.9, arr * 0.98 + mist * 0.96, arr * 1.04 + mist * 1.05], axis=-1)


def gen_tex_prism_glass(rng: np.random.Generator) -> np.ndarray:
    # Black ground, Screen blend: split-diopter prism refraction beams & spectral dispersion
    x, y = make_grid()
    turb = fbm_noise(rng, [(8, 10, 0.7), (22, 28, 0.3)])
    d_main = (x * 0.78 + y * 0.62) + (turb - 0.5) * 0.04
    beam_r = np.exp(-((d_main - 0.66) / 0.048) ** 2).astype(np.float32)
    beam_g = np.exp(-((d_main - 0.70) / 0.052) ** 2).astype(np.float32)
    beam_b = np.exp(-((d_main - 0.745) / 0.058) ** 2).astype(np.float32)
    beam2 = gaussian_lobe(x, y, 0.82, 0.25, 0.14, 0.42, 0.55)
    r = beam_r * 210.0 + beam2 * 110.0
    g = beam_g * 205.0 + beam2 * 145.0
    b = beam_b * 235.0 + beam2 * 185.0
    return np.stack([r, g, b], axis=-1)


def gen_tex_wetplate(rng: np.random.Generator) -> np.ndarray:
    # 50%-gray Overlay blend: hand-poured wet-plate collodion organic dark edge + brushed emulsion
    x, y = make_grid()
    edge_dist = np.maximum(np.abs(x - 0.5) * 2.0, np.abs(y - 0.5) * 2.0)
    pour_swirl = fbm_noise(rng, [(10, 12, 0.5), (28, 36, 0.3), (75, 95, 0.2)])
    vig = smooth_step_arr(0.68, 1.02, edge_dist + (pour_swirl - 0.5) * 0.24)
    streaks = (fbm_noise(rng, [(8, 70, 0.6), (22, 160, 0.4)]) - 0.5) * 28.0
    base = 128.0 + streaks - vig * 92.0
    return np.stack([base * 1.01, base * 0.99, base * 0.95], axis=-1)


def gen_tex_frost(rng: np.random.Generator) -> np.ndarray:
    # 50%-gray Soft-Light blend: frosted optical glass diffusion veil heavier around edges
    x, y = make_grid()
    r2 = ((x - 0.5) * 2.0) ** 2 + ((y - 0.5) * 2.0) ** 2
    halo = smooth_step_arr(0.35, 1.75, np.sqrt(r2))
    frost_grain = (fbm_noise(rng, [(45, 58, 0.5), (140, 175, 0.35), (360, 450, 0.15)]) - 0.5) * 32.0
    val = 128.0 + halo * 52.0 + frost_grain * (0.45 + 0.55 * halo)
    return np.stack([val * 0.99, val, val * 1.02], axis=-1)


GENERATORS = [
    ("leak-amber", gen_leak_amber),
    ("leak-crimson", gen_leak_crimson),
    ("leak-sunset", gen_leak_sunset),
    ("leak-prism", gen_leak_prism),
    ("leak-halo", gen_leak_halo),
    ("leak-anamorphic", gen_leak_anamorphic),
    ("leak-burn", gen_leak_burn),
    ("leak-gold", gen_leak_gold),
    ("leak-emerald", gen_leak_emerald),
    ("leak-rose", gen_leak_rose),
    ("tex-dust", gen_tex_dust),
    ("tex-dust-heavy", gen_tex_dust_heavy),
    ("tex-scratches", gen_tex_scratches),
    ("tex-patina", gen_tex_patina),
    ("tex-speckle", gen_tex_speckle),
    ("tex-emulsion", gen_tex_emulsion),
    ("tex-cotton", gen_tex_cotton),
    ("tex-archival", gen_tex_archival),
    ("tex-newsprint", gen_tex_newsprint),
    ("tex-crease", gen_tex_crease),
    ("tex-linen", gen_tex_linen),
    ("tex-risograph", gen_tex_risograph),
    ("tex-vhs", gen_tex_vhs),
    ("tex-crt", gen_tex_crt),
    ("tex-chroma", gen_tex_chroma),
    ("tex-halftone", gen_tex_halftone),
    ("tex-ccd", gen_tex_ccd),
    ("tex-glitch", gen_tex_glitch),
    ("tex-bokeh", gen_tex_bokeh),
    ("tex-rain", gen_tex_rain),
    ("tex-prism-glass", gen_tex_prism_glass),
    ("tex-wetplate", gen_tex_wetplate),
    ("tex-frost", gen_tex_frost),
]


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for idx, (name, fn) in enumerate(GENERATORS):
        rng = np.random.default_rng(20261215 + idx * 97)
        rgb = fn(rng)
        save_texture(name, rgb)
        print(f"Generated {name}.webp + {name}-thumb.webp")


if __name__ == "__main__":
    main()
