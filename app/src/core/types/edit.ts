/**
 * Core non-destructive edit document, persistence records, and export contracts for Velum.
 *
 * Schema v1 aligns with ADR-008 (4 editor tabs), ADR-009 (9 core adjustments +
 * modular extension slot), and ADR-010 (client-side single/batch export).
 */

export const VELUM_EDIT_SCHEMA_VERSION = 1 as const;

/** Exclusive top-level editor tabs (ADR-008). */
export type EditorTab = 'filters' | 'adjust' | 'effects' | 'finish';

/** Discrete right-angle rotation in clockwise degrees. */
export type Rotation90 = 0 | 90 | 180 | 270;

/** Curated crop aspect ratio presets. */
export type AspectRatioPreset = 'free' | 'original' | '1:1' | '4:5' | '3:2' | '16:9';

/** Normalized crop rectangle in [0, 1] image coordinates. */
export interface CropRect {
  /** Left edge in [0, 1). */
  x: number;
  /** Top edge in [0, 1). */
  y: number;
  /** Width in (0, 1], with x + w <= 1. */
  w: number;
  /** Height in (0, 1], with y + h <= 1. */
  h: number;
}

/** Non-destructive geometry transforms applied at stage 1 of the pipeline. */
export interface GeometryEdit {
  crop: CropRect;
  /** Clockwise 90-degree increments. */
  rotation90: Rotation90;
  /** Fine horizon straighten angle in degrees (-45..+45). */
  straighten: number;
  flipH: boolean;
  flipV: boolean;
  /** Optional UI hint preserving the selected aspect preset. */
  aspectRatio?: AspectRatioPreset;
}

/** Color filter / 3D LUT stage configuration. */
export interface FilterEdit {
  /** Built-in filter ID, custom LUT ID, or null when no filter is active. */
  id: string | null;
  /** Linear blend factor with input image in [0, 1]. */
  intensity: number;
}

/** Control point for optional H3 tone curves in normalized [0, 1] coordinates. */
export interface CurvePoint {
  x: number;
  y: number;
}

/** Optional H3 tone curves extension slot (ADR-009). */
export interface ToneCurvesExtension {
  master?: CurvePoint[];
  red?: CurvePoint[];
  green?: CurvePoint[];
  blue?: CurvePoint[];
}

/** RGB tonal shift triple in [-100, +100] for optional H3 color balance. */
export interface RgbShift {
  r: number;
  g: number;
  b: number;
}

/** Optional H3 color balance extension slot (ADR-009). */
export interface ColorBalanceExtension {
  shadows?: RgbShift;
  midtones?: RgbShift;
  highlights?: RgbShift;
}

/** Modular extension slot reserved for post-MVP adjustments without breaking schema v1. */
export interface AdjustExtensions {
  curves?: ToneCurvesExtension;
  colorBalance?: ColorBalanceExtension;
}

/**
 * Core tonal & color adjustments (ADR-009).
 * Paired with `geometry` (Crop), these form the 9 essential adjustment controls.
 */
export interface AdjustEdit {
  /** Exposure compensation (-100..+100). */
  exposure: number;
  /** Tonal contrast (-100..+100). */
  contrast: number;
  /** Highlight recovery / boost (-100..+100). */
  highlights: number;
  /** Shadow lift / deepen (-100..+100). */
  shadows: number;
  /** Warmth — color temperature axis (-100 cool..+100 warm). */
  temperature: number;
  /** Warmth — green/magenta tint axis (-100 green..+100 magenta). */
  tint: number;
  /** Global chroma saturation (-100..+100). */
  saturation: number;
  /** Unsharp-mask acuity (0..100). */
  sharpen: number;
  /** Edge vignette (-100 dark..+100 light). */
  vignette: number;
  /** Optional modular slot for H3 curves / color balance. */
  extensions?: AdjustExtensions;
}

export type GrainSize = 'fine' | 'medium' | 'coarse';

