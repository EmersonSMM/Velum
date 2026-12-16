import type { VelumEditDocument } from '../types/edit';

export type RasterBlendMode = 'screen' | 'overlay' | 'soft-light';

export interface RasterTextureSpec {
  readonly id: string;
  readonly url: string;
  readonly thumbUrl: string;
  readonly blendMode: RasterBlendMode;
}

const TEXTURE_SPECS: Readonly<Record<string, RasterTextureSpec>> = {
  // Light Leaks (10)
  'leak-amber': {
    id: 'leak-amber',
    url: '/textures/leak-amber.webp',
    thumbUrl: '/textures/leak-amber-thumb.webp',
    blendMode: 'screen',
  },
  'leak-crimson': {
    id: 'leak-crimson',
    url: '/textures/leak-crimson.webp',
    thumbUrl: '/textures/leak-crimson-thumb.webp',
    blendMode: 'screen',
  },
  'leak-sunset': {
    id: 'leak-sunset',
    url: '/textures/leak-sunset.webp',
    thumbUrl: '/textures/leak-sunset-thumb.webp',
    blendMode: 'screen',
  },
  'leak-prism': {
    id: 'leak-prism',
    url: '/textures/leak-prism.webp',
    thumbUrl: '/textures/leak-prism-thumb.webp',
    blendMode: 'screen',
  },
  'leak-halo': {
    id: 'leak-halo',
    url: '/textures/leak-halo.webp',
    thumbUrl: '/textures/leak-halo-thumb.webp',
    blendMode: 'screen',
  },
  'leak-anamorphic': {
    id: 'leak-anamorphic',
    url: '/textures/leak-anamorphic.webp',
    thumbUrl: '/textures/leak-anamorphic-thumb.webp',
    blendMode: 'screen',
  },
  'leak-burn': {
    id: 'leak-burn',
    url: '/textures/leak-burn.webp',
    thumbUrl: '/textures/leak-burn-thumb.webp',
    blendMode: 'screen',
  },
  'leak-gold': {
    id: 'leak-gold',
    url: '/textures/leak-gold.webp',
    thumbUrl: '/textures/leak-gold-thumb.webp',
    blendMode: 'screen',
  },
  'leak-emerald': {
    id: 'leak-emerald',
    url: '/textures/leak-emerald.webp',
    thumbUrl: '/textures/leak-emerald-thumb.webp',
    blendMode: 'screen',
  },
  'leak-rose': {
    id: 'leak-rose',
    url: '/textures/leak-rose.webp',
    thumbUrl: '/textures/leak-rose-thumb.webp',
    blendMode: 'screen',
  },

  // Dust & Scratches (6)
  'tex-dust': {
    id: 'tex-dust',
    url: '/textures/tex-dust.webp',
    thumbUrl: '/textures/tex-dust-thumb.webp',
    blendMode: 'screen',
  },
  'tex-dust-heavy': {
    id: 'tex-dust-heavy',
    url: '/textures/tex-dust-heavy.webp',
    thumbUrl: '/textures/tex-dust-heavy-thumb.webp',
    blendMode: 'screen',
  },
  'tex-scratches': {
    id: 'tex-scratches',
    url: '/textures/tex-scratches.webp',
    thumbUrl: '/textures/tex-scratches-thumb.webp',
    blendMode: 'screen',
  },
  'tex-patina': {
    id: 'tex-patina',
    url: '/textures/tex-patina.webp',
    thumbUrl: '/textures/tex-patina-thumb.webp',
    blendMode: 'screen',
  },
  'tex-speckle': {
    id: 'tex-speckle',
    url: '/textures/tex-speckle.webp',
    thumbUrl: '/textures/tex-speckle-thumb.webp',
    blendMode: 'screen',
  },
  'tex-emulsion': {
    id: 'tex-emulsion',
    url: '/textures/tex-emulsion.webp',
    thumbUrl: '/textures/tex-emulsion-thumb.webp',
    blendMode: 'screen',
  },

  // Paper & Tactile (6)
  'tex-cotton': {
    id: 'tex-cotton',
    url: '/textures/tex-cotton.webp',
    thumbUrl: '/textures/tex-cotton-thumb.webp',
    blendMode: 'overlay',
  },
  'tex-archival': {
    id: 'tex-archival',
    url: '/textures/tex-archival.webp',
    thumbUrl: '/textures/tex-archival-thumb.webp',
    blendMode: 'soft-light',
  },
  'tex-newsprint': {
    id: 'tex-newsprint',
    url: '/textures/tex-newsprint.webp',
    thumbUrl: '/textures/tex-newsprint-thumb.webp',
    blendMode: 'overlay',
  },
  'tex-crease': {
    id: 'tex-crease',
    url: '/textures/tex-crease.webp',
    thumbUrl: '/textures/tex-crease-thumb.webp',
    blendMode: 'overlay',
  },
  'tex-linen': {
    id: 'tex-linen',
    url: '/textures/tex-linen.webp',
    thumbUrl: '/textures/tex-linen-thumb.webp',
    blendMode: 'overlay',
  },
  'tex-risograph': {
    id: 'tex-risograph',
    url: '/textures/tex-risograph.webp',
    thumbUrl: '/textures/tex-risograph-thumb.webp',
    blendMode: 'overlay',
  },

  // Digital / Retro (6)
  'tex-vhs': {
    id: 'tex-vhs',
    url: '/textures/tex-vhs.webp',
    thumbUrl: '/textures/tex-vhs-thumb.webp',
    blendMode: 'screen',
  },
  'tex-crt': {
    id: 'tex-crt',
    url: '/textures/tex-crt.webp',
    thumbUrl: '/textures/tex-crt-thumb.webp',
    blendMode: 'overlay',
  },
  'tex-chroma': {
    id: 'tex-chroma',
    url: '/textures/tex-chroma.webp',
    thumbUrl: '/textures/tex-chroma-thumb.webp',
    blendMode: 'screen',
  },
  'tex-halftone': {
    id: 'tex-halftone',
    url: '/textures/tex-halftone.webp',
    thumbUrl: '/textures/tex-halftone-thumb.webp',
    blendMode: 'overlay',
  },
  'tex-ccd': {
    id: 'tex-ccd',
    url: '/textures/tex-ccd.webp',
    thumbUrl: '/textures/tex-ccd-thumb.webp',
    blendMode: 'overlay',
  },
  'tex-glitch': {
    id: 'tex-glitch',
    url: '/textures/tex-glitch.webp',
    thumbUrl: '/textures/tex-glitch-thumb.webp',
    blendMode: 'screen',
  },

  // Optical & Chemical (5)
  'tex-bokeh': {
    id: 'tex-bokeh',
    url: '/textures/tex-bokeh.webp',
    thumbUrl: '/textures/tex-bokeh-thumb.webp',
    blendMode: 'screen',
  },
  'tex-rain': {
    id: 'tex-rain',
    url: '/textures/tex-rain.webp',
    thumbUrl: '/textures/tex-rain-thumb.webp',
    blendMode: 'screen',
  },
  'tex-prism-glass': {
    id: 'tex-prism-glass',
    url: '/textures/tex-prism-glass.webp',
    thumbUrl: '/textures/tex-prism-glass-thumb.webp',
    blendMode: 'screen',
  },
  'tex-wetplate': {
    id: 'tex-wetplate',
    url: '/textures/tex-wetplate.webp',
    thumbUrl: '/textures/tex-wetplate-thumb.webp',
    blendMode: 'overlay',
  },
  'tex-frost': {
    id: 'tex-frost',
    url: '/textures/tex-frost.webp',
    thumbUrl: '/textures/tex-frost-thumb.webp',
    blendMode: 'soft-light',
  },
};

