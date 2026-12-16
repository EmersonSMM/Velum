import { describe, expect, it } from 'vitest';
import { sampleLut3D } from '../lut/cubeParser';
import type { LutPayload } from '../pipeline/types';
import type { VelumCustomLutRecord } from '../types/edit';
import {
  BUILTIN_FILTERS,
  BUILTIN_LUT_SIZE,
  getBuiltInFilterById,
  resolveFilterLut,
} from './catalog';

describe('BUILTIN_FILTERS catalog', () => {
  it('exposes all 50 built-in filters with unique IDs, bilingual labels, and balanced categories', () => {
    expect(BUILTIN_FILTERS).toHaveLength(50);

    const uniqueIds = new Set(BUILTIN_FILTERS.map((f) => f.id));
    expect(uniqueIds.size).toBe(50);

    const counts = { film: 0, bw: 0, vintage: 0, moody: 0, warm: 0, cool: 0 };
    for (const filter of BUILTIN_FILTERS) {
      expect(filter.labelEs.trim().length).toBeGreaterThan(0);
      expect(filter.labelEn.trim().length).toBeGreaterThan(0);
      counts[filter.category] += 1;
    }

    expect(counts).toEqual({ film: 10, bw: 10, vintage: 10, moody: 10, warm: 5, cool: 5 });
  });

  it('generates valid 17^3 * 3 Float32Array LUTs with finite values in [0, 1] and caches them', () => {
    const expectedLength = BUILTIN_LUT_SIZE * BUILTIN_LUT_SIZE * BUILTIN_LUT_SIZE * 3;

    for (const filter of BUILTIN_FILTERS) {
      const lut = filter.getLut();
      const cached = filter.getLut();

      expect(cached).toBe(lut);
      expect(lut.id).toBe(filter.id);
      expect(lut.size).toBe(17);
      expect(lut.domainMin).toEqual([0, 0, 0]);
      expect(lut.domainMax).toEqual([1, 1, 1]);
      expect(lut.data).toBeInstanceOf(Float32Array);
      expect(lut.data.length).toBe(expectedLength);

      let minVal = Infinity;
      let maxVal = -Infinity;
      let allFinite = true;
      for (let i = 0; i < lut.data.length; i++) {
        const value = lut.data[i];
        if (!Number.isFinite(value)) {
          allFinite = false;
        }
        if (value < minVal) minVal = value;
        if (value > maxVal) maxVal = value;
      }
      expect(allFinite).toBe(true);
      expect(minVal).toBeGreaterThanOrEqual(0);
      expect(maxVal).toBeLessThanOrEqual(1);
    }
  });

  it('produces genuinely distinct filmic looks and monotonic neutral gray ramps', () => {
    const luts = BUILTIN_FILTERS.map((filter) => filter.getLut());

    // Monotonic luminance along the neutral diagonal from black to white
    for (const lut of luts) {
      let prevLuma = -1;
      for (let i = 0; i < lut.size; i++) {
        const idx = ((i * lut.size + i) * lut.size + i) * 3;
        const luminance =
          0.2126 * lut.data[idx] +
          0.7152 * lut.data[idx + 1] +
          0.0722 * lut.data[idx + 2];
        expect(luminance).toBeGreaterThan(prevLuma);
        prevLuma = luminance;
      }
    }

    // Every pair of filters must be measurably distinct across the 3D lattice
    for (let a = 0; a < luts.length; a++) {
      for (let b = a + 1; b < luts.length; b++) {
        const dataA = luts[a].data;
        const dataB = luts[b].data;
        let sumSq = 0;
        for (let i = 0; i < dataA.length; i++) {
          const d = dataA[i] - dataB[i];
          sumSq += d * d;
        }
        const rmsDiff = Math.sqrt(sumSq / dataA.length);
        expect(rmsDiff).toBeGreaterThan(0.01);
      }
    }
  });

  it('produces neutral or near-neutral monochrome outputs for all 10 B&W filters', () => {
    const bwFilters = BUILTIN_FILTERS.filter((f) => f.category === 'bw');
    expect(bwFilters.map((f) => f.id)).toEqual([
      'velum-plata',
      'velum-noir',
      'velum-grafito',
      'velum-ceniza',
      'velum-cromo',
      'velum-velo',
      'velum-infrarrojo',
      'velum-orto',
      'velum-selenio',
      'velum-alto',
    ]);

    const maxAllowedSpread: Record<string, number> = {
      'velum-plata': 0.002,
      'velum-noir': 0.002,
      'velum-grafito': 0.015,
      'velum-ceniza': 0.025,
      'velum-cromo': 0.016,
      'velum-velo': 0.014,
      'velum-infrarrojo': 0.002,
      'velum-orto': 0.002,
      'velum-selenio': 0.025,
      'velum-alto': 0.002,
    };

    const chromaticProbes: readonly [number, number, number][] = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [0.85, 0.35, 0.15],
      [0.15, 0.55, 0.85],
      [0.5, 0.5, 0.5],
    ];

    for (const filter of bwFilters) {
      const lut = filter.getLut();
      const tolerance = maxAllowedSpread[filter.id];

      for (let i = 0; i < lut.data.length; i += 3) {
        const r = lut.data[i];
        const g = lut.data[i + 1];
        const b = lut.data[i + 2];
        const spread = Math.max(r, g, b) - Math.min(r, g, b);
        expect(spread).toBeLessThanOrEqual(tolerance);
      }

      const sampledLut = { title: filter.labelEn, ...lut };
      for (const [r, g, b] of chromaticProbes) {
        const [or, og, ob] = sampleLut3D(sampledLut, r, g, b);
        const spread = Math.max(or, og, ob) - Math.min(or, og, ob);
        expect(spread).toBeLessThanOrEqual(tolerance);
      }
    }

    // Grafito should have a noticeably higher matte black floor than crisp Plata & Noir
    const plataLut = getBuiltInFilterById('velum-plata')!.getLut();
    const grafitoLut = getBuiltInFilterById('velum-grafito')!.getLut();
    expect(grafitoLut.data[0]).toBeGreaterThan(plataLut.data[0] + 0.02);
  });
});

