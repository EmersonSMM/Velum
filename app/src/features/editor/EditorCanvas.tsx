import { useCallback, useEffect, useRef, useState } from 'react';
import { BeforeAfterControl } from '../../components/ui';
import { preloadEditTextures } from '../../core/overlays/textureLoader';
import { perfMonitor } from '../../core/perf/perfMonitor';
import { createPipelineRenderer, renderToCanvas } from '../../core/pipeline/createRenderer';
import type { ImagePipelineRenderer, LutPayload, RenderSource } from '../../core/pipeline/types';
import type { VelumEditDocument, VelumPhotoRecord } from '../../core/types/edit';
import { useI18n } from '../../i18n/I18nContext';

export interface EditorCanvasProps {
  photo: VelumPhotoRecord;
  edit: VelumEditDocument;
  lut: LutPayload | null;
  showingOriginal: boolean;
  onShowingOriginalChange: (showingOriginal: boolean) => void;
}

interface DecodedPreview {
  photoId: string;
  source: RenderSource;
  width: number;
  height: number;
  cleanup: () => void;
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

async function decodePreviewBlob(blob: Blob): Promise<Omit<DecodedPreview, 'photoId'>> {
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

export function EditorCanvas({
  photo,
  edit,
  lut,
  showingOriginal,
  onShowingOriginalChange,
}: EditorCanvasProps) {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<ImagePipelineRenderer | null>(null);
  const decodedRef = useRef<DecodedPreview | null>(null);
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
  const rafIdRef = useRef<number | null>(null);
  const renderingRef = useRef(false);
  const dirtyRef = useRef(false);

  // Bind renderer directly to output <canvas> so mobile Safari avoids createImageBitmap(OffscreenCanvas).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const renderer = createPipelineRenderer(canvas);
    rendererRef.current = renderer;
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      renderer.dispose();
      rendererRef.current = null;
    };
  }, []);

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

  // Decode working preview blob when photo changes.
  useEffect(() => {
    let cancelled = false;
    const prev = decodedRef.current;
    decodedRef.current = null;
    prev?.cleanup();
    setRenderError(null);
    perfMonitor.recordPreviewRedecode();

    void decodePreviewBlob(photo.previewBlob)
      .then((decoded) => {
        if (cancelled) {
          decoded.cleanup();
          return;
        }
        decodedRef.current = {
          photoId: photo.id,
          ...decoded,
        };
        setDecodedReady((n) => n + 1);
      })
      .catch((error) => {
        if (!cancelled) {
          setRenderError(error instanceof Error ? error.message : 'Preview decode error');
        }
      });

    return () => {
      cancelled = true;
      if (decodedRef.current?.photoId === photo.id) {
        decodedRef.current.cleanup();
        decodedRef.current = null;
      }
    };
  }, [photo.id, photo.previewBlob]);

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

        await renderToCanvas(
          renderer,
          {
            source: decoded.source,
            sourceWidth: decoded.width,
            sourceHeight: decoded.height,
            edit: params.edit,
            mode: 'preview',
            maxDimension: 1600,
            lut: params.lut,
            capturedAt: params.capturedAt,
            grainSeed: params.photoId,
            bypassEdits: params.showingOriginal,
          },
          canvas,
        );
        setRenderError(null);
      } while (dirtyRef.current);
    } catch (error) {
      setRenderError(error instanceof Error ? error.message : 'Render error');
    } finally {
      renderingRef.current = false;
    }
  }, []);

  // Schedule coalesced RAF render whenever edit/LUT/original toggle/decoded preview/textures update.
  useEffect(() => {
    dirtyRef.current = true;
    if (rafIdRef.current !== null) {
      return;
    }
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      void flushRender();
    });
  }, [edit, lut, showingOriginal, decodedReady, texturesReady, flushRender]);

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
    <div className="relative flex-1 min-h-0 w-full bg-[#FAFAF8] flex items-center justify-center p-3 sm:p-6 lg:p-10 select-none overflow-hidden">
      <div className="relative w-full h-full flex items-center justify-center min-h-0">
        <canvas
          ref={canvasRef}
          aria-label={photo.name}
          className="max-w-full max-h-full object-contain block"
        />

        {renderError ? (
          <div className="absolute top-2 left-2 bg-[#FFFFFF] border border-[#111111] px-2.5 py-1 text-[11px] text-[#111111]">
            {renderError}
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
}
