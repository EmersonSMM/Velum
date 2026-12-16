import {
  DEFAULT_EDIT,
  VELUM_EDIT_SCHEMA_VERSION,
  type AdjustEdit,
  type AdjustExtensions,
  type AspectRatioPreset,
  type CurvePoint,
  type DateStampFormat,
  type DateStampSource,
  type EditorTab,
  type GrainSize,
  type RgbShift,
  type Rotation90,
  type TextAlign,
  type TextColorId,
  type TextFontId,
  type TextOverlayFinish,
  type VelumEditDocument,
  type VelumRecipeFile,
} from '../types/edit';

const EPSILON = 1e-6;

/** Individual control keys that drive the 6px neon indicator dots in the editor UI. */
export type ModifiedToolKey =
  | 'filter'
  | 'exposure'
  | 'contrast'
  | 'highlights'
  | 'shadows'
  | 'warmth'
  | 'temperature'
  | 'tint'
  | 'saturation'
  | 'sharpen'
  | 'vignette'
  | 'crop'
  | 'curves'
  | 'colorBalance'
  | 'grain'
  | 'halation'
  | 'mist'
  | 'fade'
  | 'blur'
  | 'aberration'
  | 'lightLeak'
  | 'texture'
  | 'frame'
  | 'dateStamp'
  | 'text';

export interface ModifiedKeysResult {
  /** Flat list of every non-default tool key. */
  tools: ModifiedToolKey[];
  /** Editor tabs containing at least one non-default control. */
  tabs: EditorTab[];
  /** Non-default tool keys grouped by editor tab. */
  byTab: Record<EditorTab, ModifiedToolKey[]>;
}

/** Sections accepted by `resetSection`. */
export type EditSection = 'all' | 'geometry' | 'filter' | EditorTab;

export type RecipeErrorCode =
  | 'INVALID_JSON'
  | 'INVALID_FORMAT'
  | 'UNSUPPORTED_VERSION'
  | 'INVALID_FIELD';

export interface RecipeValidationError {
  code: RecipeErrorCode;
  message: string;
  path?: string;
}

export type ParseRecipeResult =
  | { ok: true; recipe: VelumRecipeFile }
  | { ok: false; error: RecipeValidationError };

export type ValidateEditResult =
  | { ok: true; edit: VelumEditDocument }
  | { ok: false; error: RecipeValidationError };

function cloneCurvePoints(points: readonly CurvePoint[] | undefined): CurvePoint[] | undefined {
  return points ? points.map((p) => ({ x: p.x, y: p.y })) : undefined;
}

function cloneRgbShift(shift: RgbShift | undefined): RgbShift | undefined {
  return shift ? { r: shift.r, g: shift.g, b: shift.b } : undefined;
}

function cloneExtensions(ext: AdjustExtensions | undefined): AdjustExtensions | undefined {
  if (!ext) return undefined;
  const cloned: AdjustExtensions = {};
  if (ext.curves) {
    cloned.curves = {
      ...(ext.curves.master ? { master: cloneCurvePoints(ext.curves.master) } : {}),
      ...(ext.curves.red ? { red: cloneCurvePoints(ext.curves.red) } : {}),
      ...(ext.curves.green ? { green: cloneCurvePoints(ext.curves.green) } : {}),
      ...(ext.curves.blue ? { blue: cloneCurvePoints(ext.curves.blue) } : {}),
    };
  }
  if (ext.colorBalance) {
    cloned.colorBalance = {
      ...(ext.colorBalance.shadows ? { shadows: cloneRgbShift(ext.colorBalance.shadows) } : {}),
      ...(ext.colorBalance.midtones ? { midtones: cloneRgbShift(ext.colorBalance.midtones) } : {}),
      ...(ext.colorBalance.highlights
        ? { highlights: cloneRgbShift(ext.colorBalance.highlights) }
        : {}),
    };
  }
  return cloned;
}

/** Create a fresh mutable copy of the neutral `DEFAULT_EDIT` document. */
export function createDefaultEdit(): VelumEditDocument {
  return cloneEdit(DEFAULT_EDIT);
}

