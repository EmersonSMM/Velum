/**
 * Clean-room Adobe / Iridas `.cube` 3D LUT parser, trilinear CPU sampler,
 * and 2D texture-atlas packer for WebGL2/Canvas2D fallback paths.
 */

export const MIN_LUT_3D_SIZE = 2;
export const MAX_LUT_3D_SIZE = 65;

export type CubeParseErrorCode =
  | 'EMPTY_INPUT'
  | 'UNSUPPORTED_1D_LUT'
  | 'MISSING_SIZE'
  | 'DUPLICATE_SIZE'
  | 'INVALID_SIZE'
  | 'INVALID_DOMAIN'
  | 'INVALID_DATA_ROW'
  | 'DATA_COUNT_MISMATCH';

export class CubeParseError extends Error {
  readonly code: CubeParseErrorCode;
  readonly line?: number;

  constructor(code: CubeParseErrorCode, message: string, line?: number) {
    super(line !== undefined ? `${message} (line ${line})` : message);
    this.name = 'CubeParseError';
    this.code = code;
    this.line = line;
  }
}

export interface ParsedLut3D {
  title: string;
  /** Lattice edge size N (2..65). */
  size: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  /** Flat RGB Float32Array (length = size^3 * 3), ordered red-fastest, green-middle, blue-slowest. */
  data: Float32Array;
}

export interface Lut2DAtlas {
  size: number;
  cols: number;
  rows: number;
  width: number;
  height: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  /** RGBA8 pixel buffer (length = width * height * 4), alpha = 255. */
  pixels: Uint8Array;
}

function stripComment(rawLine: string): string {
  const hashIndex = rawLine.indexOf('#');
  return (hashIndex >= 0 ? rawLine.slice(0, hashIndex) : rawLine).trim();
}

function parseTitle(rest: string): string {
  const trimmed = rest.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function parseTriple(
  tokens: string[],
  lineNumber: number,
  code: CubeParseErrorCode,
  label: string,
): [number, number, number] {
  if (tokens.length !== 3) {
    throw new CubeParseError(
      code,
      `Expected 3 numeric values for ${label}, got ${tokens.length}.`,
      lineNumber,
    );
  }
  const r = Number(tokens[0]);
  const g = Number(tokens[1]);
  const b = Number(tokens[2]);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    throw new CubeParseError(code, `Non-finite numeric value in ${label}.`, lineNumber);
  }
  return [r, g, b];
}

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/**
 * Parse an Adobe/Iridas `.cube` 3D LUT text file into a normalized `ParsedLut3D`.
 * Supports `TITLE`, `LUT_3D_SIZE` (2..65), `DOMAIN_MIN`, `DOMAIN_MAX`, `#` comments,
 * and CRLF/LF blank lines.
 */
