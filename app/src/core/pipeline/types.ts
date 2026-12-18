import type { ExportOptions, VelumEditDocument } from '../types/edit';

/**
 * Modular rendering pipeline and Web Worker contracts for Velum.
 *
 * The same pipeline contract drives:
 * 1. Interactive WebGL2 preview (~1600px working copy, 60fps)
 * 2. Automatic Canvas2D fallback when WebGL2 is unavailable or context is lost
 * 3. Full-resolution export (>20 MP) inside a dedicated Web Worker
 * 4. Future H7 WebCodecs frame processing without changing renderer semantics
 */

/** Active pixel-processing engine. */
export type RenderBackend = 'webgl2' | 'canvas2d';

/** Execution context for sizing, quality, and caching policies. */
export type RenderMode = 'preview' | 'export' | 'thumbnail';

/** Ordered abstract stages of the Velum image pipeline. */
export type RenderStage =
  | 'decode'
  | 'geometry'
  | 'lut'
  | 'adjust'
  | 'effects'
  | 'overlays'
  | 'finish'
  | 'encode';

/**
 * Reference long-edge dimension (in pixels) used to normalize all spatial radii
 * (grain scale, halation spread, optical blur, chromatic aberration, sharpen kernel,
 * frame borders, and typography) so preview and >20 MP export match visually.
 */
export const REFERENCE_LONG_EDGE_PX = 1600;

/** Resolved 3D LUT buffer passed into a render pass. */
export interface LutPayload {
  id: string;
  size: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  /** Flat RGB Float32Array (length = size^3 * 3), red-fastest order. */
  data: Float32Array;
}

export interface RenderProgress {
  stage: RenderStage;
  /** Overall completion ratio in [0, 1]. */
  progress: number;
}

export type RenderSource =
  | ImageBitmap
  | HTMLImageElement
  | HTMLCanvasElement
  | OffscreenCanvas;

/** Input descriptor for a single render pass. */
export interface RenderInput {
  source: RenderSource;
  sourceWidth: number;
  sourceHeight: number;
  edit: VelumEditDocument;
  mode: RenderMode;
  /** Preview quality hint: 'interactive' scales down dynamically during pointer drag; 'full' uses target resolution. */
  quality?: 'interactive' | 'full';
  /** Optional long-edge cap in pixels; omit for full native resolution after crop. */
  maxDimension?: number;
  /** Resolved 3D LUT data when `edit.filter.id` is set. */
  lut?: LutPayload | null;
  /** ISO-8601 EXIF capture date used by the quartz date stamp when `source === 'exif'`. */
  capturedAt?: string | null;
  /** Stable deterministic seed for procedural film grain (typically photo ID). */
  grainSeed?: string;
  /** When true, bypasses color/effect/finish stages to show the original image (Before/After). */
  bypassEdits?: boolean;
  /** Progress listener invoked during multi-stage or high-resolution renders. */
  onProgress?: (progress: RenderProgress) => void;
  /**
   * Set when `source` is one padded tile of a larger output. Position-dependent effects
   * (vignette, grain, aberration, effect scale) use full-image coordinates so tiles stitch seamlessly.
   */
  tileContext?: {
    fullWidth: number;
    fullHeight: number;
    offsetX: number;
    offsetY: number;
  };
}

/** Result metadata returned after a render completes. */
export interface RenderOutput {
  width: number;
  height: number;
  backend: RenderBackend;
  durationMs: number;
  /** Populated when rendering headless/offscreen; omitted when drawing onto a bound canvas. */
  bitmap?: ImageBitmap;
}

export interface RenderBlobOutput {
  blob: Blob;
  width: number;
  height: number;
  backend: RenderBackend;
  durationMs: number;
}

/** Runtime hardware & browser capabilities probed during renderer initialization. */
export interface RendererCapabilities {
  backend: RenderBackend;
  maxTextureSize: number;
  supportsTexture3D: boolean;
  supportsOffscreenCanvas: boolean;
}

/** Backend-agnostic image pipeline renderer interface implemented by WebGL2 and Canvas2D engines. */
export interface ImagePipelineRenderer {
  readonly backend: RenderBackend;
  readonly capabilities: RendererCapabilities;
  /** Execute the full non-destructive pipeline for the given input. */
  render(input: RenderInput): Promise<RenderOutput>;
  /** Execute the pipeline and encode the output canvas to a JPEG or PNG Blob. */
  renderToBlob(input: RenderInput, options: ExportOptions): Promise<RenderBlobOutput>;
  /** Optional listener invoked when a lost WebGL context is restored and re-initialized. */
  setOnContextRestored?(cb: (() => void) | null): void;
  /** Free GPU textures, shaders, framebuffers, and intermediate buffers. */
  dispose(): void;
}

export type RenderErrorCode =
  | 'CONTEXT_LOST'
  | 'DECODE_FAILED'
  | 'TEXTURE_LIMIT_EXCEEDED'
  | 'OUT_OF_MEMORY'
  | 'ENCODE_FAILED'
  | 'CANCELLED'
  | 'UNKNOWN';

/** Transferable LUT representation for structured cloning across Worker boundaries. */
export interface WorkerLutMessage {
  id: string;
  size: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  /** Float32 RGB data buffer (byteLength = size^3 * 3 * 4). */
  data: ArrayBuffer;
}

/** Messages sent from the main UI thread to the Velum render Web Worker. */
export type RenderWorkerRequest =
  | {
      id: string;
      type: 'render-preview';
      bitmap: ImageBitmap;
      edit: VelumEditDocument;
      maxDimension: number;
      lut?: WorkerLutMessage | null;
      capturedAt?: string | null;
      grainSeed?: string;
      bypassEdits?: boolean;
    }
  | {
      id: string;
      type: 'export-photo';
      sourceBlob: Blob;
      edit: VelumEditDocument;
      exportOptions: ExportOptions;
      lut?: WorkerLutMessage | null;
      capturedAt?: string | null;
      grainSeed?: string;
    }
  | {
      id: string;
      type: 'cancel';
      targetRequestId: string;
    }
  | {
      id: string;
      type: 'dispose';
    };

/** Messages sent from the Velum render Web Worker back to the main UI thread. */
export type RenderWorkerResponse =
  | {
      id: string;
      type: 'progress';
      stage: RenderStage;
      /** Overall progress in [0, 1]. */
      progress: number;
    }
  | {
      id: string;
      type: 'preview-complete';
      bitmap: ImageBitmap;
      width: number;
      height: number;
      backend: RenderBackend;
      durationMs: number;
    }
  | {
      id: string;
      type: 'export-complete';
      blob: Blob;
      width: number;
      height: number;
      backend: RenderBackend;
      durationMs: number;
    }
  | {
      id: string;
      type: 'cancelled';
    }
  | {
      id: string;
      type: 'error';
      code: RenderErrorCode;
      message: string;
    };
