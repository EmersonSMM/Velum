import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { BeforeAfterControl } from '../../components/ui';
import { getCachedTextureAsset, preloadEditTextures } from '../../core/overlays/textureLoader';
import { perfMonitor } from '../../core/perf/perfMonitor';
import { createPipelineRenderer, renderToCanvas } from '../../core/pipeline/createRenderer';
import type { ImagePipelineRenderer, LutPayload, RenderSource } from '../../core/pipeline/types';
import type { VelumEditDocument, VelumPhotoRecord } from '../../core/types/edit';
import { useI18n } from '../../i18n/I18nContext';
import { CropOverlay, type CropOverlayConfig } from './CropOverlay';

export interface EditorCanvasProps {
  photo: VelumPhotoRecord;
  edit: VelumEditDocument;
  lut: LutPayload | null;
  showingOriginal: boolean;
  onShowingOriginalChange: (showingOriginal: boolean) => void;
  /** When set, the full uncropped image is shown with an adjustable crop frame on top. */
  cropOverlay?: CropOverlayConfig | null;
}

export interface EditorCanvasHandle {
  renderInteractive: (nextEdit: VelumEditDocument, nextLut: LutPayload | null) => void;
  renderFastTransition: (nextEdit: VelumEditDocument, nextLut: LutPayload | null) => void;
  renderFull: (nextEdit: VelumEditDocument, nextLut: LutPayload | null) => void;
}

interface DecodedPreview {
  source: RenderSource;
  width: number;
  height: number;
  cleanup: () => void;
}

interface DecodedDualPreview {
  photoId: string;
  full: DecodedPreview;
  interactive: DecodedPreview;
  cleanup: () => void;
}

const INTERACTIVE_REFINE_DELAY_MS = 140;
const PRESET_REFINE_DELAY_MS = 48;
const INTERACTIVE_MAX_LONG_EDGE = 1024;
const PREVIEW_MAX_LONG_EDGE = 1600;

async function buildDownscaledProxy(full: DecodedPreview): Promise<DecodedPreview> {
  const longEdge = Math.max(full.width, full.height);
  if (longEdge <= INTERACTIVE_MAX_LONG_EDGE) {
    return {
      source: full.source,
      width: full.width,
      height: full.height,
      cleanup: () => {},
    };
  }
  const scale = INTERACTIVE_MAX_LONG_EDGE / longEdge;
  const w = Math.max(1, Math.round(full.width * scale));
  const h = Math.max(1, Math.round(full.height * scale));
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(full.source as ImageBitmapSource, {
        resizeWidth: w,
        resizeHeight: h,
        resizeQuality: 'medium',
      });
      return {
        source: bmp,
        width: bmp.width,
        height: bmp.height,
        cleanup: () => bmp.close(),
      };
    } catch {
      // Fall back to canvas downscale below.
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.drawImage(full.source as CanvasImageSource, 0, 0, w, h);
    return {
      source: canvas,
      width: w,
      height: h,
      cleanup: () => {
        canvas.width = 1;
        canvas.height = 1;
      },
    };
  }
  return {
    source: full.source,
    width: full.width,
    height: full.height,
    cleanup: () => {},
  };
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

