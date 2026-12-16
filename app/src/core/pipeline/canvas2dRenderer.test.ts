import { describe, expect, it } from 'vitest';
import { DEFAULT_EDIT, type VelumEditDocument } from '../types/edit';
import { Canvas2DPipelineRenderer, processPixels } from './canvas2dRenderer';
import { computeGeometryLayout, type CanvasFactory, type SurfaceCanvas } from './geometry';
import type { LutPayload, RenderSource } from './types';

function cloneEdit(overrides?: Partial<VelumEditDocument>): VelumEditDocument {
  return {
    schemaVersion: DEFAULT_EDIT.schemaVersion,
    geometry: {
      ...DEFAULT_EDIT.geometry,
      crop: { ...DEFAULT_EDIT.geometry.crop },
      ...(overrides?.geometry ?? {}),
    },
    filter: {
      ...DEFAULT_EDIT.filter,
      ...(overrides?.filter ?? {}),
    },
    adjust: {
      ...DEFAULT_EDIT.adjust,
      ...(overrides?.adjust ?? {}),
    },
    effects: {
      grain: { ...DEFAULT_EDIT.effects.grain },
      halation: { ...DEFAULT_EDIT.effects.halation },
      blur: DEFAULT_EDIT.effects.blur,
      aberration: DEFAULT_EDIT.effects.aberration,
      lightLeak: { ...DEFAULT_EDIT.effects.lightLeak },
      texture: { ...DEFAULT_EDIT.effects.texture },
      ...(overrides?.effects ?? {}),
    },
    finish: {
      frame: { ...DEFAULT_EDIT.finish.frame },
      dateStamp: { ...DEFAULT_EDIT.finish.dateStamp },
      text: DEFAULT_EDIT.finish.text,
      ...(overrides?.finish ?? {}),
    },
  };
}

function makeSolidBuffer(
  width: number,
  height: number,
  r: number,
  g: number,
  b: number,
  a = 255,
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const idx = i * 4;
    buf[idx] = r;
    buf[idx + 1] = g;
    buf[idx + 2] = b;
    buf[idx + 3] = a;
  }
  return buf;
}

function makeMonochromeLut(size = 5): LutPayload {
  const data = new Float32Array(size * size * size * 3);
  const maxIdx = size - 1;
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const rn = r / maxIdx;
        const gn = g / maxIdx;
        const bn = b / maxIdx;
        const lum = rn * 0.2126 + gn * 0.7152 + bn * 0.0722;
        const offset = ((b * size + g) * size + r) * 3;
        data[offset] = lum;
        data[offset + 1] = lum;
        data[offset + 2] = lum;
      }
    }
  }

  return {
    id: 'test-bw-lut',
    size,
    domainMin: [0, 0, 0],
    domainMax: [1, 1, 1],
    data,
  };
}

function meanLuminance(rgba: Uint8ClampedArray): number {
  const count = rgba.length / 4;
  let total = 0;
  for (let i = 0; i < count; i++) {
    const idx = i * 4;
    total += 0.2126 * rgba[idx] + 0.7152 * rgba[idx + 1] + 0.0722 * rgba[idx + 2];
  }
  return total / count;
}

/** Lightweight in-memory mock canvas factory for running Canvas2DPipelineRenderer in jsdom. */
function createMockCanvasFactory(fillRgba: [number, number, number, number]): {
  factory: CanvasFactory;
  getLastBuffer: () => Uint8ClampedArray | null;
} {
  let lastBuffer: Uint8ClampedArray | null = null;

  const factory: CanvasFactory = (width: number, height: number): SurfaceCanvas => {
    let curW = width;
    let curH = height;
    let pixels = makeSolidBuffer(curW, curH, fillRgba[0], fillRgba[1], fillRgba[2], fillRgba[3]);
    lastBuffer = pixels;

    const ctx = {
      imageSmoothingEnabled: true,
      imageSmoothingQuality: 'high',
      save: () => {},
      restore: () => {},
      scale: () => {},
      translate: () => {},
      rotate: () => {},
      clearRect: () => {},
      drawImage: () => {
        // Populate working surface with deterministic synthetic pixel payload
        pixels = makeSolidBuffer(curW, curH, fillRgba[0], fillRgba[1], fillRgba[2], fillRgba[3]);
        lastBuffer = pixels;
      },
      getImageData: (_x: number, _y: number, w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(pixels),
      }),
      putImageData: (imageData: { data: Uint8ClampedArray }) => {
        pixels = new Uint8ClampedArray(imageData.data);
        lastBuffer = pixels;
      },
    };

    const mockCanvas = {
      get width() {
        return curW;
      },
      set width(v: number) {
        curW = v;
      },
      get height() {
        return curH;
      },
      set height(v: number) {
        curH = v;
      },
      getContext: (type: string) => (type === '2d' ? ctx : null),
    };

    return mockCanvas as unknown as SurfaceCanvas;
  };

  return {
    factory,
    getLastBuffer: () => lastBuffer,
  };
}