const assetCache = new Map<string, CanvasImageSource>();
const inFlight = new Map<string, Promise<CanvasImageSource | null>>();

export function getRasterTextureSpec(id: string | null | undefined): RasterTextureSpec | null {
  if (!id) return null;
  return TEXTURE_SPECS[id] ?? null;
}

export function getTextureThumbUrl(id: string | null | undefined): string | null {
  return getRasterTextureSpec(id)?.thumbUrl ?? null;
}

export function getTextureBlendMode(id: string | null | undefined): GlobalCompositeOperation {
  return getRasterTextureSpec(id)?.blendMode ?? 'screen';
}

export function getRasterBlendModeCode(id: string | null | undefined): 1 | 2 | 3 {
  const mode = getRasterTextureSpec(id)?.blendMode;
  if (mode === 'overlay') return 2;
  if (mode === 'soft-light') return 3;
  return 1;
}

export function getCachedTextureAsset(id: string | null | undefined): CanvasImageSource | null {
  if (!id) return null;
  return assetCache.get(id) ?? null;
}

async function fetchAndDecodeTexture(url: string): Promise<CanvasImageSource | null> {
  if (typeof fetch !== 'function') {
    return null;
  }

  const resolvedUrl =
    typeof self !== 'undefined' && 'location' in self && self.location?.origin
      ? new URL(url, self.location.origin).toString()
      : url;

  const response = await fetch(resolvedUrl);
  if (!response.ok) {
    return null;
  }

  const blob = await response.blob();
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(blob);
  }

  if (typeof Image === 'undefined' || typeof URL === 'undefined') {
    return null;
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to load texture image'));
      el.src = objectUrl;
    });
    return img;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function loadTextureAsset(
  id: string | null | undefined,
): Promise<CanvasImageSource | null> {
  const spec = getRasterTextureSpec(id);
  if (!spec) {
    return null;
  }

  const cached = assetCache.get(spec.id);
  if (cached) {
    return cached;
  }

  const existing = inFlight.get(spec.id);
  if (existing) {
    return existing;
  }

  const promise = fetchAndDecodeTexture(spec.url)
    .then((decoded) => {
      if (decoded) {
        assetCache.set(spec.id, decoded);
      }
      return decoded;
    })
    .catch(() => null)
    .finally(() => {
      inFlight.delete(spec.id);
    });

  inFlight.set(spec.id, promise);
  return promise;
}