/** Deeply clone a `VelumEditDocument` without sharing any nested object references. */
export function cloneEdit(edit: Readonly<VelumEditDocument>): VelumEditDocument {
  const adjust: AdjustEdit = {
    exposure: edit.adjust.exposure,
    contrast: edit.adjust.contrast,
    highlights: edit.adjust.highlights,
    shadows: edit.adjust.shadows,
    temperature: edit.adjust.temperature,
    tint: edit.adjust.tint,
    saturation: edit.adjust.saturation,
    sharpen: edit.adjust.sharpen,
    vignette: edit.adjust.vignette,
    ...(edit.adjust.extensions ? { extensions: cloneExtensions(edit.adjust.extensions) } : {}),
  };

  return {
    schemaVersion: edit.schemaVersion,
    geometry: {
      crop: { ...edit.geometry.crop },
      rotation90: edit.geometry.rotation90,
      straighten: edit.geometry.straighten,
      flipH: edit.geometry.flipH,
      flipV: edit.geometry.flipV,
      ...(edit.geometry.aspectRatio !== undefined
        ? { aspectRatio: edit.geometry.aspectRatio }
        : {}),
    },
    filter: {
      id: edit.filter.id,
      intensity: edit.filter.intensity,
    },
    adjust,
    effects: {
      grain: { ...edit.effects.grain },
      halation: { ...edit.effects.halation },
      mist: edit.effects.mist ?? 0,
      fade: edit.effects.fade ?? 0,
      blur: edit.effects.blur,
      aberration: edit.effects.aberration,
      lightLeak: { ...edit.effects.lightLeak },
      texture: { ...edit.effects.texture },
    },
    finish: {
      frame: { ...edit.finish.frame },
      dateStamp: { ...edit.finish.dateStamp },
      text: edit.finish.text ? { ...edit.finish.text } : null,
    },
  };
}

function isNonZero(value: number): boolean {
  return Math.abs(value) > EPSILON;
}

function isCurveModified(points: readonly CurvePoint[] | undefined): boolean {
  if (!points || points.length === 0) return false;
  if (points.length === 2) {
    const [a, b] = points;
    return (
      Math.abs(a.x) > EPSILON ||
      Math.abs(a.y) > EPSILON ||
      Math.abs(b.x - 1) > EPSILON ||
      Math.abs(b.y - 1) > EPSILON
    );
  }
  return points.some((p) => Math.abs(p.y - p.x) > EPSILON);
}

function isRgbShiftModified(shift: RgbShift | undefined): boolean {
  if (!shift) return false;
  return isNonZero(shift.r) || isNonZero(shift.g) || isNonZero(shift.b);
}

/**
 * Inspect a `VelumEditDocument` and return every tool and tab that differs from
 * the neutral baseline, used to drive the 6px neon indicator dots in the UI.
 */
