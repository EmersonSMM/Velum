import { BUILTIN_FILTERS } from '../filters/catalog';
import { CURATED_LOOKS } from '../filters/curatedLooks';
import type { VelumEditDocument } from '../types/edit';
import { VELUM_EDIT_SCHEMA_VERSION } from '../types/edit';
import { cloneEdit } from '../utils/editDiff';
import { getPerfSnapshot, getRecentFrameDurations, resetPerfCounters } from './perfMonitor';

/**
 * 17-parameter Stress Edit matching iPhone photo-editing stress scenarios:
 * 3D LUT + 9 tonal/color adjustments + H3 Color Balance + procedural grain +
 * halation + optical blur + chromatic aberration + WebP light leak +
 * WebP heavy dust texture + 35mm film frame + quartz date stamp + editorial text.
 */
export const STRESS_EDIT_DOCUMENT: Readonly<VelumEditDocument> = Object.freeze({
  schemaVersion: VELUM_EDIT_SCHEMA_VERSION,
  geometry: Object.freeze({
    crop: Object.freeze({ x: 0, y: 0, w: 1, h: 1 }),
    rotation90: 0,
    straighten: 0,
    flipH: false,
    flipV: false,
  }),
  filter: Object.freeze({
    id: 'velum-amber',
    intensity: 1,
  }),
  adjust: Object.freeze({
    exposure: 12,
    contrast: 24,
    highlights: -18,
    shadows: 16,
    temperature: 14,
    tint: -8,
    saturation: 12,
    sharpen: 35,
    vignette: -28,
    extensions: Object.freeze({
      colorBalance: Object.freeze({
        shadows: Object.freeze({ r: -10, g: 5, b: 14 }),
        highlights: Object.freeze({ r: 12, g: 6, b: -8 }),
      }),
    }),
  }),
  effects: Object.freeze({
    grain: Object.freeze({ amount: 45, size: 'medium', color: true }),
    halation: Object.freeze({ amount: 55, radius: 0.6 }),
    blur: 22,
    aberration: 30,
    lightLeak: Object.freeze({ id: 'leak-crimson', intensity: 65, rotation90: 0 }),
    texture: Object.freeze({ id: 'tex-dust-heavy', intensity: 55, rotation90: 0 }),
  }),
  finish: Object.freeze({
    frame: Object.freeze({ id: 'film', margin: 35, rotation90: 0 }),
    dateStamp: Object.freeze({
      enabled: true,
      source: 'today',
      format: 'yy-mm-dd',
      glow: true,
    }),
    text: Object.freeze({
      content: 'VELUM TEST',
      font: 'editorial-serif',
      color: 'white',
      align: 'center',
      size: 0.05,
      x: 0.5,
      y: 0.12,
    }),
  }),
});

export interface GeneratedTestPhotoInfo {
  file: File;
  requestedMegapixels: 12 | 48;
  actualWidth: number;
  actualHeight: number;
  clampedByCanvasLimit: boolean;
}

/**
 * Generate a reproducible high-resolution JPEG test photo matching iPhone 12 MP
 * (4032x3024) or 48 MP (8064x6048) dimensions with rich tonal & highlight detail.
 */
export async function generateTestPhotoFile(megapixels: 12 | 48): Promise<File> {
  const result = await generateTestPhotoDetailed(megapixels);
  return result.file;
}

