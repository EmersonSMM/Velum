/**
 * Lightweight performance telemetry store gated behind `?debug=1`.
 * Keeps zero render overhead in normal usage and throttles HUD notifications
 * so the diagnostic overlay itself never skews frame timings.
 */

export type PerfBackendLabel = 'webgl2' | 'canvas2d' | 'none';

export interface PerfSnapshot {
  enabled: boolean;
  lastFrameMs: number;
  avgFrameMs: number;
  p95FrameMs: number;
  fps: number;
  frameCount: number;
  renderWidth: number;
  renderHeight: number;
  backend: PerfBackendLabel;
  activeWebGLContexts: number;
  estimatedGpuMemoryMB: number;
  passesPerFrame: number;
  thumbQueuePending: number;
  thumbCacheHits: number;
  thumbCacheMisses: number;
  thumbCacheHitRate: number;
  thumbRebuildCount: number;
  previewRedecodeCount: number;
  libraryThumbRenderCount: number;
  reactEditorRenderCount: number;
  reactRendersPerSec: number;
  lastPresetSwitchMs: number;
}

export interface FrameTimingSample {
  durationMs: number;
  width: number;
  height: number;
  backend: Exclude<PerfBackendLabel, 'none'>;
  passesPerFrame: number;
  estimatedGpuMemoryMB: number;
}

export type PerfListener = (snapshot: PerfSnapshot) => void;

const WINDOW_SIZE = 60;
const NOTIFY_INTERVAL_MS = 250;

