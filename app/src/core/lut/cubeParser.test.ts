import { describe, expect, it } from 'vitest';
import {
  CubeParseError,
  packLutTo2DAtlas,
  parseCubeLut,
  sampleLut3D,
} from './cubeParser';

/** Helper to generate a clean-room identity or channel-transformed 3D .cube text. */
function buildCubeText(
  size: number,
  options?: {
    title?: string;
    domainMin?: [number, number, number];
    domainMax?: [number, number, number];
    transform?: (r: number, g: number, b: number) => [number, number, number];
  },
): string {
  const lines: string[] = ['# Generated test 3D LUT'];
  if (options?.title !== undefined) {
    lines.push(`TITLE "${options.title}"`);
  }
  lines.push(`LUT_3D_SIZE ${size}`);
  if (options?.domainMin) {
    lines.push(`DOMAIN_MIN ${options.domainMin.join(' ')}`);
  }
  if (options?.domainMax) {
    lines.push(`DOMAIN_MAX ${options.domainMax.join(' ')}`);
  }
  lines.push('');

  const denom = size - 1;
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const rn = r / denom;
        const gn = g / denom;
        const bn = b / denom;
        const [or, og, ob] = options?.transform
          ? options.transform(rn, gn, bn)
          : [rn, gn, bn];
        lines.push(`${or.toFixed(6)} ${og.toFixed(6)} ${ob.toFixed(6)}`);
      }
    }
  }
  return lines.join('\n');
}

describe('parseCubeLut', () => {
  it('parses headers, comments, CRLF endings, DOMAIN_MIN/MAX, and RGB lattice entries', () => {
    const raw = [
      '# Leading comment',
      '',
      'TITLE "Velum Warm Lab"',
      'DOMAIN_MIN 0.0 0.0 0.0 # inline comment',
      'DOMAIN_MAX 1.0 1.0 1.0',
      'LUT_3D_SIZE 2',
      '',
      '0.0 0.0 0.0',
      '1.0 0.0 0.0',
      '0.0 1.0 0.0',
      '1.0 1.0 0.0',
      '0.0 0.0 1.0',
      '1.0 0.0 1.0',
      '0.0 1.0 1.0',
      '1.0 1.0 1.0 # final corner',
    ].join('\r\n');

    const lut = parseCubeLut(raw);
    expect(lut.title).toBe('Velum Warm Lab');
    expect(lut.size).toBe(2);
    expect(lut.domainMin).toEqual([0, 0, 0]);
    expect(lut.domainMax).toEqual([1, 1, 1]);
    expect(lut.data.length).toBe(2 * 2 * 2 * 3);
    expect(Array.from(lut.data.slice(0, 3))).toEqual([0, 0, 0]);
    expect(Array.from(lut.data.slice(3, 6))).toEqual([1, 0, 0]);
    expect(Array.from(lut.data.slice(21, 24))).toEqual([1, 1, 1]);
  });

  it('throws clear typed error codes for malformed .cube files', () => {
    const expectCode = (source: string, expectedCode: CubeParseError['code']) => {
      try {
        parseCubeLut(source);
        expect.fail(`Expected CubeParseError with code ${expectedCode}`);
      } catch (err) {
        expect(err).toBeInstanceOf(CubeParseError);
        expect((err as CubeParseError).code).toBe(expectedCode);
      }
    };

    expectCode('   \n  ', 'EMPTY_INPUT');
    expectCode('LUT_1D_SIZE 256\n0 0 0\n', 'UNSUPPORTED_1D_LUT');
    expectCode('TITLE "No Size"\n0 0 0\n', 'MISSING_SIZE');
    expectCode('LUT_3D_SIZE 1\n0 0 0\n', 'INVALID_SIZE');
    expectCode('LUT_3D_SIZE 66\n0 0 0\n', 'INVALID_SIZE');
    expectCode('LUT_3D_SIZE 2\nLUT_3D_SIZE 2\n', 'DUPLICATE_SIZE');
    expectCode(
      'LUT_3D_SIZE 2\nDOMAIN_MIN 1 0 0\nDOMAIN_MAX 0.5 1 1\n' + '0 0 0\n'.repeat(8),
      'INVALID_DOMAIN',
    );
    expectCode('LUT_3D_SIZE 2\n0 0\n', 'INVALID_DATA_ROW');
    expectCode('LUT_3D_SIZE 2\n0 0 0\n1 1 1\n', 'DATA_COUNT_MISMATCH');
  });
});

