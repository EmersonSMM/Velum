import type { VelumEditDocument } from '../types/edit';
import { createDefaultEdit, validateEditDocument } from '../utils/editDiff';

export interface CuratedLookDefinition {
  readonly id: string;
  readonly labelEs: string;
  readonly labelEn: string;
  readonly tagEs: string;
  readonly tagEn: string;
  readonly edit: VelumEditDocument;
}

type EditPatch = {
  filter?: Partial<VelumEditDocument['filter']>;
  adjust?: Partial<VelumEditDocument['adjust']>;
  effects?: {
    grain?: Partial<VelumEditDocument['effects']['grain']>;
    halation?: Partial<VelumEditDocument['effects']['halation']>;
    mist?: number;
    fade?: number;
    blur?: number;
    aberration?: number;
    lightLeak?: Partial<VelumEditDocument['effects']['lightLeak']>;
    texture?: Partial<VelumEditDocument['effects']['texture']>;
  };
  finish?: {
    frame?: Partial<VelumEditDocument['finish']['frame']>;
    dateStamp?: Partial<VelumEditDocument['finish']['dateStamp']>;
  };
};

function buildLookEdit(patch: EditPatch): VelumEditDocument {
  const base = createDefaultEdit();
  return {
    ...base,
    filter: { ...base.filter, ...patch.filter },
    adjust: { ...base.adjust, ...patch.adjust },
    effects: {
      ...base.effects,
      grain: { ...base.effects.grain, ...patch.effects?.grain },
      halation: { ...base.effects.halation, ...patch.effects?.halation },
      mist: patch.effects?.mist ?? base.effects.mist ?? 0,
      fade: patch.effects?.fade ?? base.effects.fade ?? 0,
      blur: patch.effects?.blur ?? base.effects.blur,
      aberration: patch.effects?.aberration ?? base.effects.aberration,
      lightLeak: { ...base.effects.lightLeak, ...patch.effects?.lightLeak },
      texture: { ...base.effects.texture, ...patch.effects?.texture },
    },
    finish: {
      ...base.finish,
      frame: { ...base.finish.frame, ...patch.finish?.frame },
      dateStamp: { ...base.finish.dateStamp, ...patch.finish?.dateStamp },
    },
  };
}

/**
 * 40 original 1-tap complete editorial recipes ("Estilos / Looks") combining
 * Velum's 3D LUTs, tonal grading, Pro-Mist diffusion, matte fade, procedural grain,
 * halation, WebP overlays, and editorial frames.
 */