describe('computeGeometryLayout', () => {
  it('preserves exact source dimensions for neutral geometry', () => {
    const layout = computeGeometryLayout(3000, 2000, DEFAULT_EDIT.geometry);
    expect(layout.rotatedWidth).toBe(3000);
    expect(layout.rotatedHeight).toBe(2000);
    expect(layout.width).toBe(3000);
    expect(layout.height).toBe(2000);
    expect(layout.straightenScale).toBe(1);
    expect(layout.scaleToOutput).toBe(1);
  });

  it('swaps dimensions on 90 and 270 degree rotations and preserves them on 180', () => {
    const rot90 = computeGeometryLayout(1600, 900, {
      ...DEFAULT_EDIT.geometry,
      rotation90: 90,
    });
    expect(rot90.width).toBe(900);
    expect(rot90.height).toBe(1600);

    const rot180 = computeGeometryLayout(1600, 900, {
      ...DEFAULT_EDIT.geometry,
      rotation90: 180,
    });
    expect(rot180.width).toBe(1600);
    expect(rot180.height).toBe(900);

    const rot270 = computeGeometryLayout(1600, 900, {
      ...DEFAULT_EDIT.geometry,
      rotation90: 270,
    });
    expect(rot270.width).toBe(900);
    expect(rot270.height).toBe(1600);
  });

  it('computes exact crop pixel bounds and respects maxDimension without upscaling', () => {
    const cropped = computeGeometryLayout(
      4000,
      2000,
      {
        ...DEFAULT_EDIT.geometry,
        crop: { x: 0.25, y: 0.1, w: 0.5, h: 0.5 },
      },
      1000,
    );
    expect(cropped.cropPixels).toEqual({
      x: 1000,
      y: 200,
      width: 2000,
      height: 1000,
    });
    expect(cropped.width).toBe(1000);
    expect(cropped.height).toBe(500);
    expect(cropped.scaleToOutput).toBeCloseTo(0.5, 6);

    // Must not upscale images smaller than maxDimension
    const small = computeGeometryLayout(800, 600, DEFAULT_EDIT.geometry, 2048);
    expect(small.width).toBe(800);
    expect(small.height).toBe(600);
    expect(small.scaleToOutput).toBe(1);
  });

  it('computes exact auto-inscribed straighten scale factor', () => {
    const square45 = computeGeometryLayout(1000, 1000, {
      ...DEFAULT_EDIT.geometry,
      straighten: 45,
    });
    expect(square45.straightenScale).toBeCloseTo(Math.SQRT2, 5);

    const rect15 = computeGeometryLayout(2000, 1000, {
      ...DEFAULT_EDIT.geometry,
      straighten: 15,
    });
    const rad = (15 * Math.PI) / 180;
    expect(rect15.straightenScale).toBeCloseTo(Math.cos(rad) + 2 * Math.sin(rad), 5);
  });
});