export async function preloadEditTextures(edit: VelumEditDocument): Promise<void> {
  const tasks: Array<Promise<CanvasImageSource | null>> = [];
  if (edit.effects.lightLeak.id && edit.effects.lightLeak.intensity > 0) {
    tasks.push(loadTextureAsset(edit.effects.lightLeak.id));
  }
  if (edit.effects.texture.id && edit.effects.texture.intensity > 0) {
    tasks.push(loadTextureAsset(edit.effects.texture.id));
  }
  if (tasks.length > 0) {
    await Promise.all(tasks);
  }
}

export function getSourceDimensions(source: CanvasImageSource): { width: number; height: number } {
  if ('naturalWidth' in source && typeof source.naturalWidth === 'number') {
    return {
      width: source.naturalWidth || source.width,
      height: source.naturalHeight || source.height,
    };
  }
  if ('width' in source && 'height' in source) {
    return {
      width: Number(source.width) || 1,
      height: Number(source.height) || 1,
    };
  }
  return { width: 1, height: 1 };
}

/**
 * Draw a cached raster overlay texture covering `(w, h)` with center crop
 * and its designated Canvas2D composite blend mode.
 */
export function drawRasterCover(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  source: CanvasImageSource,
  targetW: number,
  targetH: number,
  blendMode: GlobalCompositeOperation,
  alpha01: number,
): void {
  const { width: srcW, height: srcH } = getSourceDimensions(source);
  if (srcW <= 0 || srcH <= 0 || targetW <= 0 || targetH <= 0 || alpha01 <= 0) {
    return;
  }

  const scale = Math.max(targetW / srcW, targetH / srcH);
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const drawX = (targetW - drawW) * 0.5;
  const drawY = (targetH - drawH) * 0.5;

  ctx.save();
  ctx.globalCompositeOperation = blendMode;
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha01));
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, drawX, drawY, drawW, drawH);
  ctx.restore();
}