export async function generateTestPhotoDetailed(
  megapixels: 12 | 48,
): Promise<GeneratedTestPhotoInfo> {
  const targetW = megapixels === 48 ? 8064 : 4032;
  const targetH = megapixels === 48 ? 6048 : 3024;

  // Attempt exact sensor dimensions first; if browser rejects allocation (e.g. Safari 16.7MP cap),
  // step down cleanly while reporting `clampedByCanvasLimit`.
  const candidates: Array<[number, number]> =
    megapixels === 48
      ? [
          [targetW, targetH],
          [5760, 4320],
          [4608, 3456],
          [4032, 3024],
        ]
      : [
          [targetW, targetH],
          [3200, 2400],
        ];

  for (let idx = 0; idx < candidates.length; idx++) {
    const [w, h] = candidates[idx];
    try {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        continue;
      }

      // Rich sky-to-earth photographic gradient
      const sky = ctx.createLinearGradient(0, 0, 0, h * 0.62);
      sky.addColorStop(0, '#4E7AA8');
      sky.addColorStop(0.65, '#B9CFE3');
      sky.addColorStop(1, '#F3DFC8');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h * 0.62);

      const ground = ctx.createLinearGradient(0, h * 0.62, 0, h);
      ground.addColorStop(0, '#9E734E');
      ground.addColorStop(1, '#2D2118');
      ctx.fillStyle = ground;
      ctx.fillRect(0, h * 0.62, w, h * 0.38);

      // Bright sun disc to exercise warm halation
      const sunGrad = ctx.createRadialGradient(w * 0.78, h * 0.24, 0, w * 0.78, h * 0.24, w * 0.14);
      sunGrad.addColorStop(0, '#FFFDF7');
      sunGrad.addColorStop(0.28, 'rgba(255, 244, 214, 0.92)');
      sunGrad.addColorStop(1, 'rgba(255, 224, 178, 0)');
      ctx.fillStyle = sunGrad;
      ctx.fillRect(0, 0, w, h);

      // Architectural silhouette + high-contrast window frame for sharpen/aberration visibility
      ctx.fillStyle = '#EAE4D8';
      ctx.fillRect(w * 0.26, h * 0.3, w * 0.36, h * 0.52);
      ctx.fillStyle = '#1E2933';
      ctx.fillRect(w * 0.36, h * 0.42, w * 0.14, h * 0.3);
      ctx.fillStyle = '#C95A3A';
      ctx.fillRect(w * 0.16, h * 0.56, w * 0.08, h * 0.22);

      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((out) => resolve(out), 'image/jpeg', 0.9);
      });

      canvas.width = 1;
      canvas.height = 1;

      if (!blob || blob.size === 0) {
        continue;
      }

      const file = new File([blob], `velum-bench-${megapixels}mp.jpg`, {
        type: 'image/jpeg',
        lastModified: Date.now(),
      });

      return {
        file,
        requestedMegapixels: megapixels,
        actualWidth: w,
        actualHeight: h,
        clampedByCanvasLimit: w !== targetW || h !== targetH,
      };
    } catch {
      // Try smaller allocation
    }
  }

  throw new Error(`Unable to allocate test image canvas for ${megapixels} MP.`);
}

export interface SliderBenchResult {
  scenario: 'sliderDrag';
  ticks: number;
  elapsedMs: number;
  avgFrameMs: number;
  p95FrameMs: number;
  fps: number;
  renderWidth: number;
  renderHeight: number;
  passesPerFrame: number;
  estimatedGpuMemoryMB: number;
  reactRenders: number;
  previewRedecodes: number;
  thumbRebuilds: number;
}

export interface PresetSwitchBenchResult {
  scenario: 'presetSwitch20';
  mode: 'burst-100ms' | 'paced-350ms';
  switches: number;
  elapsedMs: number;
  avgSwitchMs: number;
  maxSwitchMs: number;
  avgFrameMs: number;
  p95FrameMs: number;
  fps: number;
  thumbRebuilds: number;
  thumbQueuePending: number;
  thumbCacheHitRate: number;
  previewRedecodes: number;
  reactRenders: number;
  activeWebGLContexts: number;
}

export interface StripScrollBenchResult {
  scenario: 'presetScroll';
  steps: number;
  elapsedMs: number;
  scrollContainerFound: boolean;
  maxScrollLeft: number;
  avgRafGapMs: number;
  p95RafGapMs: number;
  fps: number;
  thumbRebuilds: number;
}

export interface EditorPerfBridge {
  applyStressEdit: () => void;
  runSliderDragBench: (ticks?: number) => Promise<SliderBenchResult>;
  runPresetSwitchBench: (intervalMs?: number) => Promise<PresetSwitchBenchResult>;
  runStripScrollBench: (steps?: number) => Promise<StripScrollBenchResult>;
  getSnapshot: typeof getPerfSnapshot;
}

function nextAnimationFrame(): Promise<number> {
  return new Promise((resolve) => requestAnimationFrame(resolve));
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
  return sorted[idx];
}

export async function executeSliderDragBench(
  getEdit: () => VelumEditDocument,
  onChange: (next: VelumEditDocument) => void,
  onCommit: (next: VelumEditDocument) => void,
  ticks = 60,
): Promise<SliderBenchResult> {
  const base = cloneEdit(STRESS_EDIT_DOCUMENT);
  onCommit(base);
  await nextAnimationFrame();
  await nextAnimationFrame();

  resetPerfCounters();
  const startFrames = getPerfSnapshot().frameCount;
  const t0 = performance.now();

  for (let i = 0; i < ticks; i++) {
    const val = Math.round(-40 + (80 * i) / Math.max(1, ticks - 1));
    const current = getEdit();
    onChange({
      ...current,
      adjust: {
        ...current.adjust,
        exposure: val,
      },
    });
    await nextAnimationFrame();
  }

  onCommit(getEdit());
  await nextAnimationFrame();
  await nextAnimationFrame();

  const elapsedMs = Number((performance.now() - t0).toFixed(2));
  const snap = getPerfSnapshot();
  const recent = getRecentFrameDurations();
  const renderedDuringBench = Math.max(1, snap.frameCount - startFrames);
  const benchSamples = recent.slice(-Math.min(recent.length, renderedDuringBench));
  const avgMs =
    benchSamples.length > 0
      ? benchSamples.reduce((a, b) => a + b, 0) / benchSamples.length
      : snap.avgFrameMs;
  const p95Ms = benchSamples.length > 0 ? percentile(benchSamples, 0.95) : snap.p95FrameMs;

  return {
    scenario: 'sliderDrag',
    ticks,
    elapsedMs,
    avgFrameMs: Number(avgMs.toFixed(2)),
    p95FrameMs: Number(p95Ms.toFixed(2)),
    fps: snap.fps,
    renderWidth: snap.renderWidth,
    renderHeight: snap.renderHeight,
    passesPerFrame: snap.passesPerFrame,
    estimatedGpuMemoryMB: snap.estimatedGpuMemoryMB,
    reactRenders: snap.reactEditorRenderCount,
    previewRedecodes: snap.previewRedecodeCount,
    thumbRebuilds: snap.thumbRebuildCount,
  };
}