describe('processPixels (Canvas2D fallback engine)', () => {
  it('raises luminance when exposure > 0 and lowers it when exposure < 0', () => {
    const base = makeSolidBuffer(8, 8, 100, 100, 100);
    const baseLuma = meanLuminance(base);

    const brighter = processPixels(
      base,
      8,
      8,
      cloneEdit({ adjust: { ...DEFAULT_EDIT.adjust, exposure: 50 } }),
    );
    const darker = processPixels(
      base,
      8,
      8,
      cloneEdit({ adjust: { ...DEFAULT_EDIT.adjust, exposure: -50 } }),
    );

    expect(meanLuminance(brighter)).toBeGreaterThan(baseLuma + 50);
    expect(meanLuminance(darker)).toBeLessThan(baseLuma - 30);
  });

  it('spreads dark and light tones apart when contrast > 0', () => {
    // 2x1 buffer: dark gray (70) and bright gray (185)
    const buf = new Uint8ClampedArray([70, 70, 70, 255, 185, 185, 185, 255]);
    const contrasted = processPixels(
      buf,
      2,
      1,
      cloneEdit({ adjust: { ...DEFAULT_EDIT.adjust, contrast: 80 } }),
    );

    expect(contrasted[0]).toBeLessThan(70);
    expect(contrasted[4]).toBeGreaterThan(185);
    expect(contrasted[4] - contrasted[0]).toBeGreaterThan(185 - 70);
  });

  it('desaturates color pixels through a B&W 3D LUT and blends with filter intensity', () => {
    const saturated = makeSolidBuffer(4, 4, 220, 60, 30);
    const bwLut = makeMonochromeLut(5);

    const fullBw = processPixels(
      saturated,
      4,
      4,
      cloneEdit({ filter: { id: bwLut.id, intensity: 1 } }),
      { lut: bwLut },
    );

    expect(Math.abs(fullBw[0] - fullBw[1])).toBeLessThanOrEqual(1);
    expect(Math.abs(fullBw[1] - fullBw[2])).toBeLessThanOrEqual(1);

    const halfBw = processPixels(
      saturated,
      4,
      4,
      cloneEdit({ filter: { id: bwLut.id, intensity: 0.5 } }),
      { lut: bwLut },
    );

    // At 50% intensity, red channel lies halfway between original (220) and desaturated luminance
    expect(halfBw[0]).toBeLessThan(220);
    expect(halfBw[0]).toBeGreaterThan(fullBw[0]);
  });

  it('darkens corners more than center for negative vignette and brightens corners for positive', () => {
    const w = 16;
    const h = 16;
    const base = makeSolidBuffer(w, h, 150, 150, 150);

    const darkVig = processPixels(
      base,
      w,
      h,
      cloneEdit({ adjust: { ...DEFAULT_EDIT.adjust, vignette: -80 } }),
    );
    const centerIdx = (8 * w + 8) * 4;
    const cornerIdx = 0;

    expect(darkVig[cornerIdx]).toBeLessThan(darkVig[centerIdx] - 30);

    const lightVig = processPixels(
      base,
      w,
      h,
      cloneEdit({ adjust: { ...DEFAULT_EDIT.adjust, vignette: 80 } }),
    );
    expect(lightVig[cornerIdx]).toBeGreaterThan(lightVig[centerIdx] + 20);
  });

  it('applies deterministic procedural film grain reproducible by seed', () => {
    const w = 24;
    const h = 24;
    const base = makeSolidBuffer(w, h, 128, 128, 128);
    const grainEdit = cloneEdit({
      effects: {
        ...DEFAULT_EDIT.effects,
        grain: { amount: 75, size: 'medium', color: false },
      },
    });

    const passA = processPixels(base, w, h, grainEdit, { grainSeed: 'photo-001' });
    const passB = processPixels(base, w, h, grainEdit, { grainSeed: 'photo-001' });
    const passC = processPixels(base, w, h, grainEdit, { grainSeed: 'photo-999' });

    // Grain actually mutates pixels
    let diffFromBase = 0;
    for (let i = 0; i < passA.length; i += 4) {
      if (passA[i] !== base[i]) diffFromBase += 1;
    }
    expect(diffFromBase).toBeGreaterThan(0);

    // Same seed produces byte-identical output
    expect(passA).toEqual(passB);

    // Different seed produces distinct grain pattern
    let diffAcrossSeeds = 0;
    for (let i = 0; i < passA.length; i += 4) {
      if (passA[i] !== passC[i]) diffAcrossSeeds += 1;
    }
    expect(diffAcrossSeeds).toBeGreaterThan(0);
  });

  it('leaves pixels completely untouched when bypassEdits is true', () => {
    const base = makeSolidBuffer(8, 8, 180, 90, 45);
    const bwLut = makeMonochromeLut(5);
    const heavyEdit = cloneEdit({
      filter: { id: bwLut.id, intensity: 1 },
      adjust: {
        ...DEFAULT_EDIT.adjust,
        exposure: 80,
        contrast: 70,
        saturation: -100,
        vignette: -90,
      },
      effects: {
        ...DEFAULT_EDIT.effects,
        grain: { amount: 90, size: 'coarse', color: true },
      },
    });

    const bypassed = processPixels(base, 8, 8, heavyEdit, {
      lut: bwLut,
      grainSeed: 'seed-1',
      bypassEdits: true,
    });

    expect(bypassed).toEqual(base);
  });

  it('applies Pro-Mist highlight bloom and analog matte fade cleanly', () => {
    const w = 12;
    const h = 12;
    const dark = makeSolidBuffer(w, h, 0, 0, 0);
    const faded = processPixels(
      dark,
      w,
      h,
      cloneEdit({
        effects: {
          ...DEFAULT_EDIT.effects,
          fade: 50,
        },
      }),
    );
    expect(faded[0]).toBeGreaterThanOrEqual(24);
    expect(faded[0]).toBeLessThanOrEqual(32);

    // Hot spot at center (6, 6) should bloom onto surrounding mid-dark pixels under mist > 0
    const spot = makeSolidBuffer(w, h, 30, 30, 30);
    const centerIdx = (6 * w + 6) * 4;
    spot[centerIdx] = 255;
    spot[centerIdx + 1] = 255;
    spot[centerIdx + 2] = 255;
    const misted = processPixels(
      spot,
      w,
      h,
      cloneEdit({
        effects: {
          ...DEFAULT_EDIT.effects,
          mist: 80,
        },
      }),
    );
    const neighborIdx = (6 * w + 7) * 4;
    expect(misted[neighborIdx]).toBeGreaterThan(36);
  });
});