export function getModifiedKeys(edit: Readonly<VelumEditDocument>): ModifiedKeysResult {
  const byTab: Record<EditorTab, ModifiedToolKey[]> = {
    filters: [],
    adjust: [],
    effects: [],
    finish: [],
  };

  // Tab 1: Filters
  if (edit.filter.id !== null && edit.filter.id.trim().length > 0 && edit.filter.intensity > EPSILON) {
    byTab.filters.push('filter');
  }

  // Tab 2: Adjust (9 core controls + optional H3 extension slots)
  if (isNonZero(edit.adjust.exposure)) byTab.adjust.push('exposure');
  if (isNonZero(edit.adjust.contrast)) byTab.adjust.push('contrast');
  if (isNonZero(edit.adjust.highlights)) byTab.adjust.push('highlights');
  if (isNonZero(edit.adjust.shadows)) byTab.adjust.push('shadows');

  const tempModified = isNonZero(edit.adjust.temperature);
  const tintModified = isNonZero(edit.adjust.tint);
  if (tempModified || tintModified) {
    byTab.adjust.push('warmth');
    if (tempModified) byTab.adjust.push('temperature');
    if (tintModified) byTab.adjust.push('tint');
  }

  if (isNonZero(edit.adjust.saturation)) byTab.adjust.push('saturation');
  if (isNonZero(edit.adjust.sharpen)) byTab.adjust.push('sharpen');
  if (isNonZero(edit.adjust.vignette)) byTab.adjust.push('vignette');

  const { crop, rotation90, straighten, flipH, flipV } = edit.geometry;
  const cropModified =
    Math.abs(crop.x) > EPSILON ||
    Math.abs(crop.y) > EPSILON ||
    Math.abs(crop.w - 1) > EPSILON ||
    Math.abs(crop.h - 1) > EPSILON ||
    rotation90 !== 0 ||
    isNonZero(straighten) ||
    flipH ||
    flipV;
  if (cropModified) byTab.adjust.push('crop');

  const ext = edit.adjust.extensions;
  if (ext?.curves) {
    const curvesActive =
      isCurveModified(ext.curves.master) ||
      isCurveModified(ext.curves.red) ||
      isCurveModified(ext.curves.green) ||
      isCurveModified(ext.curves.blue);
    if (curvesActive) byTab.adjust.push('curves');
  }
  if (ext?.colorBalance) {
    const cbActive =
      isRgbShiftModified(ext.colorBalance.shadows) ||
      isRgbShiftModified(ext.colorBalance.midtones) ||
      isRgbShiftModified(ext.colorBalance.highlights);
    if (cbActive) byTab.adjust.push('colorBalance');
  }

  // Tab 3: Effects
  if (edit.effects.grain.amount > EPSILON) byTab.effects.push('grain');
  if (edit.effects.halation.amount > EPSILON) byTab.effects.push('halation');
  if ((edit.effects.mist ?? 0) > EPSILON) byTab.effects.push('mist');
  if ((edit.effects.fade ?? 0) > EPSILON) byTab.effects.push('fade');
  if (edit.effects.blur > EPSILON) byTab.effects.push('blur');
  if (edit.effects.aberration > EPSILON) byTab.effects.push('aberration');
  if (edit.effects.lightLeak.id !== null && edit.effects.lightLeak.intensity > EPSILON) {
    byTab.effects.push('lightLeak');
  }
  if (edit.effects.texture.id !== null && edit.effects.texture.intensity > EPSILON) {
    byTab.effects.push('texture');
  }

  // Tab 4: Finish
  if (edit.finish.frame.id !== null && edit.finish.frame.id.trim().length > 0) {
    byTab.finish.push('frame');
  }
  if (edit.finish.dateStamp.enabled) {
    byTab.finish.push('dateStamp');
  }
  if (edit.finish.text !== null && edit.finish.text.content.trim().length > 0) {
    byTab.finish.push('text');
  }

  const tabs: EditorTab[] = (['filters', 'adjust', 'effects', 'finish'] as const).filter(
    (tab) => byTab[tab].length > 0,
  );
  const tools: ModifiedToolKey[] = [
    ...byTab.filters,
    ...byTab.adjust,
    ...byTab.effects,
    ...byTab.finish,
  ];

  return { tools, tabs, byTab };
}

/** Return true if any visual parameter differs from `DEFAULT_EDIT`. */
export function isEditModified(edit: Readonly<VelumEditDocument>): boolean {
  return getModifiedKeys(edit).tools.length > 0;
}

/**
 * Return a new `VelumEditDocument` with the specified section reset to its neutral defaults.
 * Does not mutate the input document.
 */
export function resetSection(
  edit: Readonly<VelumEditDocument>,
  section: EditSection,
): VelumEditDocument {
  if (section === 'all') {
    return createDefaultEdit();
  }

  const next = cloneEdit(edit);
  const fresh = createDefaultEdit();

  switch (section) {
    case 'geometry':
      next.geometry = fresh.geometry;
      return next;
    case 'filter':
    case 'filters':
      next.filter = fresh.filter;
      return next;
    case 'adjust':
      next.adjust = fresh.adjust;
      return next;
    case 'effects':
      next.effects = fresh.effects;
      return next;
    case 'finish':
      next.finish = fresh.finish;
      return next;
  }
}

/** Serialize an edit document into a versioned `.velum.json` recipe string. */
export function serializeVelumRecipe(
  edit: Readonly<VelumEditDocument>,
  options?: { name?: string; createdAt?: string },
): string {
  const recipe: VelumRecipeFile = {
    format: 'velum-recipe',
    schemaVersion: VELUM_EDIT_SCHEMA_VERSION,
    name: options?.name?.trim() || 'Velum Style',
    createdAt: options?.createdAt ?? new Date().toISOString(),
    edit: cloneEdit(edit),
  };
  return JSON.stringify(recipe, null, 2);
}

// --- Strict schema validation helpers ---

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

