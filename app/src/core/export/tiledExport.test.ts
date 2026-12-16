import { describe, expect, it } from 'vitest';
import { BUILTIN_FILTERS, resolveFilterLut } from '../filters/catalog';
import { STRESS_EDIT_DOCUMENT } from '../perf/stressBenchmark';
import { processPixels } from '../pipeline/canvas2dRenderer';
import { cloneEdit } from '../utils/editDiff';
import {
  buildTileGrid,
  computeTilePadding,
  shouldUseTiledExport,
} from './tiledExport';

function buildMultiFeatureImage(width: number, height: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const nx = x / Math.max(1, width - 1);
      const ny = y / Math.max(1, height - 1);

      let r = Math.round(nx * 210 + 18);
      let g = Math.round(ny * 200 + 22);
      let b = Math.round((1 - nx * 0.6) * 190 + 20);

      // Add high-frequency edge detail and a bright specular highlight straddling interior tile seams.
      if (((Math.floor(x / 8) + Math.floor(y / 8)) & 1) === 0 && x > 70 && x < 140 && y > 60 && y < 130) {
        r = Math.min(255, r + 35);
        g = Math.max(0, g - 20);
      }
      const distHotspot = Math.hypot(x - 96, y - 96);
      if (distHotspot < 18) {
        r = 250;
        g = 244;
        b = 232;
      }

      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = 255;
    }
  }
  return buf;
}

function cropRgbaRect(
  src: Uint8ClampedArray,
  srcW: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rw * rh * 4);
  for (let y = 0; y < rh; y++) {
    const srcStart = ((ry + y) * srcW + rx) * 4;
    const dstStart = y * rw * 4;
    out.set(src.subarray(srcStart, srcStart + rw * 4), dstStart);
  }
  return out;
}

function channelMeans(rgba: Uint8ClampedArray): [number, number, number] {
  const count = rgba.length / 4;
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < count; i++) {
    const idx = i * 4;
    r += rgba[idx];
    g += rgba[idx + 1];
    b += rgba[idx + 2];
  }
  return [r / count, g / count, b / count];
}