export interface GrainEffect {
  /** Procedural film grain intensity (0..100). */
  amount: number;
  size: GrainSize;
  /** False = monochrome silver-halide grain, true = chromatic dye-cloud grain. */
  color: boolean;
}

export interface HalationEffect {
  /** Warm highlight bloom amount (0..100). */
  amount: number;
  /** Normalized spread radius in [0, 1] scaled against image reference dimension. */
  radius: number;
}

export interface OverlayEffect {
  /** Procedural or bundled original overlay ID, or null when inactive. */
  id: string | null;
  /** Blend intensity (0..100). */
  intensity: number;
  /** Discrete 90-degree orientation of the overlay layer. */
  rotation90: Rotation90;
}

/** Optical and analog texture effects applied in stage 4–5. */
export interface EffectsEdit {
  grain: GrainEffect;
  halation: HalationEffect;
  /** Pro-Mist neutral optical highlight diffusion (0..100). */
  mist?: number;
  /** Analog print matte black-point lift (0..100). */
  fade?: number;
  /** Soft optical film blur (0..100). */
  blur: number;
  /** Radial lateral chromatic aberration (0..100). */
  aberration: number;
  lightLeak: OverlayEffect;
  texture: OverlayEffect;
}

/** Built-in editorial frame styles (extensible via string). */
export type FrameStyleId =
  | 'clean'
  | 'film'
  | 'film-8mm'
  | 'medium-6x7'
  | 'slide'
  | 'overscan'
  | 'instant'
  | 'rounded'
  | 'contact'
  | (string & {});

export interface FrameFinish {
  id: FrameStyleId | null;
  /** Proportional border margin (0..100). */
  margin: number;
  rotation90: Rotation90;
}

export type DateStampSource = 'exif' | 'today' | 'custom';
export type DateStampFormat = 'yy-mm-dd' | 'yyyy.mm.dd' | 'dd.mm.yy';

export interface DateStampFinish {
  enabled: boolean;
  source: DateStampSource;
  /** Optional ISO date string (YYYY-MM-DD) when source === 'custom'. */
  customDate?: string;
  format: DateStampFormat;
  /** Subtle warm optical glow mimicking camera quartz backs. */
  glow: boolean;
}

export type TextFontId = 'editorial-serif' | 'neutral-sans' | 'typewriter-mono' | 'condensed';
export type TextColorId = 'white' | 'charcoal' | 'amber';
export type TextAlign = 'left' | 'center' | 'right';

export interface TextOverlayFinish {
  content: string;
  font: TextFontId;
  color: TextColorId;
  align: TextAlign;
  /** Normalized text scale relative to image short edge (0.02..0.15). */
  size: number;
  /** Horizontal anchor in normalized [0, 1] canvas coordinates. */
  x: number;
  /** Vertical anchor in normalized [0, 1] canvas coordinates. */
  y: number;
}

/** Editorial framing, quartz date stamp, and minimal free text (stage 6). */
export interface FinishEdit {
  frame: FrameFinish;
  dateStamp: DateStampFinish;
  text: TextOverlayFinish | null;
}

/** Root non-destructive parametric edit document (v1). */
export interface VelumEditDocument {
  schemaVersion: typeof VELUM_EDIT_SCHEMA_VERSION;
  geometry: GeometryEdit;
  filter: FilterEdit;
  adjust: AdjustEdit;
  effects: EffectsEdit;
  finish: FinishEdit;
}

/** Shareable / exportable `.velum.json` recipe envelope. */
export interface VelumRecipeFile {
  format: 'velum-recipe';
  schemaVersion: typeof VELUM_EDIT_SCHEMA_VERSION;
  name: string;
  createdAt: string;
  edit: VelumEditDocument;
}

