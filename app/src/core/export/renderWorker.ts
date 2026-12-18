import { preloadEditTextures } from '../overlays/textureLoader';
import { Canvas2DPipelineRenderer } from '../pipeline/canvas2dRenderer';
import { createPipelineRenderer } from '../pipeline/createRenderer';
import { computeGeometryLayout } from '../pipeline/geometry';
import type {
  ImagePipelineRenderer,
  LutPayload,
  RenderBlobOutput,
  RenderErrorCode,
  RenderInput,
  RenderOutput,
  RenderWorkerRequest,
  RenderWorkerResponse,
  WorkerLutMessage,
} from '../pipeline/types';
import { PipelineRenderError } from '../pipeline/webgl2Renderer';
import { executeTiledExport, shouldUseTiledExport } from './tiledExport';

const workerScope = self as unknown as DedicatedWorkerGlobalScope;

let renderer: ImagePipelineRenderer | null = null;
const cancelledRequestIds = new Set<string>();

function getOrCreateRenderer(): ImagePipelineRenderer {
  if (!renderer) {
    renderer = createPipelineRenderer();
  }
  return renderer;
}

function switchToCanvas2DFallback(): ImagePipelineRenderer {
  if (renderer) {
    renderer.dispose();
  }
  renderer = new Canvas2DPipelineRenderer();
  return renderer;
}

function hydrateLut(message?: WorkerLutMessage | null): LutPayload | null {
  if (!message) return null;
  return {
    id: message.id,
    size: message.size,
    domainMin: message.domainMin,
    domainMax: message.domainMax,
    data: new Float32Array(message.data),
  };
}

function postResponse(message: RenderWorkerResponse, transfer?: Transferable[]): void {
  if (transfer && transfer.length > 0) {
    workerScope.postMessage(message, transfer);
  } else {
    workerScope.postMessage(message);
  }
}

function classifyError(error: unknown): { code: RenderErrorCode; message: string } {
  if (error instanceof PipelineRenderError) {
    return { code: error.code, message: error.message };
  }
  if (error instanceof RangeError) {
    return { code: 'OUT_OF_MEMORY', message: error.message };
  }
  if (error instanceof Error) {
    return { code: 'UNKNOWN', message: error.message };
  }
  return { code: 'UNKNOWN', message: 'Unexpected render worker error.' };
}

async function handleExportPhoto(
  request: Extract<RenderWorkerRequest, { type: 'export-photo' }>,
): Promise<void> {
  const { id } = request;

  if (cancelledRequestIds.has(id)) {
    cancelledRequestIds.delete(id);
    postResponse({ id, type: 'cancelled' });
    return;
  }

  postResponse({ id, type: 'progress', stage: 'decode', progress: 0.05 });

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(request.sourceBlob);
  } catch (error) {
    postResponse({
      id,
      type: 'error',
      code: 'DECODE_FAILED',
      message: error instanceof Error ? error.message : 'Failed to decode source image blob.',
    });
    return;
  }

  try {
    if (cancelledRequestIds.has(id)) {
      cancelledRequestIds.delete(id);
      postResponse({ id, type: 'cancelled' });
      return;
    }

    const lut = hydrateLut(request.lut);
    await preloadEditTextures(request.edit);
    const maxDimension = request.exportOptions.resolution === 'web-2048' ? 2048 : undefined;

    const buildInput = (): RenderInput => ({
      source: bitmap,
      sourceWidth: bitmap.width,
      sourceHeight: bitmap.height,
      edit: request.edit,
      mode: 'export',
      maxDimension,
      lut,
      capturedAt: request.capturedAt,
      grainSeed: request.grainSeed,
      onProgress: (event) => {
        if (!cancelledRequestIds.has(id)) {
          postResponse({
            id,
            type: 'progress',
            stage: event.stage,
            progress: event.progress,
          });
        }
      },
    });

    const activeRenderer = getOrCreateRenderer();
    const layout = computeGeometryLayout(
      bitmap.width,
      bitmap.height,
      request.edit.geometry,
      maxDimension,
    );
    let result: RenderBlobOutput;

    if (shouldUseTiledExport(layout.width, layout.height, activeRenderer.capabilities.maxTextureSize)) {
      result = await executeTiledExport(buildInput(), request.exportOptions, {
        isCancelled: () => cancelledRequestIds.has(id),
        gpuRenderer: activeRenderer.backend === 'webgl2' ? activeRenderer : null,
      });
    } else {
      try {
        result = await activeRenderer.renderToBlob(buildInput(), request.exportOptions);
      } catch (error) {
        if (
          error instanceof PipelineRenderError &&
          (error.code === 'CONTEXT_LOST' ||
            error.code === 'TEXTURE_LIMIT_EXCEEDED' ||
            error.code === 'OUT_OF_MEMORY')
        ) {
          result = await executeTiledExport(buildInput(), request.exportOptions, {
            isCancelled: () => cancelledRequestIds.has(id),
            gpuRenderer:
              error.code !== 'CONTEXT_LOST' && activeRenderer.backend === 'webgl2'
                ? activeRenderer
                : null,
          });
        } else {
          throw error;
        }
      }
    }

    if (cancelledRequestIds.has(id)) {
      cancelledRequestIds.delete(id);
      postResponse({ id, type: 'cancelled' });
      return;
    }

    postResponse({
      id,
      type: 'export-complete',
      blob: result.blob,
      width: result.width,
      height: result.height,
      backend: result.backend,
      durationMs: result.durationMs,
    });
  } catch (error) {
    if (error instanceof PipelineRenderError && error.code === 'CANCELLED') {
      postResponse({ id, type: 'cancelled' });
      return;
    }
    const classified = classifyError(error);
    postResponse({
      id,
      type: 'error',
      code: classified.code,
      message: classified.message,
    });
  } finally {
    bitmap.close();
    cancelledRequestIds.delete(id);
  }
}