const VALID_ROTATIONS = new Set<Rotation90>([0, 90, 180, 270]);
const VALID_ASPECT_RATIOS = new Set<AspectRatioPreset>([
  'free',
  'original',
  '1:1',
  '4:5',
  '3:2',
  '16:9',
]);
const VALID_GRAIN_SIZES = new Set<GrainSize>(['fine', 'medium', 'coarse']);
const VALID_DATE_SOURCES = new Set<DateStampSource>(['exif', 'today', 'custom']);
const VALID_DATE_FORMATS = new Set<DateStampFormat>(['yy-mm-dd', 'yyyy.mm.dd', 'dd.mm.yy']);
const VALID_TEXT_FONTS = new Set<TextFontId>([
  'editorial-serif',
  'neutral-sans',
  'typewriter-mono',
  'condensed',
]);
const VALID_TEXT_COLORS = new Set<TextColorId>(['white', 'charcoal', 'amber']);
const VALID_TEXT_ALIGNS = new Set<TextAlign>(['left', 'center', 'right']);

function fail(
  code: RecipeErrorCode,
  message: string,
  path?: string,
): { ok: false; error: RecipeValidationError } {
  return { ok: false, error: { code, message, ...(path ? { path } : {}) } };
}

function validateRotation90(value: unknown): value is Rotation90 {
  return typeof value === 'number' && VALID_ROTATIONS.has(value as Rotation90);
}

function validateNullableId(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function validateCurvePoints(value: unknown): value is CurvePoint[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > 32) return false;
  return value.every(
    (pt) => isRecord(pt) && isFiniteInRange(pt.x, 0, 1) && isFiniteInRange(pt.y, 0, 1),
  );
}

function validateRgbShift(value: unknown): value is RgbShift {
  return (
    isRecord(value) &&
    isFiniteInRange(value.r, -100, 100) &&
    isFiniteInRange(value.g, -100, 100) &&
    isFiniteInRange(value.b, -100, 100)
  );
}