export const CURATED_LOOKS: readonly CuratedLookDefinition[] = Object.freeze([
  {
    id: 'look-35mm-amber',
    labelEs: '35mm Ámbar',
    labelEn: '35mm Amber',
    tagEs: 'Película',
    tagEn: 'Film',
    edit: buildLookEdit({
      filter: { id: 'velum-amber', intensity: 1 },
      adjust: { contrast: 14, shadows: 10, vignette: -22 },
      effects: {
        grain: { amount: 34, size: 'medium', color: true },
        halation: { amount: 24, radius: 0.45 },
      },
      finish: { frame: { id: 'film', margin: 35, rotation90: 0 } },
    }),
  },
  {
    id: 'look-sun-leak',
    labelEs: 'Luz Dorada',
    labelEn: 'Sun Leak',
    tagEs: 'Fuga',
    tagEn: 'Leak',
    edit: buildLookEdit({
      filter: { id: 'velum-sol', intensity: 0.92 },
      adjust: { exposure: 8, temperature: 14, shadows: 12 },
      effects: {
        grain: { amount: 26, size: 'fine', color: true },
        halation: { amount: 32, radius: 0.55 },
        lightLeak: { id: 'leak-amber', intensity: 68, rotation90: 0 },
      },
    }),
  },
  {
    id: 'look-noir-press',
    labelEs: 'Prensa Noir',
    labelEn: 'Noir Press',
    tagEs: 'B&N',
    tagEn: 'B&W',
    edit: buildLookEdit({
      filter: { id: 'velum-noir', intensity: 1 },
      adjust: { contrast: 28, sharpen: 24, vignette: -30 },
      effects: {
        grain: { amount: 48, size: 'coarse', color: false },
        texture: { id: 'tex-dust', intensity: 42, rotation90: 0 },
      },
      finish: { frame: { id: 'contact', margin: 35, rotation90: 0 } },
    }),
  },
  {
    id: 'look-silver-print',
    labelEs: 'Copia Plata',
    labelEn: 'Silver Print',
    tagEs: 'B&N',
    tagEn: 'B&W',
    edit: buildLookEdit({
      filter: { id: 'velum-plata', intensity: 1 },
      adjust: { contrast: 18, highlights: -14, shadows: 12 },
      effects: {
        grain: { amount: 30, size: 'medium', color: false },
        texture: { id: 'tex-cotton', intensity: 48, rotation90: 0 },
      },
      finish: { frame: { id: 'clean', margin: 40, rotation90: 0 } },
    }),
  },
  {
    id: 'look-archival-sepia',
    labelEs: 'Sepia Postal',
    labelEn: 'Sepia Print',
    tagEs: 'Sepia',
    tagEn: 'Sepia',
    edit: buildLookEdit({
      filter: { id: 'velum-sepia', intensity: 1 },
      adjust: { contrast: 10, vignette: -26 },
      effects: {
        grain: { amount: 36, size: 'medium', color: false },
        texture: { id: 'tex-crease', intensity: 58, rotation90: 0 },
      },
      finish: { frame: { id: 'instant', margin: 35, rotation90: 0 } },
    }),
  },
  {
    id: 'look-crimson-hinge',
    labelEs: 'Carrete Rojo',
    labelEn: 'Crimson Roll',
    tagEs: 'Fuga',
    tagEn: 'Leak',
    edit: buildLookEdit({
      filter: { id: 'velum-terra', intensity: 0.95 },
      adjust: { contrast: 16, vignette: -24 },
      effects: {
        grain: { amount: 40, size: 'medium', color: true },
        lightLeak: { id: 'leak-crimson', intensity: 72, rotation90: 0 },
        texture: { id: 'tex-scratches', intensity: 46, rotation90: 0 },
      },
    }),
  },
  {
    id: 'look-halation-night',
    labelEs: 'Noche Halación',
    labelEn: 'Night Glow',
    tagEs: 'Moody',
    tagEn: 'Moody',
    edit: buildLookEdit({
      filter: { id: 'velum-noche', intensity: 1 },
      adjust: { exposure: -6, contrast: 20, highlights: -12, vignette: -32 },
      effects: {
        grain: { amount: 42, size: 'medium', color: true },
        halation: { amount: 64, radius: 0.65 },
        aberration: 24,
      },
      finish: { dateStamp: { enabled: true, source: 'exif', format: 'yy-mm-dd', glow: true } },
    }),
  },
  {
    id: 'look-8mm-memory',
    labelEs: '8mm Verano',
    labelEn: '8mm Summer',
    tagEs: 'Vintage',
    tagEn: 'Vintage',
    edit: buildLookEdit({
      filter: { id: 'velum-setenta', intensity: 1 },
      adjust: { exposure: 6, temperature: 12, shadows: 14 },
      effects: {
        grain: { amount: 46, size: 'coarse', color: true },
        blur: 14,
        lightLeak: { id: 'leak-sunset', intensity: 52, rotation90: 0 },
        texture: { id: 'tex-dust-heavy', intensity: 44, rotation90: 0 },
      },
      finish: { frame: { id: 'film-8mm', margin: 35, rotation90: 0 } },
    }),
  },
  {
    id: 'look-vhs-late',
    labelEs: 'Cinta VHS',
    labelEn: 'VHS Tape',
    tagEs: 'Digital',
    tagEn: 'Digital',
    edit: buildLookEdit({
      filter: { id: 'velum-kino', intensity: 0.9 },
      adjust: { contrast: 14, saturation: -8 },
      effects: {
        blur: 16,
        aberration: 44,
        texture: { id: 'tex-vhs', intensity: 74, rotation90: 0 },
      },
      finish: { dateStamp: { enabled: true, source: 'exif', format: 'yyyy.mm.dd', glow: true } },
    }),
  },
  {
    id: 'look-ccd-2004',
    labelEs: 'Compacta CCD',
    labelEn: 'CCD 2004',
    tagEs: 'Digital',
    tagEn: 'Digital',
    edit: buildLookEdit({
      filter: { id: 'velum-cobalto', intensity: 0.85 },
      adjust: { contrast: 18, sharpen: 32, highlights: 12 },
      effects: {
        aberration: 18,
        texture: { id: 'tex-ccd', intensity: 62, rotation90: 0 },
      },
      finish: { dateStamp: { enabled: true, source: 'exif', format: 'dd.mm.yy', glow: true } },
    }),
  },
  {
    id: 'look-matte-graphite',
    labelEs: 'Grafito Mate',
    labelEn: 'Matte Graphite',
    tagEs: 'B&N',
    tagEn: 'B&W',
    edit: buildLookEdit({
      filter: { id: 'velum-grafito', intensity: 1 },
      adjust: { contrast: 20, vignette: -20 },
      effects: {
        grain: { amount: 38, size: 'medium', color: false },
        texture: { id: 'tex-archival', intensity: 54, rotation90: 0 },
      },
      finish: { frame: { id: 'rounded', margin: 38, rotation90: 0 } },
    }),
  },
  {
    id: 'look-highkey-veil',
    labelEs: 'Velo Luminoso',
    labelEn: 'Bright Veil',
    tagEs: 'B&N',
    tagEn: 'B&W',
    edit: buildLookEdit({
      filter: { id: 'velum-velo', intensity: 1 },
      adjust: { exposure: 14, shadows: 18, vignette: 18 },
      effects: {
        grain: { amount: 24, size: 'fine', color: false },
        blur: 18,
      },
    }),
  },
  {
    id: 'look-antique-folio',
    labelEs: 'Folio Antiguo',
    labelEn: 'Antique Folio',
    tagEs: 'Sepia',
    tagEn: 'Sepia',
    edit: buildLookEdit({
      filter: { id: 'velum-antiguo', intensity: 1 },
      adjust: { contrast: 16, vignette: -34 },
      effects: {
        grain: { amount: 44, size: 'coarse', color: false },
        texture: { id: 'tex-patina', intensity: 60, rotation90: 0 },
      },
    }),
  },
  {
    id: 'look-zine-newsprint',
    labelEs: 'Fanzine',
    labelEn: 'Print Zine',
    tagEs: 'Papel',
    tagEn: 'Paper',
    edit: buildLookEdit({
      filter: { id: 'velum-ochre', intensity: 0.9 },
      adjust: { contrast: 24, saturation: -16 },
      effects: {
        grain: { amount: 34, size: 'coarse', color: false },
        texture: { id: 'tex-newsprint', intensity: 68, rotation90: 0 },
      },
    }),
  },
  {
    id: 'look-prism-dream',
    labelEs: 'Prisma Suave',
    labelEn: 'Prism Dream',
    tagEs: 'Fuga',
    tagEn: 'Leak',
    edit: buildLookEdit({
      filter: { id: 'velum-velvet', intensity: 0.92 },
      adjust: { exposure: 8, contrast: 10 },
      effects: {
        blur: 20,
        halation: { amount: 38, radius: 0.6 },
        lightLeak: { id: 'leak-prism', intensity: 62, rotation90: 0 },
      },
    }),
  },
  {
    id: 'look-storm-slate',
    labelEs: 'Tormenta',
    labelEn: 'Storm Slate',
    tagEs: 'Moody',
    tagEn: 'Moody',
    edit: buildLookEdit({
      filter: { id: 'velum-tormenta', intensity: 1 },
      adjust: { exposure: -8, contrast: 22, vignette: -28 },
      effects: {
        grain: { amount: 36, size: 'medium', color: true },
        texture: { id: 'tex-speckle', intensity: 38, rotation90: 0 },
      },
    }),
  },
  {
    id: 'look-coastal-mist',
    labelEs: 'Bruma Mar',
    labelEn: 'Coastal Mist',
    tagEs: 'Frío',
    tagEn: 'Cool',
    edit: buildLookEdit({
      filter: { id: 'velum-bruma', intensity: 1 },
      adjust: { exposure: 6, highlights: -16, shadows: 14 },
      effects: {
        grain: { amount: 24, size: 'fine', color: false },
        lightLeak: { id: 'leak-halo', intensity: 46, rotation90: 0 },
      },
      finish: { frame: { id: 'clean', margin: 36, rotation90: 0 } },
    }),
  },
  {
    id: 'look-autumn-linen',
    labelEs: 'Otoño Lino',
    labelEn: 'Autumn Linen',
    tagEs: 'Vintage',
    tagEn: 'Vintage',
    edit: buildLookEdit({
      filter: { id: 'velum-otono', intensity: 1 },
      adjust: { contrast: 14, temperature: 10, vignette: -18 },
      effects: {
        grain: { amount: 28, size: 'medium', color: true },
        texture: { id: 'tex-linen', intensity: 56, rotation90: 0 },
      },
    }),
  },
  {
    id: 'look-crt-signal',
    labelEs: 'Señal CRT',
    labelEn: 'CRT Signal',
    tagEs: 'Digital',
    tagEn: 'Digital',
    edit: buildLookEdit({
      filter: { id: 'velum-mar', intensity: 0.88 },
      adjust: { contrast: 18 },
      effects: {
        aberration: 38,
        halation: { amount: 30, radius: 0.45 },
        texture: { id: 'tex-crt', intensity: 66, rotation90: 0 },
      },
    }),
  },
  {
    id: 'look-honey-instant',
    labelEs: 'Miel Instant',
    labelEn: 'Honey Instant',
    tagEs: 'Cálido',
    tagEn: 'Warm',
    edit: buildLookEdit({
      filter: { id: 'velum-miel', intensity: 0.96 },
      adjust: { exposure: 6, shadows: 10, vignette: -14 },
      effects: {
        grain: { amount: 24, size: 'fine', color: true },
        texture: { id: 'tex-chroma', intensity: 36, rotation90: 0 },
      },
      finish: { frame: { id: 'instant', margin: 34, rotation90: 0 } },
    }),
  },
  // --- Expanded Spectral, Optical & Analog Editorial Looks (+20 → 40 total) ---
  {
    id: 'look-cine-800t',
    labelEs: 'Cine 800T',
    labelEn: 'Cine 800T',
    tagEs: 'Cine',
    tagEn: 'Cine',
    edit: buildLookEdit({
      filter: { id: 'velum-tungsteno', intensity: 1 },
      adjust: { contrast: 12, highlights: -14, shadows: 8 },
      effects: {
        grain: { amount: 26, size: 'medium', color: true },
        halation: { amount: 46, radius: 0.62 },
        mist: 30,
        lightLeak: { id: 'leak-anamorphic', intensity: 42, rotation90: 0 },
      },
    }),
  },
  {
    id: 'look-promist-portrait',
    labelEs: 'Retrato Mist',
    labelEn: 'Pro-Mist',
    tagEs: 'Óptica',
    tagEn: 'Optical',
    edit: buildLookEdit({
      filter: { id: 'velum-durazno', intensity: 0.92 },
      adjust: { exposure: 4, highlights: -8, shadows: 10 },
      effects: {
        grain: { amount: 18, size: 'fine', color: true },
        mist: 58,
        fade: 12,
      },
    }),
  },
  {
    id: 'look-bleach-cinema',
    labelEs: 'Lavado Cine',
    labelEn: 'Bleach Cine',
    tagEs: 'Moody',
    tagEn: 'Moody',
    edit: buildLookEdit({
      filter: { id: 'velum-plomo', intensity: 1 },
      adjust: { contrast: 20, sharpen: 22, vignette: -22 },
      effects: {
        grain: { amount: 42, size: 'coarse', color: false },
      },
      finish: { frame: { id: 'medium-6x7', margin: 28, rotation90: 0 } },
    }),
  },
  {
    id: 'look-cyanotype-print',
    labelEs: 'Cianotipia',
    labelEn: 'Cyanotype',
    tagEs: 'Cuarto Oscuro',
    tagEn: 'Darkroom',
    edit: buildLookEdit({
      filter: { id: 'velum-cianotipia', intensity: 1 },
      adjust: { contrast: 14 },
      effects: {
        fade: 16,
        texture: { id: 'tex-cotton', intensity: 64, rotation90: 0 },
      },
      finish: { frame: { id: 'clean', margin: 38, rotation90: 0 } },
    }),
  },
  {
    id: 'look-infrared-bw',
    labelEs: 'Infrarrojo',
    labelEn: 'Infrared B&W',
    tagEs: 'B&N',
    tagEn: 'B&W',
    edit: buildLookEdit({
      filter: { id: 'velum-infrarrojo', intensity: 1 },
      adjust: { contrast: 22, vignette: -18 },
      effects: {
        grain: { amount: 34, size: 'medium', color: false },
        mist: 34,
      },
      finish: { frame: { id: 'overscan', margin: 30, rotation90: 0 } },
    }),
  },
  {
    id: 'look-aero-dream',
    labelEs: 'Aero Rojo',
    labelEn: 'Aero Crimson',
    tagEs: 'Película',
    tagEn: 'Film',
    edit: buildLookEdit({
      filter: { id: 'velum-magenta', intensity: 0.96 },
      adjust: { contrast: 10, highlights: -10 },
      effects: {
        grain: { amount: 22, size: 'fine', color: true },
        halation: { amount: 34, radius: 0.55 },
        fade: 10,
        texture: { id: 'tex-dust', intensity: 40, rotation90: 0 },
      },
    }),
  },
  {
    id: 'look-wetplate-1890',
    labelEs: 'Colodión',
    labelEn: 'Wet Plate',
    tagEs: 'Archivo',
    tagEn: 'Archive',
    edit: buildLookEdit({
      filter: { id: 'velum-albumina', intensity: 1 },
      adjust: { contrast: 16, vignette: -30 },
      effects: {
        grain: { amount: 30, size: 'medium', color: false },
        fade: 24,
        blur: 8,
        texture: { id: 'tex-wetplate', intensity: 72, rotation90: 0 },
      },
    }),
  },
  {
    id: 'look-anamorphic-night',
    labelEs: 'Anamórfico',
    labelEn: 'Anamorphic',
    tagEs: 'Noche',
    tagEn: 'Night',
    edit: buildLookEdit({
      filter: { id: 'velum-esmeralda', intensity: 1 },
      adjust: { contrast: 14, highlights: -12 },
      effects: {
        grain: { amount: 24, size: 'medium', color: true },
        halation: { amount: 36, radius: 0.58 },
        mist: 42,
        lightLeak: { id: 'leak-anamorphic', intensity: 64, rotation90: 0 },
      },
    }),
  },
  {
    id: 'look-rainy-neon',
    labelEs: 'Lluvia Neón',
    labelEn: 'Rainy Neon',
    tagEs: 'Noche',
    tagEn: 'Night',
    edit: buildLookEdit({
      filter: { id: 'velum-tungsteno', intensity: 0.92 },
      adjust: { contrast: 16, saturation: 8 },
      effects: {
        mist: 28,
        lightLeak: { id: 'leak-emerald', intensity: 48, rotation90: 0 },
        texture: { id: 'tex-rain', intensity: 68, rotation90: 0 },
      },
    }),
  },
  {
    id: 'look-slide-74',
    labelEs: 'Diapo 74',
    labelEn: 'Slide 74',
    tagEs: 'Diapo',
    tagEn: 'Slide',
    edit: buildLookEdit({
      filter: { id: 'velum-diapositiva', intensity: 0.95 },
      adjust: { highlights: -8, shadows: 6 },
      effects: {
        grain: { amount: 16, size: 'fine', color: true },
        texture: { id: 'tex-dust', intensity: 34, rotation90: 0 },
      },
      finish: { frame: { id: 'slide', margin: 36, rotation90: 0 } },
    }),
  },
  {
    id: 'look-medium-120',
    labelEs: 'Formato 120',
    labelEn: 'Medium 120',
    tagEs: 'Película',
    tagEn: 'Film',
    edit: buildLookEdit({
      filter: { id: 'velum-velvet', intensity: 1 },
      adjust: { exposure: 4, highlights: -10, shadows: 12 },
      effects: {
        grain: { amount: 18, size: 'fine', color: true },
        mist: 22,
        fade: 14,
      },
      finish: { frame: { id: 'medium-6x7', margin: 32, rotation90: 0 } },
    }),
  },
  {
    id: 'look-darkroom-gate',
    labelEs: 'Negativo',
    labelEn: 'Film Gate',
    tagEs: 'B&N',
    tagEn: 'B&W',
    edit: buildLookEdit({
      filter: { id: 'velum-selenio', intensity: 1 },
      adjust: { contrast: 14, vignette: -12 },
      effects: {
        grain: { amount: 34, size: 'medium', color: false },
        texture: { id: 'tex-emulsion', intensity: 52, rotation90: 0 },
      },
      finish: { frame: { id: 'overscan', margin: 34, rotation90: 0 } },
    }),
  },
  {
    id: 'look-risograph-zine',
    labelEs: 'Zine Riso',
    labelEn: 'Riso Zine',
    tagEs: 'Papel',
    tagEn: 'Print',
    edit: buildLookEdit({
      filter: { id: 'velum-ochenta', intensity: 0.94 },
      adjust: { contrast: 18 },
      effects: {
        fade: 22,
        aberration: 18,
        texture: { id: 'tex-risograph', intensity: 64, rotation90: 0 },
      },
    }),
  },
  {
    id: 'look-cross-chrome',
    labelEs: 'Cruzado E6',
    labelEn: 'Cross Lab',
    tagEs: 'Vintage',
    tagEn: 'Vintage',
    edit: buildLookEdit({
      filter: { id: 'velum-cruzado', intensity: 0.94 },
      adjust: { contrast: 12 },
      effects: {
        grain: { amount: 26, size: 'medium', color: true },
        fade: 14,
        lightLeak: { id: 'leak-burn', intensity: 54, rotation90: 0 },
      },
      finish: { dateStamp: { enabled: true, source: 'exif', format: 'yy-mm-dd', glow: true } },
    }),
  },
  {
    id: 'look-ortho-studio',
    labelEs: 'Orto Estudio',
    labelEn: 'Ortho Studio',
    tagEs: 'B&N',
    tagEn: 'B&W',
    edit: buildLookEdit({
      filter: { id: 'velum-orto', intensity: 1 },
      adjust: { contrast: 18, sharpen: 14 },
      effects: {
        grain: { amount: 22, size: 'fine', color: false },
        mist: 18,
      },
      finish: { frame: { id: 'contact', margin: 28, rotation90: 0 } },
    }),
  },
  {
    id: 'look-selenium-gallery',
    labelEs: 'Selenio Galería',
    labelEn: 'Selenium Print',
    tagEs: 'Galería',
    tagEn: 'Gallery',
    edit: buildLookEdit({
      filter: { id: 'velum-selenio', intensity: 1 },
      adjust: { contrast: 10, highlights: -6 },
      effects: {
        grain: { amount: 16, size: 'fine', color: false },
        fade: 8,
      },
      finish: { frame: { id: 'clean', margin: 42, rotation90: 0 } },
    }),
  },
  {
    id: 'look-desert-matte',
    labelEs: 'Desierto Mate',
    labelEn: 'Desert Matte',
    tagEs: 'Cálido',
    tagEn: 'Warm',
    edit: buildLookEdit({
      filter: { id: 'velum-desierto', intensity: 1 },
      adjust: { exposure: 4, temperature: 10, highlights: -14 },
      effects: {
        grain: { amount: 24, size: 'medium', color: true },
        fade: 28,
        lightLeak: { id: 'leak-gold', intensity: 46, rotation90: 0 },
      },
    }),
  },
  {
    id: 'look-nordic-slate',
    labelEs: 'Pizarra Nórdica',
    labelEn: 'Nordic Slate',
    tagEs: 'Moody',
    tagEn: 'Moody',
    edit: buildLookEdit({
      filter: { id: 'velum-pizarra', intensity: 1 },
      adjust: { contrast: 8, temperature: -10, vignette: -14 },
      effects: {
        mist: 24,
        fade: 20,
        texture: { id: 'tex-frost', intensity: 52, rotation90: 0 },
      },
    }),
  },
  {
    id: 'look-golden-bokeh',
    labelEs: 'Bokeh Oro',
    labelEn: 'Golden Bokeh',
    tagEs: 'Óptica',
    tagEn: 'Optical',
    edit: buildLookEdit({
      filter: { id: 'velum-miel', intensity: 0.9 },
      adjust: { exposure: 6, highlights: -10 },
      effects: {
        mist: 44,
        lightLeak: { id: 'leak-rose', intensity: 44, rotation90: 0 },
        texture: { id: 'tex-bokeh', intensity: 66, rotation90: 0 },
      },
    }),
  },
  {
    id: 'look-prism-editorial',
    labelEs: 'Cristal Editorial',
    labelEn: 'Prism Glass',
    tagEs: 'Óptica',
    tagEn: 'Optical',
    edit: buildLookEdit({
      filter: { id: 'velum-niebla', intensity: 0.94 },
      adjust: { contrast: 10, shadows: 8 },
      effects: {
        mist: 32,
        fade: 16,
        texture: { id: 'tex-prism-glass', intensity: 62, rotation90: 0 },
      },
      finish: { frame: { id: 'rounded', margin: 32, rotation90: 0 } },
    }),
  },
]);