describe('getBuiltInFilterById & resolveFilterLut', () => {
  it('looks up built-in filters and returns undefined for unknown IDs', () => {
    const amber = getBuiltInFilterById('velum-amber');
    expect(amber).toBeDefined();
    expect(amber?.labelEs).toBe('Ámbar');
    expect(amber?.labelEn).toBe('Amber');

    expect(getBuiltInFilterById('non-existent-filter')).toBeUndefined();
  });

  it('resolves built-in filters, VelumCustomLutRecord entries, and LutPayload entries cleanly', () => {
    expect(resolveFilterLut(null)).toBeNull();
    expect(resolveFilterLut(undefined)).toBeNull();
    expect(resolveFilterLut('')).toBeNull();
    expect(resolveFilterLut('unknown-id')).toBeNull();

    const builtIn = resolveFilterLut('velum-cobalto');
    expect(builtIn).not.toBeNull();
    expect(builtIn?.id).toBe('velum-cobalto');
    expect(builtIn?.size).toBe(17);

    const customFloats = new Float32Array(2 * 2 * 2 * 3);
    for (let i = 0; i < customFloats.length; i++) {
      customFloats[i] = (i % 3) * 0.25;
    }
    const customRecord: VelumCustomLutRecord = {
      id: 'custom-lut-1',
      title: 'Studio Test',
      size: 2,
      domainMin: [0, 0, 0],
      domainMax: [1, 1, 1],
      data: customFloats.buffer.slice(0),
      favorite: false,
      createdAt: '2026-12-15T00:00:00.000Z',
    };

    const resolvedRecord = resolveFilterLut('custom-lut-1', [customRecord]);
    expect(resolvedRecord).not.toBeNull();
    expect(resolvedRecord?.id).toBe('custom-lut-1');
    expect(resolvedRecord?.size).toBe(2);
    expect(resolvedRecord?.data).toBeInstanceOf(Float32Array);
    expect(Array.from(resolvedRecord!.data)).toEqual(Array.from(customFloats));
    // Same identity across calls so renderers skip re-uploading the LUT texture.
    expect(resolveFilterLut('custom-lut-1', [customRecord])?.data).toBe(resolvedRecord!.data);

    const payloadEntry: LutPayload = {
      id: 'custom-payload-2',
      size: 2,
      domainMin: [0, 0, 0],
      domainMax: [1, 1, 1],
      data: new Float32Array(24).fill(0.5),
    };
    const resolvedPayload = resolveFilterLut('custom-payload-2', [customRecord, payloadEntry]);
    expect(resolvedPayload).not.toBeNull();
    expect(resolvedPayload?.id).toBe('custom-payload-2');
    expect(resolvedPayload?.data[0]).toBeCloseTo(0.5, 5);
  });
});