describe('Canvas2DPipelineRenderer', () => {
  it('renders cropped and rotated dimensions and honors bypassEdits end-to-end', async () => {
    const mock = createMockCanvasFactory([110, 120, 130, 255]);
    const targetCanvas = mock.factory(10, 10);
    const renderer = new Canvas2DPipelineRenderer(targetCanvas, mock.factory);

    expect(renderer.backend).toBe('canvas2d');

    const edit = cloneEdit({
      geometry: {
        crop: { x: 0, y: 0, w: 0.5, h: 0.5 },
        rotation90: 90,
        straighten: 0,
        flipH: false,
        flipV: false,
      },
      adjust: {
        ...DEFAULT_EDIT.adjust,
        exposure: 60,
      },
    });

    const dummySource = {} as RenderSource;

    const editedOut = await renderer.render({
      source: dummySource,
      sourceWidth: 400,
      sourceHeight: 200,
      edit,
      mode: 'preview',
    });

    // Rotated 90 -> 200x400, cropped 0.5x0.5 -> 100x200
    expect(editedOut.width).toBe(100);
    expect(editedOut.height).toBe(200);
    expect(editedOut.backend).toBe('canvas2d');

    const bypassedOut = await renderer.render({
      source: dummySource,
      sourceWidth: 400,
      sourceHeight: 200,
      edit,
      mode: 'preview',
      bypassEdits: true,
    });

    expect(bypassedOut.width).toBe(100);
    expect(bypassedOut.height).toBe(200);
    const buf = mock.getLastBuffer();
    expect(buf).not.toBeNull();
    if (buf) {
      // Bypassed pixels remain equal to original fill [110, 120, 130, 255]
      expect(buf[0]).toBe(110);
      expect(buf[1]).toBe(120);
      expect(buf[2]).toBe(130);
    }
  });
});