export interface SharedRecipePayload {
  name: string;
  edit: VelumEditDocument;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const mod = padded.length % 4;
  const normalized = mod === 0 ? padded : padded + '='.repeat(4 - mod);
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Encode a Velum preset recipe into a compact zero-server `#recipe=...` hash fragment.
 */
export function encodeRecipeShareHash(name: string, edit: VelumEditDocument): string {
  const json = JSON.stringify({
    v: 1,
    n: name.trim() || 'Velum Style',
    e: edit,
  });
  const encoded = bytesToBase64Url(new TextEncoder().encode(json));
  return `#recipe=${encoded}`;
}

/**
 * Decode and strictly validate a `#recipe=<base64url>` hash fragment.
 */
export function decodeRecipeShareHash(hash: string): SharedRecipePayload | null {
  const normalized = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!normalized.startsWith('recipe=')) {
    return null;
  }
  const token = normalized.slice('recipe='.length).trim();
  if (!token) {
    return null;
  }

  try {
    const json = new TextDecoder().decode(base64UrlToBytes(token));
    const parsed: unknown = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const rec = parsed as Record<string, unknown>;
    const name = typeof rec.n === 'string' && rec.n.trim().length > 0 ? rec.n.trim() : 'Velum Style';
    const validated = validateEditDocument(rec.e);
    if (!validated.ok) {
      return null;
    }
    return { name, edit: validated.edit };
  } catch {
    return null;
  }
}