async function decodePreviewBlob(blob: Blob): Promise<DecodedPreview> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => bitmap.close(),
        };
      }
      bitmap.close();
    } catch {
      // Fall back to HTMLImageElement below for Safari edge cases.
    }
  }

  const url = URL.createObjectURL(blob);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Failed to decode preview image.'));
      img.src = url;
    });
    return {
      source: image,
      width: image.naturalWidth || image.width,
      height: image.naturalHeight || image.height,
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

export const EditorCanvas = memo(
  forwardRef<EditorCanvasHandle, EditorCanvasProps>(function EditorCanvas(
    { photo, edit, lut, showingOriginal, onShowingOriginalChange, cropOverlay },
    ref,
  ) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<ImagePipelineRenderer | null>(null);
  const decodedRef = useRef<DecodedDualPreview | null>(null);
  const displayTargetLongEdgeRef = useRef<number>(PREVIEW_MAX_LONG_EDGE);
  const interactiveScaleRef = useRef<number>(0.72);
  const pendingQualityRef = useRef<'interactive' | 'full'>('full');
  const refineTimerRef = useRef<number | null>(null);
  const lastImperativeEditRef = useRef<VelumEditDocument | null>(null);
  const prevNonEditKeyRef = useRef<string>('');
  const [decodedReady, setDecodedReady] = useState(0);
  const [texturesReady, setTexturesReady] = useState(0);
  const [renderError, setRenderError] = useState<string | null>(null);

  const latestRenderParamsRef = useRef({
    edit,
    lut,
    showingOriginal,
    capturedAt: photo.capturedAt,
    photoId: photo.id,
  });
  latestRenderParamsRef.current = {
    edit,
    lut,
    showingOriginal,
    capturedAt: photo.capturedAt,
    photoId: photo.id,
  };
  const cropEditing = Boolean(cropOverlay);
  const cropEditingRef = useRef(false);
  cropEditingRef.current = cropEditing;
  const rafIdRef = useRef<number | null>(null);
  const renderingRef = useRef(false);
  const dirtyRef = useRef(false);

  const flushRender = useCallback(async () => {
    if (renderingRef.current) {
      dirtyRef.current = true;
      return;
    }

    const canvas = canvasRef.current;
    const renderer = rendererRef.current;
    const decoded = decodedRef.current;
    if (!canvas || !renderer || !decoded) {
      return;
    }

    renderingRef.current = true;
    try {
      do {
        dirtyRef.current = false;
        const params = latestRenderParamsRef.current;
        if (decoded.photoId !== params.photoId) {
          break;
        }

        const quality = pendingQualityRef.current;
        const targetLongEdge = displayTargetLongEdgeRef.current;
        const isInteractive = quality === 'interactive';
        const proxy = isInteractive ? decoded.interactive : decoded.full;
        const maxDim = isInteractive
          ? Math.max(480, Math.round(targetLongEdge * interactiveScaleRef.current))
          : targetLongEdge;

        const output = await renderToCanvas(
          renderer,
          {
            source: proxy.source,
            sourceWidth: proxy.width,
            sourceHeight: proxy.height,
            // While adjusting the crop, show the whole image so the frame can be moved anywhere.
            edit: cropEditingRef.current
              ? { ...params.edit, geometry: { ...params.edit.geometry, crop: { x: 0, y: 0, w: 1, h: 1 } } }
              : params.edit,
            mode: 'preview',
            quality,
            maxDimension: maxDim,
            lut: params.lut,
            capturedAt: params.capturedAt,
            grainSeed: params.photoId,
            bypassEdits: params.showingOriginal,
          },
          canvas,
        );

        // Adaptive interactive scaling: back off if >12ms budget exceeded, gently restore when <6ms.
        if (isInteractive) {
          if (output.durationMs > 12) {
            interactiveScaleRef.current = Math.max(0.5, interactiveScaleRef.current - 0.1);
          } else if (output.durationMs < 6) {
            interactiveScaleRef.current = Math.min(0.85, interactiveScaleRef.current + 0.05);
          }
        }
        setRenderError(null);
      } while (dirtyRef.current);
    } catch {
      setRenderError('error');
    } finally {
      renderingRef.current = false;
    }
  }, []);

  const scheduleRafRender = useCallback(() => {
    dirtyRef.current = true;
    if (rafIdRef.current !== null) {
      return;
    }
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      void flushRender();
    });
  }, [flushRender]);

  // Expose imperative render bus so slider drags update GPU uniforms cleanly without React re-renders.
  useImperativeHandle(
    ref,
    () => {
      const preloadUncachedOverlays = (nextEdit: VelumEditDocument) => {
        const leakId = nextEdit.effects.lightLeak.id;
        const needLeak =
          leakId !== null &&
          nextEdit.effects.lightLeak.intensity > 0 &&
          !getCachedTextureAsset(leakId);
        const texId = nextEdit.effects.texture.id;
        const needTex =
          texId !== null &&
          nextEdit.effects.texture.intensity > 0 &&
          !getCachedTextureAsset(texId);
        if (needLeak || needTex) {
          void preloadEditTextures(nextEdit).then(() => {
            scheduleRafRender();
          });
        }
      };

      return {
        renderInteractive: (nextEdit, nextLut) => {
          preloadUncachedOverlays(nextEdit);
          lastImperativeEditRef.current = nextEdit;
          latestRenderParamsRef.current = {
            ...latestRenderParamsRef.current,
            edit: nextEdit,
            lut: nextLut,
          };
          pendingQualityRef.current = 'interactive';
          scheduleRafRender();

          if (refineTimerRef.current !== null) {
            window.clearTimeout(refineTimerRef.current);
          }
          refineTimerRef.current = window.setTimeout(() => {
            refineTimerRef.current = null;
            pendingQualityRef.current = 'full';
            scheduleRafRender();
          }, INTERACTIVE_REFINE_DELAY_MS);
        },
        renderFastTransition: (nextEdit, nextLut) => {
          preloadUncachedOverlays(nextEdit);
          lastImperativeEditRef.current = nextEdit;
          latestRenderParamsRef.current = {
            ...latestRenderParamsRef.current,
            edit: nextEdit,
            lut: nextLut,
          };
          pendingQualityRef.current = 'interactive';
          scheduleRafRender();

          if (refineTimerRef.current !== null) {
            window.clearTimeout(refineTimerRef.current);
          }
          refineTimerRef.current = window.setTimeout(() => {
            refineTimerRef.current = null;
            pendingQualityRef.current = 'full';
            scheduleRafRender();
          }, PRESET_REFINE_DELAY_MS);
        },
        renderFull: (nextEdit, nextLut) => {
          preloadUncachedOverlays(nextEdit);
          lastImperativeEditRef.current = nextEdit;
          if (refineTimerRef.current !== null) {
            window.clearTimeout(refineTimerRef.current);
            refineTimerRef.current = null;
          }
          latestRenderParamsRef.current = {
            ...latestRenderParamsRef.current,
            edit: nextEdit,
            lut: nextLut,
          };
          pendingQualityRef.current = 'full';
          scheduleRafRender();
        },
      };
    },
    [scheduleRafRender],
  );

  // Track viewport size * capped DPR (max 2) so preview never renders unseen pixels.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      return;
    }
    const updateTargetEdge = (w: number, h: number) => {
      if (w <= 0 || h <= 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const computed = Math.round(Math.max(w, h) * dpr);
      displayTargetLongEdgeRef.current = Math.min(PREVIEW_MAX_LONG_EDGE, Math.max(640, computed));
    };
    const rect = el.getBoundingClientRect();
    updateTargetEdge(rect.width, rect.height);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      updateTargetEdge(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Bind renderer directly to output <canvas> so mobile Safari avoids createImageBitmap(OffscreenCanvas).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const renderer = createPipelineRenderer(canvas);
    renderer.setOnContextRestored?.(() => {
      pendingQualityRef.current = 'full';
      scheduleRafRender();
    });
    rendererRef.current = renderer;
    return () => {
      renderer.setOnContextRestored?.(null);
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (refineTimerRef.current !== null) {
        window.clearTimeout(refineTimerRef.current);
        refineTimerRef.current = null;
      }
      renderer.dispose();
      rendererRef.current = null;
    };
  }, [scheduleRafRender]);

  // Preload active high-res raster textures and trigger re-render as soon as loaded.
  const lightLeakId = edit.effects.lightLeak.id;
  const lightLeakIntensity = edit.effects.lightLeak.intensity;
  const textureId = edit.effects.texture.id;
  const textureIntensity = edit.effects.texture.intensity;

  useEffect(() => {
    let cancelled = false;
    if (
      (lightLeakId && lightLeakIntensity > 0) ||
      (textureId && textureIntensity > 0)
    ) {
      void preloadEditTextures(edit).then(() => {
        if (!cancelled) {
          setTexturesReady((n) => n + 1);
        }
      });
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lightLeakId, lightLeakIntensity > 0, textureId, textureIntensity > 0]);

  // Decode dual working proxies (<=1600px full + <=1024px interactive) when photo changes.
  useEffect(() => {
    let cancelled = false;
    const prev = decodedRef.current;
    decodedRef.current = null;
    prev?.cleanup();
    setRenderError(null);
    perfMonitor.recordPreviewRedecode();

    const fullPromise = decodePreviewBlob(photo.previewBlob);
    const interactivePromise =
      photo.interactivePreviewBlob && photo.interactivePreviewBlob !== photo.previewBlob
        ? decodePreviewBlob(photo.interactivePreviewBlob)
        : null;

    void fullPromise
      .then(async (full) => {
        if (cancelled) {
          full.cleanup();
          return;
        }
        const interactive = interactivePromise
          ? await interactivePromise.catch(() => buildDownscaledProxy(full))
          : await buildDownscaledProxy(full);
        if (cancelled) {
          full.cleanup();
          interactive.cleanup();
          return;
        }
        decodedRef.current = {
          photoId: photo.id,
          full,
          interactive,
          cleanup: () => {
            full.cleanup();
            interactive.cleanup();
          },
        };
        pendingQualityRef.current = 'full';
        setDecodedReady((n) => n + 1);
      })
      .catch(() => {
        if (!cancelled) {
          setRenderError('error');
        }
      });

    return () => {
      cancelled = true;
      if (decodedRef.current?.photoId === photo.id) {
        decodedRef.current.cleanup();
        decodedRef.current = null;
      }
    };
    // Keyed on photo.id only: preview blobs never change for a given photo, but each
    // IndexedDB read after a save returns new Blob objects that would force a re-decode.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo.id]);

  // Schedule coalesced full-quality RAF render whenever committed edit/LUT/original toggle/decoded preview/textures update.
  useEffect(() => {
    const nonEditKey = `${photo.id}|${decodedReady}|${texturesReady}|${showingOriginal ? 1 : 0}|${cropEditing ? 1 : 0}`;
    const nonEditChanged = prevNonEditKeyRef.current !== nonEditKey;
    prevNonEditKeyRef.current = nonEditKey;

    // Avoid overriding an immediate imperative fast-transition or full render from the same commit.
    if (!nonEditChanged && lastImperativeEditRef.current === edit) {
      lastImperativeEditRef.current = null;
      return;
    }
    lastImperativeEditRef.current = null;

    if (refineTimerRef.current !== null) {
      window.clearTimeout(refineTimerRef.current);
      refineTimerRef.current = null;
    }
    pendingQualityRef.current = 'full';
    scheduleRafRender();
  }, [photo.id, edit, lut, showingOriginal, cropEditing, decodedReady, texturesReady, scheduleRafRender]);

  // Spacebar hold for Before/After comparison on desktop.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat || isEditableElement(event.target)) {
        return;
      }
      event.preventDefault();
      onShowingOriginalChange(true);
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.code !== 'Space') {
        return;
      }
      onShowingOriginalChange(false);
    };

    const handleBlur = () => {
      onShowingOriginalChange(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, [onShowingOriginalChange]);

  return (
    <div className="relative flex-1 min-h-0 w-full bg-[#F7F7F8] flex items-center justify-center p-4 sm:p-6 lg:p-10 select-none overflow-hidden">
      <div ref={containerRef} className="relative w-full h-full flex items-center justify-center min-h-0">
        <canvas
          ref={canvasRef}
          aria-label={photo.name}
          className="max-w-full max-h-full object-contain block"
        />

        {cropOverlay ? (
          <CropOverlay {...cropOverlay} canvasRef={canvasRef} containerRef={containerRef} />
        ) : null}

        {renderError ? (
          <div className="absolute top-2 left-2 bg-[#FFFFFF] border border-[#111111] px-2.5 py-1 text-velum-11 text-[#111111]">
            {t('editor.photoError')}
          </div>
        ) : null}

        <div className="absolute bottom-3 right-3 sm:bottom-4 sm:right-4">
          <BeforeAfterControl
            mode="hold"
            label={t('editor.original')}
            activeLabel={t('editor.original')}
            active={showingOriginal}
            onActiveChange={onShowingOriginalChange}
          />
        </div>
      </div>
    </div>
  );
  }),
);
