import { describe, expect, it } from 'vitest';
import { DEFAULT_EDIT, type VelumEditDocument } from '../types/edit';
import {
  buildStageCacheKeys,
  downsampleLut3D,
  generateTileableGrainRgba,
} from './gpuMathHelpers';
import type { LutPayload } from './types';

function makeAnalyticLut(size: number): LutPayload {
  const data = new Float32Array(size * size * size * 3);
  const max = size - 1;
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const rn = r / max;
        const gn = g / max;
        const bn = b / max;
        const idx = ((b * size + g) * size + r) * 3;
        data[idx] = Math.min(1, rn * 0.92 + 0.04);
        data[idx + 1] = Math.min(1, gn * 0.88 + bn * 0.06);
        data[idx + 2] = Math.min(1, bn * 0.9 + 0.03);
      }
    }
  }
  return {
    id: 'analytic-lut',
    size,
    domainMin: [0, 0, 0],
    domainMax: [1, 1, 1],
    data,
  };
}

function cloneEdit(): VelumEditDocument {
  return JSON.parse(JSON.stringify(DEFAULT_EDIT)) as VelumEditDocument;
}

describe('gpuMathHelpers', () => {
  it('generates deterministic 256x256 RGBA film grain tiles centered around 127.5', () => {
    const a = generateTileableGrainRgba(256);
    const b = generateTileableGrainRgba(256);

    expect(a.length).toBe(256 * 256 * 4);
    expect(a).toEqual(b);

    let sum = 0;
    let sumSq = 0;
    const count = a.length;
    for (let i = 0; i < count; i++) {
      sum += a[i];
      sumSq += a[i] * a[i];
    }
    const mean = sum / count;
    const variance = sumSq / count - mean * mean;

    expect(mean).toBeGreaterThan(124);
    expect(mean).toBeLessThan(131);
    expect(variance).toBeGreaterThan(500);
  });

  it('passes through LUTs <= 33 and accurately downsamples 65^3 LUTs to 33^3', () => {
    const small = makeAnalyticLut(17);
    expect(downsampleLut3D(small, 33)).toBe(small);

    const large = makeAnalyticLut(65);
    const reduced = downsampleLut3D(large, 33);

    expect(reduced.size).toBe(33);
    expect(reduced.data.length).toBe(33 * 33 * 33 * 3);

    // Linear affine LUT should resample with negligible trilinear error.
    let maxDiff = 0;
    const ref33 = makeAnalyticLut(33);
    for (let i = 0; i < reduced.data.length; i++) {
      maxDiff = Math.max(maxDiff, Math.abs(reduced.data[i] - ref33.data[i]));
    }
    expect(maxDiff).toBeLessThan(0.002);
  });

  it('invalidates halationKey on exposure/radius/geometry changes but not on saturation/grain/halation.amount', () => {
    const editA = cloneEdit();
    editA.effects.blur = 25;
    editA.effects.halation = { amount: 40, radius: 0.45 };

    const keysA = buildStageCacheKeys({ edit: editA }, 'geo-1');
    expect(keysA.blurKey).toBe('geo-1|25.00');
    expect(keysA.halationKey).toBe('geo-1|0.00|0.450');

    const editB = cloneEdit();
    editB.effects.blur = 25;
    editB.effects.halation = { amount: 85, radius: 0.45 };
    editB.adjust.saturation = 30;
    editB.adjust.contrast = -20;
    editB.effects.grain = { amount: 50, size: 'coarse', color: true };

    const keysB = buildStageCacheKeys({ edit: editB }, 'geo-1');
    expect(keysB.blurKey).toBe(keysA.blurKey);
    expect(keysB.halationKey).toBe(keysA.halationKey);

    const editC = cloneEdit();
    editC.effects.halation = { amount: 40, radius: 0.6 };
    const keysC = buildStageCacheKeys({ edit: editC }, 'geo-1');
    expect(keysC.halationKey).not.toBe(keysA.halationKey);

    const editD = cloneEdit();
    editD.adjust.exposure = 25;
    editD.effects.halation = { amount: 40, radius: 0.45 };
    const keysD = buildStageCacheKeys({ edit: editD }, 'geo-1');
    expect(keysD.halationKey).not.toBe(keysA.halationKey);
  });
});