export function isPerfDebugEnabled(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.get('debug') === '1') {
      return true;
    }
    const hash = window.location.hash;
    const qIdx = hash.indexOf('?');
    if (qIdx >= 0) {
      const hashParams = new URLSearchParams(hash.slice(qIdx + 1));
      if (hashParams.get('debug') === '1') {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

const frameDurations: number[] = [];
const frameTimestamps: number[] = [];
const reactTimestamps: number[] = [];

const state: PerfSnapshot = {
  enabled: false,
  lastFrameMs: 0,
  avgFrameMs: 0,
  p95FrameMs: 0,
  fps: 0,
  frameCount: 0,
  renderWidth: 0,
  renderHeight: 0,
  backend: 'none',
  activeWebGLContexts: 0,
  estimatedGpuMemoryMB: 0,
  passesPerFrame: 0,
  thumbQueuePending: 0,
  thumbCacheHits: 0,
  thumbCacheMisses: 0,
  thumbCacheHitRate: 0,
  thumbRebuildCount: 0,
  previewRedecodeCount: 0,
  libraryThumbRenderCount: 0,
  reactEditorRenderCount: 0,
  reactRendersPerSec: 0,
  lastPresetSwitchMs: 0,
};

let cachedSnapshot: PerfSnapshot = { ...state };
const listeners = new Set<PerfListener>();
let notifyTimer: number | null = null;
let lastNotifiedAt = 0;

function computePercentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
  return sorted[idx];
}

function recomputeDerived(): void {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();

  if (frameDurations.length > 0) {
    let sum = 0;
    for (let i = 0; i < frameDurations.length; i++) {
      sum += frameDurations[i];
    }
    state.avgFrameMs = Number((sum / frameDurations.length).toFixed(2));
    const sorted = [...frameDurations].sort((a, b) => a - b);
    state.p95FrameMs = Number(computePercentile(sorted, 0.95).toFixed(2));
  } else {
    state.avgFrameMs = 0;
    state.p95FrameMs = 0;
  }

  // Prune frame & React timestamps older than 1s for accurate instantaneous rate
  while (frameTimestamps.length > 0 && now - frameTimestamps[0] > 1000) {
    frameTimestamps.shift();
  }
  while (reactTimestamps.length > 0 && now - reactTimestamps[0] > 1000) {
    reactTimestamps.shift();
  }

  if (frameTimestamps.length >= 2) {
    const spanMs = frameTimestamps[frameTimestamps.length - 1] - frameTimestamps[0];
    state.fps =
      spanMs > 50
        ? Math.min(120, Math.round(((frameTimestamps.length - 1) * 1000) / spanMs))
        : frameTimestamps.length;
  } else if (state.avgFrameMs > 0) {
    state.fps = Math.min(120, Math.round(1000 / Math.max(8.3, state.avgFrameMs)));
  } else {
    state.fps = 0;
  }

  state.reactRendersPerSec = reactTimestamps.length;

  const totalCache = state.thumbCacheHits + state.thumbCacheMisses;
  state.thumbCacheHitRate =
    totalCache > 0 ? Math.round((state.thumbCacheHits / totalCache) * 100) : 0;

  state.enabled = isPerfDebugEnabled();
  cachedSnapshot = { ...state };
}

function scheduleNotify(): void {
  if (listeners.size === 0) {
    return;
  }

  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const elapsed = now - lastNotifiedAt;

  if (elapsed >= NOTIFY_INTERVAL_MS) {
    if (notifyTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(notifyTimer);
      notifyTimer = null;
    }
    lastNotifiedAt = now;
    recomputeDerived();
    for (const listener of listeners) {
      listener(cachedSnapshot);
    }
    return;
  }

  if (notifyTimer === null && typeof window !== 'undefined') {
    notifyTimer = window.setTimeout(() => {
      notifyTimer = null;
      lastNotifiedAt = performance.now();
      recomputeDerived();
      for (const listener of listeners) {
        listener(cachedSnapshot);
      }
    }, Math.max(16, NOTIFY_INTERVAL_MS - elapsed));
  }
}

export function getPerfSnapshot(): PerfSnapshot {
  recomputeDerived();
  return cachedSnapshot;
}

export function subscribePerf(listener: PerfListener): () => void {
  listeners.add(listener);
  listener(getPerfSnapshot());
  return () => {
    listeners.delete(listener);
  };
}

export function resetPerfCounters(): void {
  frameDurations.length = 0;
  frameTimestamps.length = 0;
  reactTimestamps.length = 0;
  state.lastFrameMs = 0;
  state.avgFrameMs = 0;
  state.p95FrameMs = 0;
  state.fps = 0;
  state.frameCount = 0;
  state.passesPerFrame = 0;
  state.thumbCacheHits = 0;
  state.thumbCacheMisses = 0;
  state.thumbCacheHitRate = 0;
  state.thumbRebuildCount = 0;
  state.previewRedecodeCount = 0;
  state.libraryThumbRenderCount = 0;
  state.reactEditorRenderCount = 0;
  state.reactRendersPerSec = 0;
  state.lastPresetSwitchMs = 0;
  scheduleNotify();
}

export function getRecentFrameDurations(): readonly number[] {
  return frameDurations;
}

export const perfMonitor = {
  recordFrame(sample: FrameTimingSample): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const roundedMs = Number(sample.durationMs.toFixed(2));
    frameDurations.push(roundedMs);
    if (frameDurations.length > WINDOW_SIZE) {
      frameDurations.shift();
    }
    frameTimestamps.push(now);

    state.lastFrameMs = roundedMs;
    state.frameCount += 1;
    state.renderWidth = sample.width;
    state.renderHeight = sample.height;
    state.backend = sample.backend;
    state.passesPerFrame = sample.passesPerFrame;
    state.estimatedGpuMemoryMB = Number(sample.estimatedGpuMemoryMB.toFixed(2));
    scheduleNotify();
  },

  recordWebGLContextDelta(delta: 1 | -1): void {
    state.activeWebGLContexts = Math.max(0, state.activeWebGLContexts + delta);
    scheduleNotify();
  },

  recordThumbQueue(pending: number): void {
    state.thumbQueuePending = Math.max(0, Math.round(pending));
    scheduleNotify();
  },

  recordThumbRebuild(): void {
    state.thumbRebuildCount += 1;
    scheduleNotify();
  },

  recordThumbCacheAccess(hit: boolean): void {
    if (hit) {
      state.thumbCacheHits += 1;
    } else {
      state.thumbCacheMisses += 1;
    }
    scheduleNotify();
  },

  recordPreviewRedecode(): void {
    state.previewRedecodeCount += 1;
    scheduleNotify();
  },

  recordLibraryThumbRender(): void {
    state.libraryThumbRenderCount += 1;
    scheduleNotify();
  },

  recordEditorReactRender(): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    state.reactEditorRenderCount += 1;
    reactTimestamps.push(now);
    scheduleNotify();
  },

  recordPresetSwitchMs(ms: number): void {
    state.lastPresetSwitchMs = Number(ms.toFixed(2));
    scheduleNotify();
  },
};