/** Strictly validate an unknown object against `VelumEditDocument` v1. */
export function validateEditDocument(value: unknown): ValidateEditResult {
  if (!isRecord(value)) {
    return fail('INVALID_FIELD', 'Edit document must be an object.', 'edit');
  }

  if (value.schemaVersion !== VELUM_EDIT_SCHEMA_VERSION) {
    return fail(
      'UNSUPPORTED_VERSION',
      `Unsupported edit schemaVersion: ${String(value.schemaVersion)}. Expected ${VELUM_EDIT_SCHEMA_VERSION}.`,
      'edit.schemaVersion',
    );
  }

  // Geometry
  const g = value.geometry;
  if (!isRecord(g)) {
    return fail('INVALID_FIELD', 'Missing or invalid geometry section.', 'edit.geometry');
  }
  const cropVal = g.crop;
  if (!isRecord(cropVal)) {
    return fail('INVALID_FIELD', 'Missing or invalid crop rectangle.', 'edit.geometry.crop');
  }
  const { x, y, w, h } = cropVal;
  if (
    !isFiniteInRange(x, 0, 1) ||
    !isFiniteInRange(y, 0, 1) ||
    !isFiniteInRange(w, EPSILON, 1) ||
    !isFiniteInRange(h, EPSILON, 1) ||
    x + w > 1 + EPSILON ||
    y + h > 1 + EPSILON
  ) {
    return fail(
      'INVALID_FIELD',
      'Crop rectangle coordinates must stay normalized within [0, 1].',
      'edit.geometry.crop',
    );
  }
  const rotation90 = g.rotation90;
  if (!validateRotation90(rotation90)) {
    return fail('INVALID_FIELD', 'geometry.rotation90 must be 0, 90, 180, or 270.', 'edit.geometry.rotation90');
  }
  const straighten = g.straighten;
  if (!isFiniteInRange(straighten, -45, 45)) {
    return fail('INVALID_FIELD', 'geometry.straighten must be between -45 and 45.', 'edit.geometry.straighten');
  }
  const flipH = g.flipH;
  const flipV = g.flipV;
  if (typeof flipH !== 'boolean' || typeof flipV !== 'boolean') {
    return fail('INVALID_FIELD', 'geometry.flipH and flipV must be booleans.', 'edit.geometry');
  }
  const aspectRatio = g.aspectRatio;
  if (
    aspectRatio !== undefined &&
    (typeof aspectRatio !== 'string' || !VALID_ASPECT_RATIOS.has(aspectRatio as AspectRatioPreset))
  ) {
    return fail('INVALID_FIELD', 'Invalid geometry.aspectRatio value.', 'edit.geometry.aspectRatio');
  }

  // Filter
  const f = value.filter;
  if (!isRecord(f)) {
    return fail('INVALID_FIELD', 'Missing or invalid filter section.', 'edit.filter');
  }
  const filterId = f.id;
  if (!validateNullableId(filterId)) {
    return fail('INVALID_FIELD', 'filter.id must be a string or null.', 'edit.filter.id');
  }
  const filterIntensity = f.intensity;
  if (!isFiniteInRange(filterIntensity, 0, 1)) {
    return fail('INVALID_FIELD', 'filter.intensity must be in [0, 1].', 'edit.filter.intensity');
  }

  // Adjust
  const a = value.adjust;
  if (!isRecord(a)) {
    return fail('INVALID_FIELD', 'Missing or invalid adjust section.', 'edit.adjust');
  }
  const exposure = a.exposure;
  const contrast = a.contrast;
  const highlights = a.highlights;
  const shadows = a.shadows;
  const temperature = a.temperature;
  const tint = a.tint;
  const saturation = a.saturation;
  const vignette = a.vignette;
  const sharpen = a.sharpen;

  const bipolarEntries = [
    ['exposure', exposure],
    ['contrast', contrast],
    ['highlights', highlights],
    ['shadows', shadows],
    ['temperature', temperature],
    ['tint', tint],
    ['saturation', saturation],
    ['vignette', vignette],
  ] as const;

  for (const [key, val] of bipolarEntries) {
    if (!isFiniteInRange(val, -100, 100)) {
      return fail('INVALID_FIELD', `adjust.${key} must be in [-100, 100].`, `edit.adjust.${key}`);
    }
  }
  if (!isFiniteInRange(sharpen, 0, 100)) {
    return fail('INVALID_FIELD', 'adjust.sharpen must be in [0, 100].', 'edit.adjust.sharpen');
  }

  let validatedExtensions: AdjustExtensions | undefined;
  const rawExtensions = a.extensions;
  if (rawExtensions !== undefined) {
    if (!isRecord(rawExtensions)) {
      return fail('INVALID_FIELD', 'adjust.extensions must be an object.', 'edit.adjust.extensions');
    }
    validatedExtensions = {};
    const rawCurves = rawExtensions.curves;
    if (rawCurves !== undefined) {
      if (!isRecord(rawCurves)) {
        return fail('INVALID_FIELD', 'adjust.extensions.curves must be an object.', 'edit.adjust.extensions.curves');
      }
      const curves: NonNullable<AdjustExtensions['curves']> = {};
      for (const ch of ['master', 'red', 'green', 'blue'] as const) {
        const rawPoints = rawCurves[ch];
        if (rawPoints !== undefined) {
          if (!validateCurvePoints(rawPoints)) {
            return fail(
              'INVALID_FIELD',
              `Invalid curve points for channel ${ch}.`,
              `edit.adjust.extensions.curves.${ch}`,
            );
          }
          curves[ch] = rawPoints.map((pt) => ({ x: pt.x, y: pt.y }));
        }
      }
      validatedExtensions.curves = curves;
    }
    const rawColorBalance = rawExtensions.colorBalance;
    if (rawColorBalance !== undefined) {
      if (!isRecord(rawColorBalance)) {
        return fail(
          'INVALID_FIELD',
          'adjust.extensions.colorBalance must be an object.',
          'edit.adjust.extensions.colorBalance',
        );
      }
      const colorBalance: NonNullable<AdjustExtensions['colorBalance']> = {};
      for (const range of ['shadows', 'midtones', 'highlights'] as const) {
        const rawShift = rawColorBalance[range];
        if (rawShift !== undefined) {
          if (!validateRgbShift(rawShift)) {
            return fail(
              'INVALID_FIELD',
              `Invalid colorBalance.${range} triple.`,
              `edit.adjust.extensions.colorBalance.${range}`,
            );
          }
          colorBalance[range] = { r: rawShift.r, g: rawShift.g, b: rawShift.b };
        }
      }
      validatedExtensions.colorBalance = colorBalance;
    }
  }

  // Effects
  const e = value.effects;
  if (!isRecord(e)) {
    return fail('INVALID_FIELD', 'Missing or invalid effects section.', 'edit.effects');
  }

  const grain = e.grain;
  if (!isRecord(grain)) {
    return fail('INVALID_FIELD', 'Invalid effects.grain configuration.', 'edit.effects.grain');
  }
  const grainAmount = grain.amount;
  const grainSize = grain.size;
  const grainColor = grain.color;
  if (
    !isFiniteInRange(grainAmount, 0, 100) ||
    typeof grainSize !== 'string' ||
    !VALID_GRAIN_SIZES.has(grainSize as GrainSize) ||
    typeof grainColor !== 'boolean'
  ) {
    return fail('INVALID_FIELD', 'Invalid effects.grain configuration.', 'edit.effects.grain');
  }

  const halation = e.halation;
  if (!isRecord(halation)) {
    return fail('INVALID_FIELD', 'Invalid effects.halation configuration.', 'edit.effects.halation');
  }
  const halationAmount = halation.amount;
  const halationRadius = halation.radius;
  if (!isFiniteInRange(halationAmount, 0, 100) || !isFiniteInRange(halationRadius, 0, 1)) {
    return fail('INVALID_FIELD', 'Invalid effects.halation configuration.', 'edit.effects.halation');
  }

  const mistRaw = e.mist === undefined ? 0 : e.mist;
  if (!isFiniteInRange(mistRaw, 0, 100)) {
    return fail('INVALID_FIELD', 'effects.mist must be in [0, 100].', 'edit.effects.mist');
  }
  const fadeRaw = e.fade === undefined ? 0 : e.fade;
  if (!isFiniteInRange(fadeRaw, 0, 100)) {
    return fail('INVALID_FIELD', 'effects.fade must be in [0, 100].', 'edit.effects.fade');
  }

  const blur = e.blur;
  if (!isFiniteInRange(blur, 0, 100)) {
    return fail('INVALID_FIELD', 'effects.blur must be in [0, 100].', 'edit.effects.blur');
  }
  const aberration = e.aberration;
  if (!isFiniteInRange(aberration, 0, 100)) {
    return fail('INVALID_FIELD', 'effects.aberration must be in [0, 100].', 'edit.effects.aberration');
  }

  const lightLeak = e.lightLeak;
  if (!isRecord(lightLeak)) {
    return fail('INVALID_FIELD', 'Invalid effects.lightLeak configuration.', 'edit.effects.lightLeak');
  }
  const lightLeakId = lightLeak.id;
  const lightLeakIntensity = lightLeak.intensity;
  const lightLeakRotation = lightLeak.rotation90;
  if (
    !validateNullableId(lightLeakId) ||
    !isFiniteInRange(lightLeakIntensity, 0, 100) ||
    !validateRotation90(lightLeakRotation)
  ) {
    return fail('INVALID_FIELD', 'Invalid effects.lightLeak configuration.', 'edit.effects.lightLeak');
  }

  const texture = e.texture;
  if (!isRecord(texture)) {
    return fail('INVALID_FIELD', 'Invalid effects.texture configuration.', 'edit.effects.texture');
  }
  const textureId = texture.id;
  const textureIntensity = texture.intensity;
  const textureRotation = texture.rotation90;
  if (
    !validateNullableId(textureId) ||
    !isFiniteInRange(textureIntensity, 0, 100) ||
    !validateRotation90(textureRotation)
  ) {
    return fail('INVALID_FIELD', 'Invalid effects.texture configuration.', 'edit.effects.texture');
  }

  // Finish
  const fin = value.finish;
  if (!isRecord(fin)) {
    return fail('INVALID_FIELD', 'Missing or invalid finish section.', 'edit.finish');
  }

  const frame = fin.frame;
  if (!isRecord(frame)) {
    return fail('INVALID_FIELD', 'Invalid finish.frame configuration.', 'edit.finish.frame');
  }
  const frameId = frame.id;
  const frameMargin = frame.margin;
  const frameRotation = frame.rotation90;
  if (
    !validateNullableId(frameId) ||
    !isFiniteInRange(frameMargin, 0, 100) ||
    !validateRotation90(frameRotation)
  ) {
    return fail('INVALID_FIELD', 'Invalid finish.frame configuration.', 'edit.finish.frame');
  }

  const dateStamp = fin.dateStamp;
  if (!isRecord(dateStamp)) {
    return fail('INVALID_FIELD', 'Invalid finish.dateStamp configuration.', 'edit.finish.dateStamp');
  }
  const dateStampEnabled = dateStamp.enabled;
  const dateStampSource = dateStamp.source;
  const dateStampFormat = dateStamp.format;
  const dateStampGlow = dateStamp.glow;
  const dateStampCustom = dateStamp.customDate;
  if (
    typeof dateStampEnabled !== 'boolean' ||
    typeof dateStampSource !== 'string' ||
    !VALID_DATE_SOURCES.has(dateStampSource as DateStampSource) ||
    typeof dateStampFormat !== 'string' ||
    !VALID_DATE_FORMATS.has(dateStampFormat as DateStampFormat) ||
    typeof dateStampGlow !== 'boolean' ||
    (dateStampCustom !== undefined && typeof dateStampCustom !== 'string')
  ) {
    return fail('INVALID_FIELD', 'Invalid finish.dateStamp configuration.', 'edit.finish.dateStamp');
  }

  let validatedText: TextOverlayFinish | null = null;
  const rawText = fin.text;
  if (rawText !== null) {
    if (!isRecord(rawText)) {
      return fail('INVALID_FIELD', 'Invalid finish.text configuration.', 'edit.finish.text');
    }
    const textContent = rawText.content;
    const textFont = rawText.font;
    const textColor = rawText.color;
    const textAlign = rawText.align;
    const textSize = rawText.size;
    const textX = rawText.x;
    const textY = rawText.y;
    if (
      typeof textContent !== 'string' ||
      typeof textFont !== 'string' ||
      !VALID_TEXT_FONTS.has(textFont as TextFontId) ||
      typeof textColor !== 'string' ||
      !VALID_TEXT_COLORS.has(textColor as TextColorId) ||
      typeof textAlign !== 'string' ||
      !VALID_TEXT_ALIGNS.has(textAlign as TextAlign) ||
      !isFiniteInRange(textSize, 0.01, 0.25) ||
      !isFiniteInRange(textX, 0, 1) ||
      !isFiniteInRange(textY, 0, 1)
    ) {
      return fail('INVALID_FIELD', 'Invalid finish.text configuration.', 'edit.finish.text');
    }
    validatedText = {
      content: textContent,
      font: textFont as TextFontId,
      color: textColor as TextColorId,
      align: textAlign as TextAlign,
      size: textSize,
      x: textX,
      y: textY,
    };
  }

  const edit: VelumEditDocument = {
    schemaVersion: VELUM_EDIT_SCHEMA_VERSION,
    geometry: {
      crop: { x, y, w, h },
      rotation90,
      straighten,
      flipH,
      flipV,
      ...(aspectRatio !== undefined ? { aspectRatio: aspectRatio as AspectRatioPreset } : {}),
    },
    filter: {
      id: filterId,
      intensity: filterIntensity,
    },
    adjust: {
      exposure: exposure as number,
      contrast: contrast as number,
      highlights: highlights as number,
      shadows: shadows as number,
      temperature: temperature as number,
      tint: tint as number,
      saturation: saturation as number,
      sharpen,
      vignette: vignette as number,
      ...(validatedExtensions ? { extensions: validatedExtensions } : {}),
    },
    effects: {
      grain: {
        amount: grainAmount,
        size: grainSize as GrainSize,
        color: grainColor,
      },
      halation: {
        amount: halationAmount,
        radius: halationRadius,
      },
      mist: mistRaw,
      fade: fadeRaw,
      blur,
      aberration,
      lightLeak: {
        id: lightLeakId,
        intensity: lightLeakIntensity,
        rotation90: lightLeakRotation,
      },
      texture: {
        id: textureId,
        intensity: textureIntensity,
        rotation90: textureRotation,
      },
    },
    finish: {
      frame: {
        id: frameId,
        margin: frameMargin,
        rotation90: frameRotation,
      },
      dateStamp: {
        enabled: dateStampEnabled,
        source: dateStampSource as DateStampSource,
        format: dateStampFormat as DateStampFormat,
        glow: dateStampGlow,
        ...(dateStampCustom !== undefined ? { customDate: dateStampCustom } : {}),
      },
      text: validatedText,
    },
  };

  return { ok: true, edit };
}

