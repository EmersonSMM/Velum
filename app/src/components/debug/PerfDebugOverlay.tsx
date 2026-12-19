import { useEffect, useState } from 'react';
import {
  getPerfSnapshot,
  resetPerfCounters,
  subscribePerf,
  type PerfSnapshot,
} from '../../core/perf/perfMonitor';
import type { EditorPerfBridge } from '../../core/perf/stressBenchmark';

export interface PerfDebugOverlayProps {
  inEditor: boolean;
  onImportTestPhoto: (megapixels: 12 | 48) => Promise<void>;
  onReturnLibrary?: () => void;
}

declare global {
  interface Window {
    __VELUM_PERF__?: EditorPerfBridge;
  }
}

export function PerfDebugOverlay({
  inEditor,
  onImportTestPhoto,
  onReturnLibrary,
}: PerfDebugOverlayProps) {
  const [snap, setSnap] = useState<PerfSnapshot>(() => getPerfSnapshot());
  const [expanded, setExpanded] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [benchOutput, setBenchOutput] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => subscribePerf(setSnap), []);

  const runAction = async (label: string, fn: () => Promise<unknown> | void) => {
    if (busyLabel) return;
    setBusyLabel(label);
    try {
      const result = await fn();
      if (result !== undefined) {
        setBenchOutput(JSON.stringify(result, null, 2));
      }
    } catch (err) {
      setBenchOutput(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyLabel(null);
    }
  };

  const handleCopyJson = async () => {
    const payload = {
      capturedAt: new Date().toISOString(),
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      dpr: typeof window !== 'undefined' ? window.devicePixelRatio : 1,
      snapshot: snap,
      lastBenchmark: benchOutput ? (JSON.parse(benchOutput) as unknown) : null,
    };
    const text = JSON.stringify(payload, null, 2);
    setBenchOutput(text);
    try {
      await navigator.clipboard?.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Output stays visible in pre block for manual copy on iOS HTTP
    }
  };

  return (
    <div
      className="fixed bottom-2 left-2 z-50 max-w-[calc(100vw-16px)] sm:max-w-xs bg-[#FFFFFF]/95 border border-[#111111] text-[#111111] text-velum-10 leading-tight"
      style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
      data-testid="perf-debug-overlay"
    >
      <div className="flex items-center justify-between gap-2 px-2 py-1.5 border-b border-[#E4E4E0]">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="text-left font-medium tracking-[0.04em] cursor-pointer flex items-center gap-1.5"
        >
          <span className="inline-block w-2 h-2 bg-[#C3AEFF] border border-[#111111]" />
          <span>
            {snap.fps}fps · {snap.lastFrameMs}ms (p95 {snap.p95FrameMs}) · {snap.renderWidth}×
            {snap.renderHeight}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="px-1 border border-[#111111] bg-[#F7F7F8] cursor-pointer"
        >
          {expanded ? '−' : '+'}
        </button>
      </div>

      {!expanded ? (
        <div className="px-2 py-1 flex items-center justify-between gap-2 text-[#595959]">
          <span>
            GL:{snap.activeWebGLContexts} · Pass:{snap.passesPerFrame} · Q:{snap.thumbQueuePending}
          </span>
          <span>
            Hit:{snap.thumbCacheHitRate}% · {snap.estimatedGpuMemoryMB}MB
          </span>
        </div>
      ) : (
        <div className="p-2 space-y-2 max-h-[65dvh] overflow-y-auto">
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-velum-10">
            <span>Frame (last/avg/p95):</span>
            <span className="text-right font-medium">
              {snap.lastFrameMs} / {snap.avgFrameMs} / {snap.p95FrameMs} ms
            </span>

            <span>FPS / Frames:</span>
            <span className="text-right font-medium">
              {snap.fps} fps ({snap.frameCount})
            </span>

            <span>Render / Backend:</span>
            <span className="text-right font-medium">
              {snap.renderWidth}×{snap.renderHeight} ({snap.backend})
            </span>

            <span>WebGL Contexts:</span>
            <span className="text-right font-medium">{snap.activeWebGLContexts}</span>

            <span>GPU Est. Memory:</span>
            <span className="text-right font-medium">{snap.estimatedGpuMemoryMB} MB</span>

            <span>Passes / Frame:</span>
            <span className="text-right font-medium">{snap.passesPerFrame}</span>

            <span>Thumb Queue / Rebuilds:</span>
            <span className="text-right font-medium">
              {snap.thumbQueuePending} pend · {snap.thumbRebuildCount}×
            </span>

            <span>Thumb Cache Hit Rate:</span>
            <span className="text-right font-medium">
              {snap.thumbCacheHitRate}% ({snap.thumbCacheHits}/{snap.thumbCacheHits + snap.thumbCacheMisses})
            </span>

            <span>Preview Re-decodes:</span>
            <span className="text-right font-medium">{snap.previewRedecodeCount}</span>

            <span>React Renders (/s):</span>
            <span className="text-right font-medium">
              {snap.reactEditorRenderCount} ({snap.reactRendersPerSec}/s)
            </span>

            <span>Lib BG Renders:</span>
            <span className="text-right font-medium">{snap.libraryThumbRenderCount}</span>

            <span>Preset Switch:</span>
            <span className="text-right font-medium">{snap.lastPresetSwitchMs} ms</span>
          </div>

          <div className="pt-1 border-t border-[#E4E4E0] flex flex-wrap gap-1">
            <button
              type="button"
              disabled={busyLabel !== null}
              onClick={() => void runAction('+12MP', () => onImportTestPhoto(12))}
              className="px-1.5 py-1 border border-[#111111] bg-[#F7F7F8] cursor-pointer disabled:opacity-40"
            >
              +12MP
            </button>
            <button
              type="button"
              disabled={busyLabel !== null}
              onClick={() => void runAction('+48MP', () => onImportTestPhoto(48))}
              className="px-1.5 py-1 border border-[#111111] bg-[#F7F7F8] cursor-pointer disabled:opacity-40"
            >
              +48MP
            </button>

            {inEditor ? (
              <>
                <button
                  type="button"
                  disabled={busyLabel !== null}
                  onClick={() =>
                    void runAction('Estrés', () => {
                      window.__VELUM_PERF__?.applyStressEdit();
                    })
                  }
                  className="px-1.5 py-1 border border-[#111111] bg-[#C3AEFF] text-[#111111] cursor-pointer disabled:opacity-40"
                >
                  Estrés (17+)
                </button>
                <button
                  type="button"
                  disabled={busyLabel !== null}
                  onClick={() =>
                    void runAction('Slider', () => window.__VELUM_PERF__?.runSliderDragBench(60))
                  }
                  className="px-1.5 py-1 border border-[#111111] bg-[#FFFFFF] cursor-pointer disabled:opacity-40"
                >
                  Bench Slider
                </button>
                <button
                  type="button"
                  disabled={busyLabel !== null}
                  onClick={() =>
                    void runAction('20×Presets', () =>
                      window.__VELUM_PERF__?.runPresetSwitchBench(350),
                    )
                  }
                  className="px-1.5 py-1 border border-[#111111] bg-[#FFFFFF] cursor-pointer disabled:opacity-40"
                >
                  Bench 20×
                </button>
                <button
                  type="button"
                  disabled={busyLabel !== null}
                  onClick={() =>
                    void runAction('Scroll', () => window.__VELUM_PERF__?.runStripScrollBench(40))
                  }
                  className="px-1.5 py-1 border border-[#111111] bg-[#FFFFFF] cursor-pointer disabled:opacity-40"
                >
                  Bench Scroll
                </button>
                {onReturnLibrary ? (
                  <button
                    type="button"
                    disabled={busyLabel !== null}
                    onClick={onReturnLibrary}
                    className="px-1.5 py-1 border border-[#111111] bg-[#FFFFFF] cursor-pointer disabled:opacity-40"
                  >
                    → Galería
                  </button>
                ) : null}
              </>
            ) : null}

            <button
              type="button"
              onClick={() => {
                resetPerfCounters();
                setBenchOutput(null);
              }}
              className="px-1.5 py-1 border border-[#111111] bg-[#FFFFFF] cursor-pointer"
            >
              Reset
            </button>
            <button
              type="button"
              onClick={() => void handleCopyJson()}
              className="px-1.5 py-1 border border-[#111111] bg-[#111111] text-[#FFFFFF] cursor-pointer"
            >
              {copied ? 'Copiado' : 'JSON'}
            </button>
          </div>

          {busyLabel ? <div className="text-[#595959]">Ejecutando: {busyLabel}...</div> : null}

          {benchOutput ? (
            <pre className="p-1.5 bg-[#F7F7F8] border border-[#E4E4E0] text-velum-9 overflow-x-auto max-h-36 whitespace-pre-wrap">
              {benchOutput}
            </pre>
          ) : null}
        </div>
      )}
    </div>
  );
}