export function parseCubeLut(source: string, fallbackTitle = 'Untitled LUT'): ParsedLut3D {
  if (typeof source !== 'string' || source.trim().length === 0) {
    throw new CubeParseError('EMPTY_INPUT', 'The .cube file is empty.');
  }

  const lines = source.split(/\r?\n/);

  let title = fallbackTitle;
  let size: number | null = null;
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  let data: Float32Array | null = null;
  let expectedEntries = 0;
  let entryIndex = 0;

  for (let i = 0; i < lines.length; i++) {
    const lineNumber = i + 1;
    const cleaned = stripComment(lines[i]);
    if (cleaned.length === 0) {
      continue;
    }

    const firstSpace = cleaned.search(/\s/);
    const keyword = firstSpace === -1 ? cleaned : cleaned.slice(0, firstSpace);
    const rest = firstSpace === -1 ? '' : cleaned.slice(firstSpace).trim();

    switch (keyword) {
      case 'TITLE': {
        const parsed = parseTitle(rest);
        if (parsed.length > 0) {
          title = parsed;
        }
        continue;
      }

      case 'LUT_1D_SIZE':
      case 'LUT_1D_INPUT_RANGE': {
        throw new CubeParseError(
          'UNSUPPORTED_1D_LUT',
          '1D .cube LUTs are not supported; please import a 3D .cube LUT (LUT_3D_SIZE).',
          lineNumber,
        );
      }

      case 'LUT_3D_SIZE': {
        if (size !== null) {
          throw new CubeParseError('DUPLICATE_SIZE', 'Duplicate LUT_3D_SIZE declaration.', lineNumber);
        }
        if (!/^\d+$/.test(rest)) {
          throw new CubeParseError(
            'INVALID_SIZE',
            `Invalid LUT_3D_SIZE value "${rest}". Expected an integer between ${MIN_LUT_3D_SIZE} and ${MAX_LUT_3D_SIZE}.`,
            lineNumber,
          );
        }
        const parsedSize = Number(rest);
        if (
          !Number.isInteger(parsedSize) ||
          parsedSize < MIN_LUT_3D_SIZE ||
          parsedSize > MAX_LUT_3D_SIZE
        ) {
          throw new CubeParseError(
            'INVALID_SIZE',
            `LUT_3D_SIZE ${parsedSize} is out of supported range (${MIN_LUT_3D_SIZE}..${MAX_LUT_3D_SIZE}).`,
            lineNumber,
          );
        }
        size = parsedSize;
        expectedEntries = size * size * size;
        data = new Float32Array(expectedEntries * 3);
        continue;
      }

      case 'DOMAIN_MIN': {
        domainMin = parseTriple(rest.split(/\s+/), lineNumber, 'INVALID_DOMAIN', 'DOMAIN_MIN');
        continue;
      }

      case 'DOMAIN_MAX': {
        domainMax = parseTriple(rest.split(/\s+/), lineNumber, 'INVALID_DOMAIN', 'DOMAIN_MAX');
        continue;
      }

      case 'LUT_3D_INPUT_RANGE': {
        const rangeTokens = rest.split(/\s+/);
        if (rangeTokens.length !== 2) {
          throw new CubeParseError(
            'INVALID_DOMAIN',
            'LUT_3D_INPUT_RANGE expects exactly 2 numeric values.',
            lineNumber,
          );
        }
        const minVal = Number(rangeTokens[0]);
        const maxVal = Number(rangeTokens[1]);
        if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
          throw new CubeParseError(
            'INVALID_DOMAIN',
            'Non-finite numeric value in LUT_3D_INPUT_RANGE.',
            lineNumber,
          );
        }
        domainMin = [minVal, minVal, minVal];
        domainMax = [maxVal, maxVal, maxVal];
        continue;
      }

      default: {
        // Ignore unknown uppercase metadata headers only if clearly non-numeric?
        // Per Adobe .cube spec, data lines consist of 3 floating-point numbers.
        if (size === null || data === null) {
          throw new CubeParseError(
            'MISSING_SIZE',
            'Encountered LUT data before LUT_3D_SIZE declaration.',
            lineNumber,
          );
        }

        const tokens = cleaned.split(/\s+/);
        const [r, g, b] = parseTriple(tokens, lineNumber, 'INVALID_DATA_ROW', 'RGB entry');

        if (entryIndex >= expectedEntries) {
          throw new CubeParseError(
            'DATA_COUNT_MISMATCH',
            `Too many RGB entries: expected ${expectedEntries} for LUT_3D_SIZE ${size}.`,
            lineNumber,
          );
        }

        const offset = entryIndex * 3;
        data[offset] = r;
        data[offset + 1] = g;
        data[offset + 2] = b;
        entryIndex += 1;
      }
    }
  }

  if (size === null || data === null) {
    throw new CubeParseError('MISSING_SIZE', 'Missing required LUT_3D_SIZE header.');
  }

  for (let c = 0; c < 3; c++) {
    if (domainMax[c] <= domainMin[c]) {
      throw new CubeParseError(
        'INVALID_DOMAIN',
        `DOMAIN_MAX[${c}] (${domainMax[c]}) must be strictly greater than DOMAIN_MIN[${c}] (${domainMin[c]}).`,
      );
    }
  }

  if (entryIndex !== expectedEntries) {
    throw new CubeParseError(
      'DATA_COUNT_MISMATCH',
      `Expected ${expectedEntries} RGB entries for LUT_3D_SIZE ${size}, but found ${entryIndex}.`,
    );
  }

  return {
    title,
    size,
    domainMin,
    domainMax,
    data,
  };
}