describe('tiledExport', () => {
  it('routes 48MP and >4096px dimensions to tiled export while leaving 12MP direct', () => {
    expect(shouldUseTiledExport(4032, 3024, 8192)).toBe(false);
    expect(shouldUseTiledExport(8064, 6048, 8192)).toBe(true);
    expect(shouldUseTiledExport(5000, 2000, 8192)).toBe(true);
    expect(shouldUseTiledExport(3000, 3000, 2048)).toBe(true);
  });

  it('partitions 48MP 8064x6048 with complete coverage and bounded padding', () => {
    const pad = computeTilePadding(STRESS_EDIT_DOCUMENT, 8064, 6048);
    expect(pad).toBeGreaterThan(20);
    expect(pad).toBeLessThanOrEqual(256);

    const tiles = buildTileGrid(8064, 6048, 1536, pad);
    expect(tiles.length).toBe(6 * 4);

    let coveredPixels = 0;
    for (const tile of tiles) {
      coveredPixels += tile.width * tile.height;
      expect(tile.paddedX).toBeLessThanOrEqual(tile.x);
      expect(tile.paddedY).toBeLessThanOrEqual(tile.y);
      expect(tile.paddedX + tile.paddedWidth).toBeGreaterThanOrEqual(tile.x + tile.width);
      expect(tile.paddedY + tile.paddedHeight).toBeGreaterThanOrEqual(tile.y + tile.height);
      expect(tile.cropOffsetX).toBe(tile.x - tile.paddedX);
      expect(tile.cropOffsetY).toBe(tile.y - tile.paddedY);
    }
    expect(coveredPixels).toBe(8064 * 6048);
  });

  it('matches full-frame processing pixel-for-pixel across tiled seams under stress edits', () => {
    const width = 256;
    const height = 192;
    const src = buildMultiFeatureImage(width, height);
    const edit = cloneEdit(STRESS_EDIT_DOCUMENT);
    const lut = resolveFilterLut(edit.filter.id, []);

    const fullOut = processPixels(src, width, height, edit, {
      lut,
      grainSeed: 'parity-seed-1',
    });

    const pad = computeTilePadding(edit, width, height);
    const tiles = buildTileGrid(width, height, 96, pad);
    expect(tiles.length).toBeGreaterThanOrEqual(6);

    const stitched = new Uint8ClampedArray(width * height * 4);
    for (const tile of tiles) {
      const paddedSrc = cropRgbaRect(
        src,
        width,
        tile.paddedX,
        tile.paddedY,
        tile.paddedWidth,
        tile.paddedHeight,
      );
      const paddedOut = processPixels(
        paddedSrc,
        tile.paddedWidth,
        tile.paddedHeight,
        edit,
        {
          lut,
          grainSeed: 'parity-seed-1',
          tileContext: {
            fullWidth: width,
            fullHeight: height,
            offsetX: tile.paddedX,
            offsetY: tile.paddedY,
          },
        },
      );

      for (let row = 0; row < tile.height; row++) {
        const srcRowStart = ((tile.cropOffsetY + row) * tile.paddedWidth + tile.cropOffsetX) * 4;
        const dstRowStart = ((tile.y + row) * width + tile.x) * 4;
        stitched.set(
          paddedOut.subarray(srcRowStart, srcRowStart + tile.width * 4),
          dstRowStart,
        );
      }
    }

    let maxDelta = 0;
    let totalDelta = 0;
    const channels = width * height * 3;
    for (let i = 0; i < width * height; i++) {
      const idx = i * 4;
      for (let c = 0; c < 3; c++) {
        const diff = Math.abs(fullOut[idx + c] - stitched[idx + c]);
        if (diff > maxDelta) maxDelta = diff;
        totalDelta += diff;
      }
    }

    expect(maxDelta).toBeLessThanOrEqual(1);
    expect(totalDelta / channels).toBeLessThan(0.05);
  });

  it('maintains deterministic preset color/monochrome regression fingerprints', () => {
    const w = 32;
    const h = 24;
    const neutralChart = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const v = 32 + Math.round(((i % w) / (w - 1)) * 192);
      const idx = i * 4;
      neutralChart[idx] = v;
      neutralChart[idx + 1] = v;
      neutralChart[idx + 2] = v;
      neutralChart[idx + 3] = 255;
    }

    const applyFilterId = (filterId: string) => {
      const edit = cloneEdit({
        ...STRESS_EDIT_DOCUMENT,
        adjust: {
          exposure: 0,
          contrast: 0,
          highlights: 0,
          shadows: 0,
          temperature: 0,
          tint: 0,
          saturation: 0,
          sharpen: 0,
          vignette: 0,
        },
        effects: {
          grain: { amount: 0, size: 'medium', color: false },
          halation: { amount: 0, radius: 0.4 },
          blur: 0,
          aberration: 0,
          lightLeak: { id: null, intensity: 0, rotation90: 0 },
          texture: { id: null, intensity: 0, rotation90: 0 },
        },
        filter: { id: filterId, intensity: 1 },
      });
      const def = BUILTIN_FILTERS.find((f) => f.id === filterId);
      expect(def).toBeDefined();
      return processPixels(neutralChart, w, h, edit, { lut: def!.getLut(), grainSeed: 'reg' });
    };

    const bw = applyFilterId('velum-noir');
    const [bwR, bwG, bwB] = channelMeans(bw);
    expect(Math.abs(bwR - bwG)).toBeLessThan(2);
    expect(Math.abs(bwR - bwB)).toBeLessThan(2);

    const warm = applyFilterId('velum-amber');
    const [warmR, , warmB] = channelMeans(warm);
    expect(warmR).toBeGreaterThan(warmB);

    const cool = applyFilterId('velum-cobalto');
    const [coolR, , coolB] = channelMeans(cool);
    expect(coolB).toBeGreaterThan(coolR);

    const featureChart = buildMultiFeatureImage(w, h);
    const stressA = processPixels(featureChart, w, h, cloneEdit(STRESS_EDIT_DOCUMENT), {
      lut: resolveFilterLut(STRESS_EDIT_DOCUMENT.filter.id, []),
      grainSeed: 'reg-stress',
    });
    const stressB = processPixels(featureChart, w, h, cloneEdit(STRESS_EDIT_DOCUMENT), {
      lut: resolveFilterLut(STRESS_EDIT_DOCUMENT.filter.id, []),
      grainSeed: 'reg-stress',
    });
    expect(stressA).toEqual(stressB);
  });
});
