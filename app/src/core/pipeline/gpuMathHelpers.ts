import type { LutPayload, RenderInput } from './types';

function hash2d(x: number, y: number, salt: number): number {
  let h = Math.imul(x + salt * 374761393, 668265263) ^ Math.imul(y + salt * 1274126177, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function triUniformChannel(x: number, y: number, channelSalt: number): number {
  const u1 = hash2d(x, y, channelSalt * 3 + 1);
  const u2 = hash2d(x, y, channelSalt * 3 + 7);
  const u3 = hash2d(x, y, channelSalt * 3 + 13);
  const val = Math.round(((u1 + u2 + u3) / 3) * 255);
  return val < 0 ? 0 : val > 255 ? 255 : val;
}

/**
 * Generate a deterministic `tileSize × tileSize × 4` RGBA tile of approximately
 * Gaussian film grain centered at 127.5 for 1-fetch GPU grain modulation.
 */
export function generateTileableGrainRgba(tileSize = 256): Uint8Array {
  const size = Math.max(8, Math.round(tileSize));
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      data[idx] = triUniformChannel(x, y, 1);
      data[idx + 1] = triUniformChannel(x, y, 2);
      data[idx + 2] = triUniformChannel(x, y, 3);
      data[idx + 3] = triUniformChannel(x, y, 4);
    }
  }
  return data;
}

function sampleLutPoint(data: Float32Array, size: number, r: number, g: number, b: number, c: number): number {
  return data[((b * size + g) * size + r) * 3 + c];
}

/**
 * Trilinearly resample a 3D LUT down to `targetSize³` when `lut.size > targetSize`
 * to keep interactive preview uploads and texture caches compact.
 */
export function downsampleLut3D(lut: LutPayload, targetSize = 33): LutPayload {
  if (lut.size <= targetSize || lut.size < 2 || targetSize < 2) {
    return lut;
  }

  const srcSize = lut.size;
  const dst = new Float32Array(targetSize * targetSize * targetSize * 3);
  const maxSrc = srcSize - 1;
  const maxDst = targetSize - 1;

  for (let bz = 0; bz < targetSize; bz++) {
    const bPos = (bz / maxDst) * maxSrc;
    const b0 = Math.min(maxSrc, Math.floor(bPos));
    const b1 = Math.min(maxSrc, b0 + 1);
    const fb = bPos - b0;

    for (let gy = 0; gy < targetSize; gy++) {
      const gPos = (gy / maxDst) * maxSrc;
      const g0 = Math.min(maxSrc, Math.floor(gPos));
      const g1 = Math.min(maxSrc, g0 + 1);
      const fg = gPos - g0;

      for (let rx = 0; rx < targetSize; rx++) {
        const rPos = (rx / maxDst) * maxSrc;
        const r0 = Math.min(maxSrc, Math.floor(rPos));
        const r1 = Math.min(maxSrc, r0 + 1);
        const fr = rPos - r0;

        const outIdx = ((bz * targetSize + gy) * targetSize + rx) * 3;
        for (let c = 0; c < 3; c++) {
          const c000 = sampleLutPoint(lut.data, srcSize, r0, g0, b0, c);
          const c100 = sampleLutPoint(lut.data, srcSize, r1, g0, b0, c);
          const c010 = sampleLutPoint(lut.data, srcSize, r0, g1, b0, c);
          const c110 = sampleLutPoint(lut.data, srcSize, r1, g1, b0, c);
          const c001 = sampleLutPoint(lut.data, srcSize, r0, g0, b1, c);
          const c101 = sampleLutPoint(lut.data, srcSize, r1, g0, b1, c);
          const c011 = sampleLutPoint(lut.data, srcSize, r0, g1, b1, c);
          const c111 = sampleLutPoint(lut.data, srcSize, r1, g1, b1, c);

          const x00 = c000 + (c100 - c000) * fr;
          const x10 = c010 + (c110 - c010) * fr;
          const x01 = c001 + (c101 - c001) * fr;
          const x11 = c011 + (c111 - c011) * fr;

          const y0 = x00 + (x10 - x00) * fg;
          const y1 = x01 + (x11 - x01) * fg;

          dst[outIdx + c] = y0 + (y1 - y0) * fb;
        }
      }
    }
  }

  return {
    id: lut.id,
    size: targetSize,
    domainMin: [...lut.domainMin],
    domainMax: [...lut.domainMax],
    data: dst,
  };
}

export interface StageCacheKeys {
  geometryKey: string;
  blurKey: string | null;
  halationKey: string | null;
}

/**
 * Derive stage cache keys so expensive FBO passes (1/2-res separable blur and
 * 1/4-res halation pyramid) only recompute when their upstream inputs change.
 */
export function buildStageCacheKeys(
  input: Pick<RenderInput, 'edit'>,
  geometryKey: string,
): StageCacheKeys {
  const blur = input.edit.effects.blur;
  const halation = input.edit.effects.halation;
  const mist = input.edit.effects.mist ?? 0;
  const scatterActive = halation.amount > 0.001 || mist > 0.001;
  const effectiveRadius = halation.amount > 0.001 ? halation.radius : 0.55;

  return {
    geometryKey,
    blurKey: blur > 0.001 ? `${geometryKey}|${blur.toFixed(2)}` : null,
    halationKey: scatterActive
      ? `${geometryKey}|${input.edit.adjust.exposure.toFixed(2)}|${effectiveRadius.toFixed(3)}`
      : null,
  };
}