/**
 * Evaluate a 3D LUT at normalized input color `(r, g, b)` using exact trilinear interpolation.
 * Used by the Canvas2D fallback backend and deterministic unit tests.
 */
export function sampleLut3D(
  lut: ParsedLut3D,
  r: number,
  g: number,
  b: number,
): [number, number, number] {
  const { size, domainMin, domainMax, data } = lut;
  const maxIndex = size - 1;

  const rn = clamp01((r - domainMin[0]) / (domainMax[0] - domainMin[0])) * maxIndex;
  const gn = clamp01((g - domainMin[1]) / (domainMax[1] - domainMin[1])) * maxIndex;
  const bn = clamp01((b - domainMin[2]) / (domainMax[2] - domainMin[2])) * maxIndex;

  const r0 = Math.floor(rn);
  const g0 = Math.floor(gn);
  const b0 = Math.floor(bn);
  const r1 = Math.min(r0 + 1, maxIndex);
  const g1 = Math.min(g0 + 1, maxIndex);
  const b1 = Math.min(b0 + 1, maxIndex);

  const tr = rn - r0;
  const tg = gn - g0;
  const tb = bn - b0;

  const idx = (ri: number, gi: number, bi: number): number => ((bi * size + gi) * size + ri) * 3;

  const i000 = idx(r0, g0, b0);
  const i100 = idx(r1, g0, b0);
  const i010 = idx(r0, g1, b0);
  const i110 = idx(r1, g1, b0);
  const i001 = idx(r0, g0, b1);
  const i101 = idx(r1, g0, b1);
  const i011 = idx(r0, g1, b1);
  const i111 = idx(r1, g1, b1);

  const out: [number, number, number] = [0, 0, 0];

  for (let c = 0; c < 3; c++) {
    const c00 = data[i000 + c] * (1 - tr) + data[i100 + c] * tr;
    const c10 = data[i010 + c] * (1 - tr) + data[i110 + c] * tr;
    const c01 = data[i001 + c] * (1 - tr) + data[i101 + c] * tr;
    const c11 = data[i011 + c] * (1 - tr) + data[i111 + c] * tr;

    const c0 = c00 * (1 - tg) + c10 * tg;
    const c1 = c01 * (1 - tg) + c11 * tg;

    out[c] = c0 * (1 - tb) + c1 * tb;
  }

  return out;
}

/**
 * Pack a 3D LUT into a compact 2D RGBA8 tile atlas (`cols x rows` blue slices).
 * Keeps texture dimensions well below 2048px even for 65^3 LUTs (585x520) so
 * WebGL2 devices without 3D texture support can sample slices via 2D textures.
 */
export function packLutTo2DAtlas(lut: ParsedLut3D): Lut2DAtlas {
  const { size, data, domainMin, domainMax } = lut;
  const cols = Math.ceil(Math.sqrt(size));
  const rows = Math.ceil(size / cols);
  const width = cols * size;
  const height = rows * size;
  const pixels = new Uint8Array(width * height * 4);

  // Pre-fill alpha channel for any unused padding tiles.
  for (let i = 3; i < pixels.length; i += 4) {
    pixels[i] = 255;
  }

  for (let b = 0; b < size; b++) {
    const tileCol = b % cols;
    const tileRow = Math.floor(b / cols);
    const baseX = tileCol * size;
    const baseY = tileRow * size;

    for (let g = 0; g < size; g++) {
      const y = baseY + g;
      for (let r = 0; r < size; r++) {
        const x = baseX + r;
        const srcOffset = ((b * size + g) * size + r) * 3;
        const dstOffset = (y * width + x) * 4;

        pixels[dstOffset] = Math.round(clamp01(data[srcOffset]) * 255);
        pixels[dstOffset + 1] = Math.round(clamp01(data[srcOffset + 1]) * 255);
        pixels[dstOffset + 2] = Math.round(clamp01(data[srcOffset + 2]) * 255);
        pixels[dstOffset + 3] = 255;
      }
    }
  }

  return {
    size,
    cols,
    rows,
    width,
    height,
    domainMin: [domainMin[0], domainMin[1], domainMin[2]],
    domainMax: [domainMax[0], domainMax[1], domainMax[2]],
    pixels,
  };
}