export async function executePresetSwitchBench(
  getEdit: () => VelumEditDocument,
  onCommit: (next: VelumEditDocument) => void,
  intervalMs = 350,
): Promise<PresetSwitchBenchResult> {
  resetPerfCounters();
  const filterPool = BUILTIN_FILTERS.slice(0, 12);
  const lookPool = CURATED_LOOKS.slice(0, 8);
  const sequence: VelumEditDocument[] = [];

  for (let i = 0; i < 20; i++) {
    if (i % 2 === 0) {
      const filter = filterPool[(i / 2) % filterPool.length];
      const next = cloneEdit(getEdit());
      next.filter = { id: filter.id, intensity: 1 };
      sequence.push(next);
    } else {
      const look = lookPool[((i - 1) / 2) % lookPool.length];
      sequence.push(cloneEdit(look.edit));
    }
  }

  const switchLatencies: number[] = [];
  const tStart = performance.now();

  for (let i = 0; i < sequence.length; i++) {
    const t0 = performance.now();
    onCommit(sequence[i]);
    await nextAnimationFrame();
    await nextAnimationFrame();
    const dt = performance.now() - t0;
    switchLatencies.push(dt);
    if (intervalMs > 34) {
      await waitMs(intervalMs - 34);
    }
  }

  await nextAnimationFrame();
  const elapsedMs = Number((performance.now() - tStart).toFixed(2));
  const snap = getPerfSnapshot();
  const avgSwitchMs =
    switchLatencies.reduce((a, b) => a + b, 0) / Math.max(1, switchLatencies.length);
  const maxSwitchMs = Math.max(0, ...switchLatencies);

  return {
    scenario: 'presetSwitch20',
    mode: intervalMs >= 300 ? 'paced-350ms' : 'burst-100ms',
    switches: sequence.length,
    elapsedMs,
    avgSwitchMs: Number(avgSwitchMs.toFixed(2)),
    maxSwitchMs: Number(maxSwitchMs.toFixed(2)),
    avgFrameMs: snap.avgFrameMs,
    p95FrameMs: snap.p95FrameMs,
    fps: snap.fps,
    thumbRebuilds: snap.thumbRebuildCount,
    thumbQueuePending: snap.thumbQueuePending,
    thumbCacheHitRate: snap.thumbCacheHitRate,
    previewRedecodes: snap.previewRedecodeCount,
    reactRenders: snap.reactEditorRenderCount,
    activeWebGLContexts: snap.activeWebGLContexts,
  };
}

export async function executeStripScrollBench(steps = 40): Promise<StripScrollBenchResult> {
  const beforeRebuilds = getPerfSnapshot().thumbRebuildCount;
  const container = document.querySelector<HTMLElement>('[data-velum-preset-strip="true"]');
  const rafGaps: number[] = [];
  let prev = performance.now();
  const tStart = prev;

  const maxScrollLeft = container
    ? Math.max(0, container.scrollWidth - container.clientWidth)
    : 0;

  for (let i = 0; i < steps; i++) {
    if (container && maxScrollLeft > 0) {
      const ratio = i / Math.max(1, steps - 1);
      container.scrollLeft = Math.round(maxScrollLeft * ratio);
    }
    const now = await nextAnimationFrame();
    rafGaps.push(now - prev);
    prev = now;
  }

  const elapsedMs = Number((performance.now() - tStart).toFixed(2));
  const avgGap = rafGaps.reduce((a, b) => a + b, 0) / Math.max(1, rafGaps.length);
  const p95Gap = percentile(rafGaps, 0.95);
  const snap = getPerfSnapshot();

  return {
    scenario: 'presetScroll',
    steps,
    elapsedMs,
    scrollContainerFound: Boolean(container),
    maxScrollLeft,
    avgRafGapMs: Number(avgGap.toFixed(2)),
    p95RafGapMs: Number(p95Gap.toFixed(2)),
    fps: avgGap > 0 ? Math.min(120, Math.round(1000 / avgGap)) : 0,
    thumbRebuilds: Math.max(0, snap.thumbRebuildCount - beforeRebuilds),
  };
}