/** Immutable neutral baseline edit document. */
export const DEFAULT_EDIT: Readonly<VelumEditDocument> = Object.freeze({
  schemaVersion: VELUM_EDIT_SCHEMA_VERSION,
  geometry: Object.freeze({
    crop: Object.freeze({ x: 0, y: 0, w: 1, h: 1 }),
    rotation90: 0,
    straighten: 0,
    flipH: false,
    flipV: false,
  }),
  filter: Object.freeze({
    id: null,
    intensity: 1,
  }),
  adjust: Object.freeze({
    exposure: 0,
    contrast: 0,
    highlights: 0,
    shadows: 0,
    temperature: 0,
    tint: 0,
    saturation: 0,
    sharpen: 0,
    vignette: 0,
  }),
  effects: Object.freeze({
    grain: Object.freeze({ amount: 0, size: 'medium', color: false }),
    halation: Object.freeze({ amount: 0, radius: 0.4 }),
    mist: 0,
    fade: 0,
    blur: 0,
    aberration: 0,
    lightLeak: Object.freeze({ id: null, intensity: 0, rotation90: 0 }),
    texture: Object.freeze({ id: null, intensity: 0, rotation90: 0 }),
  }),
  finish: Object.freeze({
    frame: Object.freeze({ id: null, margin: 0, rotation90: 0 }),
    dateStamp: Object.freeze({
      enabled: false,
      source: 'exif',
      format: 'yy-mm-dd',
      glow: true,
    }),
    text: null,
  }),
});

/** Persisted photo record in local IndexedDB (`photos` store). */
export interface VelumPhotoRecord {
  id: string;
  name: string;
  mimeType: string;
  /** Original image width in pixels. */
  width: number;
  /** Original image height in pixels. */
  height: number;
  /** Immutable original binary imported by the user. */
  originalBlob: Blob;
  /** Downscaled working preview binary (<= 1600px long edge) for high-quality preview. */
  previewBlob: Blob;
  previewWidth: number;
  previewHeight: number;
  /** Optional smaller working proxy (<= 1024px long edge) for 60fps interactive dragging. */
  interactivePreviewBlob?: Blob;
  interactivePreviewWidth?: number;
  interactivePreviewHeight?: number;
  /** Compact unedited Library grid thumbnail (<= 420px long edge) generated once at import. */
  libraryThumbBlob?: Blob;
  /** Persisted edited Library thumbnail Blob so reloads skip re-rendering modified cards. */
  renderedLibraryThumbBlob?: Blob;
  /** Edit signature matching `renderedLibraryThumbBlob`. */
  renderedLibraryThumbSig?: string;
  /** ISO-8601 capture timestamp from EXIF DateTimeOriginal, or null if absent. */
  capturedAt: string | null;
  /** ISO-8601 timestamp when imported into Velum. */
  createdAt: string;
  /** ISO-8601 timestamp of most recent edit change. */
  updatedAt: string;
  edit: VelumEditDocument;
}

/** User-saved reusable style preset in IndexedDB (`presets` store). */
export interface VelumPresetRecord {
  id: string;
  name: string;
  favorite: boolean;
  createdAt: string;
  updatedAt: string;
  edit: VelumEditDocument;
}

/** User-imported `.cube` 3D LUT persisted in IndexedDB (`customLuts` store). */
export interface VelumCustomLutRecord {
  id: string;
  title: string;
  /** Lattice edge dimension N (2..65). */
  size: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  /** Packed Float32Array RGB payload (byteLength = size^3 * 3 * 4) for IDB storage. */
  data: ArrayBuffer;
  favorite: boolean;
  createdAt: string;
}

export type ExportFormat = 'image/jpeg' | 'image/png';
export type ExportResolution = 'original' | 'web-2048';

/** Options for single-file and batch `.zip` client-side export. */
export interface ExportOptions {
  format: ExportFormat;
  /** JPEG encoding quality in [0.80, 1.00]; ignored for PNG. */
  quality: number;
  resolution: ExportResolution;
  /** Optional base filename (without extension) for single-photo export. */
  filenameBase?: string;
}

export const DEFAULT_EXPORT_OPTIONS: Readonly<ExportOptions> = Object.freeze({
  format: 'image/jpeg',
  quality: 0.92,
  resolution: 'original',
});
