import { Canvas2DPipelineRenderer } from './canvas2dRenderer';
import { getContext2D, type SurfaceCanvas } from './geometry';
import type { ImagePipelineRenderer, RenderInput, RenderOutput } from './types';
import { PipelineRenderError, WebGL2PipelineRenderer } from './webgl2Renderer';

/**
 * Create the best available image pipeline renderer.
 * Prefers WebGL2 GPU acceleration and transparently falls back to Canvas2D
 * whenever WebGL2 is unavailable or shader compilation fails.
 */
export function createPipelineRenderer(canvas?: SurfaceCanvas): ImagePipelineRenderer {
  try {
    return new WebGL2PipelineRenderer(canvas);
  } catch {
    return new Canvas2DPipelineRenderer(canvas);
  }
}

/**
 * Render `input` through `renderer` and ensure the final composited image
 * appears on `targetCanvas`. Automatically recovers via Canvas2D if a WebGL2
 * renderer loses its GPU context or exceeds `MAX_TEXTURE_SIZE`.
 */
export async function renderToCanvas(
  renderer: ImagePipelineRenderer,
  input: RenderInput,
  targetCanvas: SurfaceCanvas,
): Promise<RenderOutput> {
  try {
    const output = await renderer.render(input);

    if (output.bitmap) {
      if (targetCanvas.width !== output.width || targetCanvas.height !== output.height) {
        targetCanvas.width = output.width;
        targetCanvas.height = output.height;
      }
      const ctx = getContext2D(targetCanvas);
      ctx.clearRect(0, 0, output.width, output.height);
      ctx.drawImage(output.bitmap, 0, 0, output.width, output.height);
      output.bitmap.close();

      return {
        width: output.width,
        height: output.height,
        backend: output.backend,
        durationMs: output.durationMs,
      };
    }

    return output;
  } catch (error) {
    if (
      renderer.backend === 'webgl2' &&
      error instanceof PipelineRenderError &&
      (error.code === 'CONTEXT_LOST' || error.code === 'TEXTURE_LIMIT_EXCEEDED')
    ) {
      const fallback = new Canvas2DPipelineRenderer(targetCanvas);
      try {
        return await fallback.render(input);
      } finally {
        fallback.dispose();
      }
    }
    throw error;
  }
}