async function handleRenderPreview(
  request: Extract<RenderWorkerRequest, { type: 'render-preview' }>,
): Promise<void> {
  const { id, bitmap } = request;

  try {
    if (cancelledRequestIds.has(id)) {
      cancelledRequestIds.delete(id);
      postResponse({ id, type: 'cancelled' });
      return;
    }

    const lut = hydrateLut(request.lut);
    const buildInput = (): RenderInput => ({
      source: bitmap,
      sourceWidth: bitmap.width,
      sourceHeight: bitmap.height,
      edit: request.edit,
      mode: 'preview',
      maxDimension: request.maxDimension,
      lut,
      capturedAt: request.capturedAt,
      grainSeed: request.grainSeed,
      bypassEdits: request.bypassEdits,
    });

    const activeRenderer = getOrCreateRenderer();
    let output: RenderOutput;
    try {
      output = await activeRenderer.render(buildInput());
    } catch (error) {
      if (
        activeRenderer.backend === 'webgl2' &&
        error instanceof PipelineRenderError &&
        (error.code === 'CONTEXT_LOST' || error.code === 'TEXTURE_LIMIT_EXCEEDED')
      ) {
        const fallback = switchToCanvas2DFallback();
        output = await fallback.render(buildInput());
      } else {
        throw error;
      }
    }

    if (cancelledRequestIds.has(id) || !output.bitmap) {
      output.bitmap?.close();
      cancelledRequestIds.delete(id);
      postResponse({ id, type: 'cancelled' });
      return;
    }

    postResponse(
      {
        id,
        type: 'preview-complete',
        bitmap: output.bitmap,
        width: output.width,
        height: output.height,
        backend: output.backend,
        durationMs: output.durationMs,
      },
      [output.bitmap],
    );
  } catch (error) {
    if (error instanceof PipelineRenderError && error.code === 'CANCELLED') {
      postResponse({ id, type: 'cancelled' });
      return;
    }
    const classified = classifyError(error);
    postResponse({
      id,
      type: 'error',
      code: classified.code,
      message: classified.message,
    });
  } finally {
    bitmap.close();
    cancelledRequestIds.delete(id);
  }
}

workerScope.onmessage = (event: MessageEvent<RenderWorkerRequest>): void => {
  const request = event.data;
  switch (request.type) {
    case 'export-photo': {
      void handleExportPhoto(request);
      break;
    }
    case 'render-preview': {
      void handleRenderPreview(request);
      break;
    }
    case 'cancel': {
      cancelledRequestIds.add(request.targetRequestId);
      break;
    }
    case 'dispose': {
      renderer?.dispose();
      renderer = null;
      cancelledRequestIds.clear();
      break;
    }
  }
};