/** Parse and strictly validate a `.velum.json` recipe string. */
export function parseVelumRecipe(json: string): ParseRecipeResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return fail('INVALID_JSON', 'Input is not valid JSON.');
  }

  if (!isRecord(parsed)) {
    return fail('INVALID_FORMAT', 'Recipe root must be a JSON object.');
  }

  if (parsed.format !== 'velum-recipe') {
    return fail('INVALID_FORMAT', 'Invalid recipe format header; expected "velum-recipe".', 'format');
  }

  if (parsed.schemaVersion !== VELUM_EDIT_SCHEMA_VERSION) {
    return fail(
      'UNSUPPORTED_VERSION',
      `Unsupported recipe schemaVersion: ${String(parsed.schemaVersion)}. Expected ${VELUM_EDIT_SCHEMA_VERSION}.`,
      'schemaVersion',
    );
  }

  const name = parsed.name;
  if (typeof name !== 'string' || name.trim().length === 0) {
    return fail('INVALID_FIELD', 'Recipe name must be a non-empty string.', 'name');
  }

  const createdAt = parsed.createdAt;
  if (typeof createdAt !== 'string' || Number.isNaN(Date.parse(createdAt))) {
    return fail('INVALID_FIELD', 'Recipe createdAt must be a valid ISO timestamp.', 'createdAt');
  }

  const editResult = validateEditDocument(parsed.edit);
  if (!editResult.ok) {
    return editResult;
  }

  return {
    ok: true,
    recipe: {
      format: 'velum-recipe',
      schemaVersion: VELUM_EDIT_SCHEMA_VERSION,
      name: name.trim(),
      createdAt,
      edit: editResult.edit,
    },
  };
}

