import {
  drawDateStamp,
  drawLightLeakOverlay,
  drawTextOverlay,
  drawTextureOverlay,
} from '../overlays/proceduralOverlays';
import type { EffectsEdit, FinishEdit, FrameFinish, Rotation90 } from '../types/edit';
import {
  createDefaultCanvas,
  getContext2D,
  normalizeRotation90,
  type CanvasFactory,
  type SurfaceCanvas,
  type SurfaceContext2D,
} from './geometry';

export interface StageFinishOptions {
  capturedAt?: string | null;
  grainSeed?: string;
  createCanvas?: CanvasFactory;
  skipLightLeak?: boolean;
  skipTexture?: boolean;
}

export interface FramedSurfaceResult {
  canvas: SurfaceCanvas;
  width: number;
  height: number;
  photoX: number;
  photoY: number;
}

export interface StageFinishResult {
  canvas: SurfaceCanvas;
  width: number;
  height: number;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function traceRoundedRectPath(
  ctx: SurfaceContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/** Returns true if Stage 5 (light leak or analog texture overlay) is active. */
export function hasStage5Overlays(effects: EffectsEdit): boolean {
  const hasLightLeak = effects.lightLeak.id !== null && effects.lightLeak.intensity > 0;
  const hasTexture = effects.texture.id !== null && effects.texture.intensity > 0;
  return hasLightLeak || hasTexture;
}

/** Returns true if Stage 6 (frame, date stamp, or free text) is active. */
export function hasStage6Finish(finish: FinishEdit): boolean {
  const hasFrame = finish.frame.id !== null && finish.frame.id.length > 0;
  const hasDate = finish.dateStamp.enabled;
  const hasText = finish.text !== null && finish.text.content.trim().length > 0;
  return hasFrame || hasDate || hasText;
}

/** Returns true if any Stage 5 or Stage 6 2D composition work is needed. */
export function hasStage5Or6(effects: EffectsEdit, finish: FinishEdit): boolean {
  return hasStage5Overlays(effects) || hasStage6Finish(finish);
}

/** Apply Stage 5 light leaks and dust/scratch overlays onto the photo surface. */
export function applyStage5Overlays(
  ctx: SurfaceContext2D,
  width: number,
  height: number,
  effects: EffectsEdit,
  grainSeed?: string,
  options?: { skipLightLeak?: boolean; skipTexture?: boolean },
): void {
  if (!options?.skipLightLeak && effects.lightLeak.id !== null && effects.lightLeak.intensity > 0) {
    const intensity01 = clamp(effects.lightLeak.intensity / 100, 0, 1);
    drawLightLeakOverlay(
      ctx,
      width,
      height,
      effects.lightLeak.id,
      intensity01,
      normalizeRotation90(effects.lightLeak.rotation90),
    );
  }

  if (!options?.skipTexture && effects.texture.id !== null && effects.texture.intensity > 0) {
    const intensity01 = clamp(effects.texture.intensity / 100, 0, 1);
    drawTextureOverlay(
      ctx,
      width,
      height,
      effects.texture.id,
      intensity01,
      normalizeRotation90(effects.texture.rotation90),
      grainSeed,
    );
  }
}

function drawFilmSprocketsAndMarkings(
  ctx: SurfaceContext2D,
  outW: number,
  outH: number,
  railPad: number,
  sidePad: number,
  shortEdge: number,
  rotation90: Rotation90,
): void {
  const verticalRails = rotation90 === 90 || rotation90 === 270;
  const holeLength = Math.max(4, Math.round(railPad * 0.44));
  const holeBreadth = Math.max(3, Math.round(railPad * 0.34));
  const holeRadius = Math.max(1, Math.round(holeBreadth * 0.24));
  const pitch = Math.max(holeLength + 6, Math.round(holeLength * 1.85));

  ctx.save();
  ctx.fillStyle = '#050505';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = Math.max(1, shortEdge * 0.0012);

  if (!verticalRails) {
    const topRailCenterY = railPad * 0.42;
    const bottomRailCenterY = outH - railPad * 0.42;
    const count = Math.max(4, Math.floor((outW - sidePad) / pitch));
    const totalSpan = (count - 1) * pitch + holeLength;
    const startX = (outW - totalSpan) / 2;

    for (let i = 0; i < count; i++) {
      const x = startX + i * pitch;
      traceRoundedRectPath(ctx, x, topRailCenterY - holeBreadth / 2, holeLength, holeBreadth, holeRadius);
      ctx.fill();
      ctx.stroke();

      traceRoundedRectPath(ctx, x, bottomRailCenterY - holeBreadth / 2, holeLength, holeBreadth, holeRadius);
      ctx.fill();
      ctx.stroke();
    }

    // Subtle amber edge code markings
    const fontSize = Math.max(7, Math.round(railPad * 0.19));
    ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = 'rgba(232, 168, 92, 0.72)';
    ctx.textBaseline = 'middle';

    const labelYTop = railPad * 0.82;
    const labelYBottom = outH - railPad * 0.82;
    ctx.textAlign = 'left';
    ctx.fillText('VELUM 400', Math.max(sidePad, railPad * 0.35), labelYTop);
    ctx.textAlign = 'center';
    ctx.fillText('24A', outW * 0.5, labelYBottom);
    ctx.textAlign = 'right';
    ctx.fillText('24', outW - Math.max(sidePad, railPad * 0.35), labelYTop);
  } else {
    const leftRailCenterX = railPad * 0.42;
    const rightRailCenterX = outW - railPad * 0.42;
    const count = Math.max(4, Math.floor((outH - sidePad) / pitch));
    const totalSpan = (count - 1) * pitch + holeLength;
    const startY = (outH - totalSpan) / 2;

    for (let i = 0; i < count; i++) {
      const y = startY + i * pitch;
      traceRoundedRectPath(ctx, leftRailCenterX - holeBreadth / 2, y, holeBreadth, holeLength, holeRadius);
      ctx.fill();
      ctx.stroke();

      traceRoundedRectPath(ctx, rightRailCenterX - holeBreadth / 2, y, holeBreadth, holeLength, holeRadius);
      ctx.fill();
      ctx.stroke();
    }

    // Rotated amber edge markings along vertical film rails
    const fontSize = Math.max(7, Math.round(railPad * 0.19));
    ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = 'rgba(232, 168, 92, 0.72)';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';

    ctx.save();
    ctx.translate(railPad * 0.82, outH * 0.5);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('VELUM 400', 0, 0);
    ctx.restore();

    ctx.save();
    ctx.translate(outW - railPad * 0.82, outH * 0.5);
    ctx.rotate(Math.PI / 2);
    ctx.fillText('24A', 0, 0);
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Render an editorial frame around the photo surface (`clean`, `film`, `instant`, `rounded`)
 * using proportions relative to the image short edge for preview/export visual parity.
 */
export function applyFrameSurface(
  source: SurfaceCanvas,
  sourceWidth: number,
  sourceHeight: number,
  frame: FrameFinish,
  createCanvas: CanvasFactory = createDefaultCanvas,
): FramedSurfaceResult {
  if (!frame.id) {
    return {
      canvas: source,
      width: sourceWidth,
      height: sourceHeight,
      photoX: 0,
      photoY: 0,
    };
  }

  const shortEdge = Math.max(1, Math.min(sourceWidth, sourceHeight));
  const marginT = clamp(frame.margin, 0, 100) / 100;
  const rotation90 = normalizeRotation90(frame.rotation90);

  let padTop = 0;
  let padRight = 0;
  let padBottom = 0;
  let padLeft = 0;

  if (frame.id === 'instant') {
    const sidePad = Math.max(4, Math.round(shortEdge * (0.045 + 0.075 * marginT)));
    const chinPad = Math.max(12, Math.round(sidePad * 3.1));
    padTop = sidePad;
    padRight = sidePad;
    padBottom = chinPad;
    padLeft = sidePad;

    if (rotation90 === 90) {
      padBottom = sidePad;
      padLeft = chinPad;
    } else if (rotation90 === 180) {
      padBottom = sidePad;
      padTop = chinPad;
    } else if (rotation90 === 270) {
      padBottom = sidePad;
      padRight = chinPad;
    }
  } else if (frame.id === 'film' || frame.id === 'film-8mm' || frame.id === 'medium-6x7') {
    const railPad = Math.max(8, Math.round(shortEdge * (0.075 + 0.075 * marginT)));
    const sidePad = Math.max(3, Math.round(shortEdge * (0.025 + 0.045 * marginT)));
    if (rotation90 === 90 || rotation90 === 270) {
      padTop = sidePad;
      padBottom = sidePad;
      padLeft = railPad;
      padRight = railPad;
    } else {
      padTop = railPad;
      padBottom = railPad;
      padLeft = sidePad;
      padRight = sidePad;
    }
  } else if (frame.id === 'slide') {
    const pad = Math.max(8, Math.round(shortEdge * (0.055 + 0.135 * marginT)));
    padTop = pad;
    padRight = pad;
    padBottom = pad;
    padLeft = pad;
  } else if (frame.id === 'overscan') {
    const pad = Math.max(8, Math.round(shortEdge * (0.045 + 0.135 * marginT)));
    padTop = pad;
    padRight = pad;
    padBottom = pad;
    padLeft = pad;
  } else if (frame.id === 'contact') {
    const pad = Math.max(6, Math.round(shortEdge * (0.045 + 0.135 * marginT)));
    padTop = pad;
    padRight = pad;
    padBottom = pad;
    padLeft = pad;
  } else if (frame.id === 'rounded') {
    const pad = Math.max(4, Math.round(shortEdge * (0.035 + 0.125 * marginT)));
    padTop = pad;
    padRight = pad;
    padBottom = pad;
    padLeft = pad;
  } else {
    // 'clean' or custom fallback
    const pad = Math.max(4, Math.round(shortEdge * (0.03 + 0.13 * marginT)));
    padTop = pad;
    padRight = pad;
    padBottom = pad;
    padLeft = pad;
  }

  const outW = sourceWidth + padLeft + padRight;
  const outH = sourceHeight + padTop + padBottom;
  const outCanvas = createCanvas(outW, outH);
  const ctx = getContext2D(outCanvas);

  // Fill editorial border backdrop.
  if (frame.id === 'film') {
    ctx.fillStyle = '#121110';
    ctx.fillRect(0, 0, outW, outH);

    const railPad = rotation90 === 90 || rotation90 === 270 ? padLeft : padTop;
    const sidePad = rotation90 === 90 || rotation90 === 270 ? padTop : padLeft;
    drawFilmSprocketsAndMarkings(ctx, outW, outH, railPad, sidePad, shortEdge, rotation90);

    // Subtle negative gate edge around photo.
    ctx.drawImage(source as CanvasImageSource, padLeft, padTop, sourceWidth, sourceHeight);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = Math.max(1, shortEdge * 0.0014);
    ctx.strokeRect(padLeft + 0.5, padTop + 0.5, sourceWidth - 1, sourceHeight - 1);
  } else if (frame.id === 'film-8mm') {
    // 8mm cinema matte gate with rounded inner corners and left single-sprocket rail
    ctx.fillStyle = '#0D0C0B';
    ctx.fillRect(0, 0, outW, outH);

    const radius = Math.max(6, Math.round(shortEdge * (0.032 + 0.018 * marginT)));
    ctx.save();
    traceRoundedRectPath(ctx, padLeft, padTop, sourceWidth, sourceHeight, radius);
    ctx.clip();
    ctx.drawImage(source as CanvasImageSource, padLeft, padTop, sourceWidth, sourceHeight);
    ctx.restore();

    ctx.strokeStyle = 'rgba(255, 240, 210, 0.14)';
    ctx.lineWidth = Math.max(1, shortEdge * 0.0016);
    traceRoundedRectPath(ctx, padLeft + 0.5, padTop + 0.5, sourceWidth - 1, sourceHeight - 1, radius);
    ctx.stroke();

    // Classic Super-8 sprocket perforations along one side
    const rail = rotation90 === 90 || rotation90 === 270 ? padLeft : padTop;
    const holeW = Math.max(4, Math.round(rail * 0.42));
    const holeH = Math.max(3, Math.round(rail * 0.3));
    const pitch = Math.max(holeW + 8, Math.round(holeW * 2.1));
    ctx.fillStyle = '#F2F1EC';
    if (rotation90 === 90 || rotation90 === 270) {
      const count = Math.max(3, Math.floor((outH - rail) / pitch));
      const startY = (outH - (count - 1) * pitch - holeW) * 0.5;
      const hx = (padLeft - holeH) * 0.5;
      for (let i = 0; i < count; i++) {
        traceRoundedRectPath(ctx, hx, startY + i * pitch, holeH, holeW, Math.max(1, holeH * 0.25));
        ctx.fill();
      }
    } else {
      const count = Math.max(3, Math.floor((outW - rail) / pitch));
      const startX = (outW - (count - 1) * pitch - holeW) * 0.5;
      const hy = (padTop - holeH) * 0.5;
      for (let i = 0; i < count; i++) {
        traceRoundedRectPath(ctx, startX + i * pitch, hy, holeW, holeH, Math.max(1, holeH * 0.25));
        ctx.fill();
      }
    }
  } else if (frame.id === 'medium-6x7') {
    // 120 medium-format rebate: deep matte charcoal rails, edge typography & subtle triangular notch
    ctx.fillStyle = '#10100F';
    ctx.fillRect(0, 0, outW, outH);

    ctx.drawImage(source as CanvasImageSource, padLeft, padTop, sourceWidth, sourceHeight);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = Math.max(1, shortEdge * 0.0014);
    ctx.strokeRect(padLeft + 0.5, padTop + 0.5, sourceWidth - 1, sourceHeight - 1);

    const railPad = rotation90 === 90 || rotation90 === 270 ? padLeft : padTop;
    const fontSize = Math.max(7, Math.round(railPad * 0.22));
    ctx.save();
    ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = 'rgba(232, 224, 206, 0.72)';
    ctx.textBaseline = 'middle';
    if (rotation90 === 90 || rotation90 === 270) {
      ctx.textAlign = 'center';
      ctx.save();
      ctx.translate(padLeft * 0.5, outH * 0.5);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText('VELUM 120 · 6x7', 0, 0);
      ctx.restore();
      ctx.save();
      ctx.translate(outW - padRight * 0.5, outH * 0.5);
      ctx.rotate(Math.PI / 2);
      ctx.fillText('06  EXP', 0, 0);
      ctx.restore();
    } else {
      ctx.textAlign = 'left';
      ctx.fillText('VELUM 120', Math.max(padLeft, railPad * 0.35), padTop * 0.5);
      ctx.textAlign = 'center';
      ctx.fillText('6x7', outW * 0.5, outH - padBottom * 0.5);
      ctx.textAlign = 'right';
      ctx.fillText('06', outW - Math.max(padRight, railPad * 0.35), padTop * 0.5);
    }
    ctx.restore();
  } else if (frame.id === 'slide') {
    // 35mm archival cardboard slide mount with soft recessed rounded aperture
    ctx.fillStyle = '#EFECE4';
    ctx.fillRect(0, 0, outW, outH);

    const cardGrad = ctx.createLinearGradient(0, 0, outW, outH);
    cardGrad.addColorStop(0, 'rgba(255, 255, 255, 0.35)');
    cardGrad.addColorStop(1, 'rgba(180, 172, 158, 0.16)');
    ctx.fillStyle = cardGrad;
    ctx.fillRect(0, 0, outW, outH);

    const radius = Math.max(4, Math.round(shortEdge * 0.022));
    ctx.save();
    traceRoundedRectPath(ctx, padLeft, padTop, sourceWidth, sourceHeight, radius);
    ctx.clip();
    ctx.drawImage(source as CanvasImageSource, padLeft, padTop, sourceWidth, sourceHeight);
    ctx.restore();

    ctx.strokeStyle = 'rgba(22, 20, 18, 0.24)';
    ctx.lineWidth = Math.max(1.2, shortEdge * 0.0022);
    traceRoundedRectPath(ctx, padLeft + 0.5, padTop + 0.5, sourceWidth - 1, sourceHeight - 1, radius);
    ctx.stroke();

    const fontSize = Math.max(7, Math.round(Math.min(padTop, padBottom) * 0.19));
    ctx.save();
    ctx.font = `500 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = 'rgba(38, 36, 32, 0.48)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('VELUM · 35MM', outW * 0.5, outH - padBottom * 0.5);
    ctx.restore();
  } else if (frame.id === 'overscan') {
    // Archival gallery matte outer sheet + crisp darkroom negative-carrier inner overscan frame
    ctx.fillStyle = '#FAF9F5';
    ctx.fillRect(0, 0, outW, outH);

    const blackBand = Math.max(3, Math.round(Math.min(padLeft, padTop) * 0.34));
    ctx.fillStyle = '#111110';
    ctx.fillRect(
      padLeft - blackBand,
      padTop - blackBand,
      sourceWidth + blackBand * 2,
      sourceHeight + blackBand * 2,
    );

    ctx.drawImage(source as CanvasImageSource, padLeft, padTop, sourceWidth, sourceHeight);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = Math.max(1, shortEdge * 0.0012);
    ctx.strokeRect(padLeft + 0.5, padTop + 0.5, sourceWidth - 1, sourceHeight - 1);
  } else if (frame.id === 'contact') {
    // Contact-sheet darkroom print border with crisp double architectural hairline
    ctx.fillStyle = '#151513';
    ctx.fillRect(0, 0, outW, outH);

    ctx.drawImage(source as CanvasImageSource, padLeft, padTop, sourceWidth, sourceHeight);

    const lineW = Math.max(1, shortEdge * 0.0015);
    const outerOffset = Math.max(3, Math.round(Math.min(padLeft, padTop) * 0.36));
    ctx.strokeStyle = 'rgba(250, 250, 248, 0.35)';
    ctx.lineWidth = lineW;
    ctx.strokeRect(
      padLeft - outerOffset,
      padTop - outerOffset,
      sourceWidth + outerOffset * 2,
      sourceHeight + outerOffset * 2,
    );
    ctx.strokeStyle = 'rgba(250, 250, 248, 0.78)';
    ctx.strokeRect(padLeft + 0.5, padTop + 0.5, sourceWidth - 1, sourceHeight - 1);
  } else if (frame.id === 'rounded') {
    ctx.fillStyle = '#F5F3EE';
    ctx.fillRect(0, 0, outW, outH);

    const radius = Math.max(4, Math.round(shortEdge * (0.028 + 0.032 * marginT)));
    ctx.save();
    traceRoundedRectPath(ctx, padLeft, padTop, sourceWidth, sourceHeight, radius);
    ctx.clip();
    ctx.drawImage(source as CanvasImageSource, padLeft, padTop, sourceWidth, sourceHeight);
    ctx.restore();

    ctx.strokeStyle = 'rgba(20, 18, 16, 0.08)';
    ctx.lineWidth = Math.max(1, shortEdge * 0.0012);
    traceRoundedRectPath(ctx, padLeft + 0.5, padTop + 0.5, sourceWidth - 1, sourceHeight - 1, radius);
    ctx.stroke();
  } else if (frame.id === 'instant') {
    // Warm matte instant-print stock
    ctx.fillStyle = '#FAF8F3';
    ctx.fillRect(0, 0, outW, outH);

    // Gentle paper tone variation gradient
    const paperGrad = ctx.createLinearGradient(0, 0, outW, outH);
    paperGrad.addColorStop(0, 'rgba(255, 255, 255, 0.25)');
    paperGrad.addColorStop(1, 'rgba(218, 210, 198, 0.18)');
    ctx.fillStyle = paperGrad;
    ctx.fillRect(0, 0, outW, outH);

    ctx.drawImage(source as CanvasImageSource, padLeft, padTop, sourceWidth, sourceHeight);

    // Recessed inner lip shadow around the emulsion window
    const shadowW = Math.max(1.5, shortEdge * 0.0025);
    ctx.strokeStyle = 'rgba(26, 22, 18, 0.16)';
    ctx.lineWidth = shadowW;
    ctx.strokeRect(padLeft, padTop, sourceWidth, sourceHeight);
  } else {
    // Clean gallery archival cotton matte
    ctx.fillStyle = '#F7F5F0';
    ctx.fillRect(0, 0, outW, outH);

    ctx.drawImage(source as CanvasImageSource, padLeft, padTop, sourceWidth, sourceHeight);

    ctx.strokeStyle = 'rgba(20, 18, 16, 0.08)';
    ctx.lineWidth = Math.max(1, shortEdge * 0.0012);
    ctx.strokeRect(padLeft + 0.5, padTop + 0.5, sourceWidth - 1, sourceHeight - 1);
  }

  return {
    canvas: outCanvas,
    width: outW,
    height: outH,
    photoX: padLeft,
    photoY: padTop,
  };
}

/**
 * Execute Stage 5 (light leaks + dust/grain textures) and Stage 6 (quartz date stamp,
 * editorial frame, and free text) onto a 2D surface.
 *
 * Light leaks, film textures, and the quartz date stamp are composited onto the
 * photo emulsion before framing so they stay authentically inside the frame aperture.
 * Free editorial text is rendered last so it can be placed over the photo or frame chin.
 */
export function applyStage5And6(
  photoCanvas: SurfaceCanvas,
  photoWidth: number,
  photoHeight: number,
  effects: EffectsEdit,
  finish: FinishEdit,
  options: StageFinishOptions = {},
): StageFinishResult {
  const createCanvas = options.createCanvas ?? createDefaultCanvas;
  const photoCtx = getContext2D(photoCanvas);

  // Stage 5: Light leak & analog texture overlays inside the photo emulsion.
  const needLightLeak = !options.skipLightLeak && effects.lightLeak.id !== null && effects.lightLeak.intensity > 0;
  const needTexture = !options.skipTexture && effects.texture.id !== null && effects.texture.intensity > 0;
  if (needLightLeak || needTexture) {
    applyStage5Overlays(photoCtx, photoWidth, photoHeight, effects, options.grainSeed, {
      skipLightLeak: options.skipLightLeak,
      skipTexture: options.skipTexture,
    });
  }

  // Stage 6a: Quartz date stamp inside the photo aperture.
  if (finish.dateStamp.enabled) {
    drawDateStamp(photoCtx, photoWidth, photoHeight, finish.dateStamp, options.capturedAt ?? null);
  }

  // Stage 6b: Editorial frame expansion (if active).
  const framed = applyFrameSurface(photoCanvas, photoWidth, photoHeight, finish.frame, createCanvas);

  // Stage 6c: Minimal editorial free text on the final framed composition.
  if (finish.text !== null && finish.text.content.trim().length > 0) {
    const finalCtx = getContext2D(framed.canvas);
    drawTextOverlay(finalCtx, framed.width, framed.height, finish.text);
  }

  return {
    canvas: framed.canvas,
    width: framed.width,
    height: framed.height,
  };
}
