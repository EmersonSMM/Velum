import { describe, expect, it } from 'vitest';
import { resizeCrop } from './CropOverlay';

const bounds = { width: 400, height: 300 };
const start = { x: 100, y: 100, w: 200, h: 100 };

describe('resizeCrop', () => {
  it('moves the frame but keeps it inside the image', () => {
    expect(resizeCrop('move', start, 50, 20, bounds, null)).toEqual({ x: 150, y: 120, w: 200, h: 100 });
    const pushedOut = resizeCrop('move', start, 999, 999, bounds, null);
    expect(pushedOut.x + pushedOut.w).toBe(400);
    expect(pushedOut.y + pushedOut.h).toBe(300);
    const pulledOut = resizeCrop('move', start, -999, -999, bounds, null);
    expect(pulledOut.x).toBe(0);
    expect(pulledOut.y).toBe(0);
  });

  it('resizes freely from an edge and stops at the image border', () => {
    const grown = resizeCrop('e', start, 999, 0, bounds, null);
    expect(grown).toEqual({ x: 100, y: 100, w: 300, h: 100 });
    const shrunk = resizeCrop('w', start, 999, 0, bounds, null);
    expect(shrunk.w).toBeGreaterThanOrEqual(56);
    expect(shrunk.x + shrunk.w).toBe(300);
  });

  it('keeps the ratio when a corner is dragged with a locked ratio', () => {
    const ratio = 2;
    const next = resizeCrop('se', start, 40, 0, bounds, ratio);
    expect(next.x).toBe(100);
    expect(next.y).toBe(100);
    expect(next.w / next.h).toBeCloseTo(ratio, 5);
    const tooBig = resizeCrop('se', start, 999, 999, bounds, ratio);
    expect(tooBig.w / tooBig.h).toBeCloseTo(ratio, 5);
    expect(tooBig.x + tooBig.w).toBeLessThanOrEqual(400 + 1e-6);
    expect(tooBig.y + tooBig.h).toBeLessThanOrEqual(300 + 1e-6);
  });

  it('anchors the opposite corner for a top-left drag', () => {
    const next = resizeCrop('nw', start, -20, -10, bounds, 2);
    expect(next.x + next.w).toBeCloseTo(300, 5);
    expect(next.y + next.h).toBeCloseTo(200, 5);
    expect(next.w / next.h).toBeCloseTo(2, 5);
  });
});