// --- Generic Undo/Redo History Stack ---

export interface HistoryStackOptions<T> {
  /** Maximum number of undo steps retained (default: 50). */
  maxDepth?: number;
  /** Snapshot cloning function to protect history from external mutation. */
  clone?: (state: T) => T;
  /** Optional equality predicate to suppress no-op consecutive pushes. */
  equals?: (a: T, b: T) => boolean;
}

function defaultClone<T>(value: T): T {
  return structuredClone(value);
}

/**
 * Bounded generic undo/redo stack (default max depth: 50 transitions).
 * Stores isolated snapshots so mutating returned values never corrupts history.
 */
export class HistoryStack<T> {
  readonly maxDepth: number;
  private readonly clone: (state: T) => T;
  private readonly equals?: (a: T, b: T) => boolean;
  private past: T[] = [];
  private present: T;
  private future: T[] = [];

  constructor(initialState: T, options?: HistoryStackOptions<T>) {
    this.maxDepth = Math.max(1, Math.floor(options?.maxDepth ?? 50));
    this.clone = options?.clone ?? defaultClone;
    this.equals = options?.equals;
    this.present = this.clone(initialState);
  }

  get current(): T {
    return this.clone(this.present);
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  get undoCount(): number {
    return this.past.length;
  }

  get redoCount(): number {
    return this.future.length;
  }

  /**
   * Commit a new state onto the history stack, clearing any redo branch.
   * Returns `false` if skipped by the equality predicate.
   */
  push(nextState: T): boolean {
    if (this.equals && this.equals(this.present, nextState)) {
      return false;
    }

    this.past.push(this.present);
    if (this.past.length > this.maxDepth) {
      this.past.shift();
    }
    this.present = this.clone(nextState);
    this.future = [];
    return true;
  }

  /** Step backward one state; returns `null` when history is empty. */
  undo(): T | null {
    const previous = this.past.pop();
    if (previous === undefined) {
      return null;
    }
    this.future.push(this.present);
    this.present = previous;
    return this.clone(this.present);
  }

  /** Step forward one state; returns `null` when no redo states remain. */
  redo(): T | null {
    const next = this.future.pop();
    if (next === undefined) {
      return null;
    }
    this.past.push(this.present);
    if (this.past.length > this.maxDepth) {
      this.past.shift();
    }
    this.present = next;
    return this.clone(this.present);
  }

  /** Clear undo/redo branches and re-anchor history at `initialState`. */
  reset(initialState: T): void {
    this.past = [];
    this.future = [];
    this.present = this.clone(initialState);
  }
}