describe('sampleLut3D', () => {
  it('reproduces identity colors accurately with trilinear interpolation', () => {
    const cube = buildCubeText(5, { title: 'Identity 5' });
    const lut = parseCubeLut(cube);

    const probes: [number, number, number][] = [
      [0, 0, 0],
      [1, 1, 1],
      [0.25, 0.5, 0.75],
      [0.13, 0.87, 0.42],
    ];

    for (const [r, g, b] of probes) {
      const [or, og, ob] = sampleLut3D(lut, r, g, b);
      expect(or).toBeCloseTo(r, 5);
      expect(og).toBeCloseTo(g, 5);
      expect(ob).toBeCloseTo(b, 5);
    }
  });

  it('respects custom DOMAIN_MIN / DOMAIN_MAX and clamps out-of-domain inputs', () => {
    const cube = buildCubeText(2, {
      domainMin: [0.2, 0.2, 0.2],
      domainMax: [0.8, 0.8, 0.8],
      transform: (r, g, b) => [b, g, r], // swap R and B channels
    });
    const lut = parseCubeLut(cube);

    // Midpoint of [0.2, 0.8] is 0.5 -> normalized 0.5
    const mid = sampleLut3D(lut, 0.8, 0.5, 0.2);
    expect(mid[0]).toBeCloseTo(0, 5); // swapped from B=0.2 -> 0
    expect(mid[1]).toBeCloseTo(0.5, 5);
    expect(mid[2]).toBeCloseTo(1, 5); // swapped from R=0.8 -> 1

    // Out-of-domain inputs clamp cleanly to endpoints
    const clamped = sampleLut3D(lut, 1.5, -0.5, 0.2);
    expect(clamped[0]).toBeCloseTo(0, 5);
    expect(clamped[1]).toBeCloseTo(0, 5);
    expect(clamped[2]).toBeCloseTo(1, 5);
  });
});

describe('packLutTo2DAtlas', () => {
  it('packs 3D slices into a compact RGBA8 2D tile grid with exact pixel coordinates', () => {
    const cube = buildCubeText(4, { title: 'Identity 4' });
    const lut = parseCubeLut(cube);
    const atlas = packLutTo2DAtlas(lut);

    expect(atlas.size).toBe(4);
    expect(atlas.cols).toBe(2);
    expect(atlas.rows).toBe(2);
    expect(atlas.width).toBe(8);
    expect(atlas.height).toBe(8);
    expect(atlas.pixels.length).toBe(8 * 8 * 4);

    // Verify blue slice b=3 (tileCol=1, tileRow=1), g=3, r=0 -> (R=0, G=255, B=255, A=255)
    const x = 1 * 4 + 0;
    const y = 1 * 4 + 3;
    const offset = (y * atlas.width + x) * 4;
    expect(atlas.pixels[offset]).toBe(0);
    expect(atlas.pixels[offset + 1]).toBe(255);
    expect(atlas.pixels[offset + 2]).toBe(255);
    expect(atlas.pixels[offset + 3]).toBe(255);
  });

  it('keeps maximum 65^3 LUT atlas well within safe GPU 2D texture limits', () => {
    // Construct a minimal synthetic ParsedLut3D of size 65 directly for speed
    const size = 65;
    const data = new Float32Array(size * size * size * 3);
    const atlas = packLutTo2DAtlas({
      title: 'Max 65',
      size,
      domainMin: [0, 0, 0],
      domainMax: [1, 1, 1],
      data,
    });

    expect(atlas.cols).toBe(9);
    expect(atlas.rows).toBe(8);
    expect(atlas.width).toBe(585);
    expect(atlas.height).toBe(520);
    expect(atlas.width).toBeLessThan(2048);
    expect(atlas.height).toBeLessThan(2048);
  });
});
