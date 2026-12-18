import { packLutTo2DAtlas, type Lut2DAtlas } from '../lut/cubeParser';
import {
  getCachedTextureAsset,
  getRasterBlendModeCode,
  getSourceDimensions,
} from '../overlays/textureLoader';
import { perfMonitor } from '../perf/perfMonitor';
import type { ExportOptions, GrainSize, RgbShift, VelumEditDocument } from '../types/edit';
import {
  createDefaultCanvas,
  encodeCanvasToBlob,
  getContext2D,
  normalizeRotation90,
  renderGeometryStage,
  type CanvasFactory,
  type SurfaceCanvas,
} from './geometry';
import { applyStage5And6, hasStage6Finish } from './stageFinish';
import {
  buildStageCacheKeys,
  downsampleLut3D,
  generateTileableGrainRgba,
} from './gpuMathHelpers';
import {
  REFERENCE_LONG_EDGE_PX,
  type ImagePipelineRenderer,
  type LutPayload,
  type RenderBlobOutput,
  type RenderErrorCode,
  type RenderInput,
  type RenderMode,
  type RenderOutput,
  type RenderSource,
  type RendererCapabilities,
} from './types';

export class PipelineRenderError extends Error {
  readonly code: RenderErrorCode;

  constructor(code: RenderErrorCode, message: string) {
    super(message);
    this.name = 'PipelineRenderError';
    this.code = code;
  }
}

const VERTEX_SHADER_SOURCE = `#version 300 es
precision highp float;

out vec2 vUv;

void main() {
  vec2 pos = vec2(
    float((gl_VertexID & 1) << 2) - 1.0,
    float((gl_VertexID & 2) << 1) - 1.0
  );
  vUv = vec2(pos.x * 0.5 + 0.5, 0.5 - pos.y * 0.5);
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

const FBO_VERTEX_SHADER_SOURCE = `#version 300 es
precision highp float;

out vec2 vUv;

void main() {
  vec2 pos = vec2(
    float((gl_VertexID & 1) << 2) - 1.0,
    float((gl_VertexID & 2) << 1) - 1.0
  );
  vUv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

const BLUR_FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uTexelStep;

void main() {
  vec4 acc = texture(uInputTex, vUv) * 0.1632;
  acc += (texture(uInputTex, clamp(vUv + uTexelStep * 1.0, 0.0, 1.0))
        + texture(uInputTex, clamp(vUv - uTexelStep * 1.0, 0.0, 1.0))) * 0.1516;
  acc += (texture(uInputTex, clamp(vUv + uTexelStep * 2.0, 0.0, 1.0))
        + texture(uInputTex, clamp(vUv - uTexelStep * 2.0, 0.0, 1.0))) * 0.1220;
  acc += (texture(uInputTex, clamp(vUv + uTexelStep * 3.0, 0.0, 1.0))
        + texture(uInputTex, clamp(vUv - uTexelStep * 3.0, 0.0, 1.0))) * 0.0846;
  acc += (texture(uInputTex, clamp(vUv + uTexelStep * 4.0, 0.0, 1.0))
        + texture(uInputTex, clamp(vUv - uTexelStep * 4.0, 0.0, 1.0))) * 0.0602;
  fragColor = acc;
}
`;

const HALATION_FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uInputTex;
uniform int uMode;
uniform float uEvMult;
uniform vec2 uTexelStep;

const vec3 LUMA_WEIGHTS = vec3(0.2126, 0.7152, 0.0722);

float sampleHighlight(vec2 uv) {
  vec3 rgb = clamp(texture(uInputTex, clamp(uv, 0.0, 1.0)).rgb * uEvMult, 0.0, 1.0);
  float lum = dot(rgb, LUMA_WEIGHTS);
  return smoothstep(0.50, 0.92, lum);
}

void main() {
  float energy = 0.0;
  if (uMode == 0) {
    energy = sampleHighlight(vUv) * 0.1632;
    energy += (sampleHighlight(vUv + uTexelStep * 1.0) + sampleHighlight(vUv - uTexelStep * 1.0)) * 0.1516;
    energy += (sampleHighlight(vUv + uTexelStep * 2.0) + sampleHighlight(vUv - uTexelStep * 2.0)) * 0.1220;
    energy += (sampleHighlight(vUv + uTexelStep * 3.0) + sampleHighlight(vUv - uTexelStep * 3.0)) * 0.0846;
    energy += (sampleHighlight(vUv + uTexelStep * 4.0) + sampleHighlight(vUv - uTexelStep * 4.0)) * 0.0602;
  } else {
    energy = texture(uInputTex, vUv).r * 0.1632;
    energy += (texture(uInputTex, clamp(vUv + uTexelStep * 1.0, 0.0, 1.0)).r
             + texture(uInputTex, clamp(vUv - uTexelStep * 1.0, 0.0, 1.0)).r) * 0.1516;
    energy += (texture(uInputTex, clamp(vUv + uTexelStep * 2.0, 0.0, 1.0)).r
             + texture(uInputTex, clamp(vUv - uTexelStep * 2.0, 0.0, 1.0)).r) * 0.1220;
    energy += (texture(uInputTex, clamp(vUv + uTexelStep * 3.0, 0.0, 1.0)).r
             + texture(uInputTex, clamp(vUv - uTexelStep * 3.0, 0.0, 1.0)).r) * 0.0846;
    energy += (texture(uInputTex, clamp(vUv + uTexelStep * 4.0, 0.0, 1.0)).r
             + texture(uInputTex, clamp(vUv - uTexelStep * 4.0, 0.0, 1.0)).r) * 0.0602;
  }
  fragColor = vec4(energy, energy, energy, 1.0);
}
`;

const FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSourceTex;
uniform sampler2D uLutAtlasTex;
uniform sampler2D uGrainTex;
uniform sampler2D uOpticalTex;
uniform sampler2D uHalationTex;
uniform sampler2D uLightLeakTex;
uniform sampler2D uTextureOverlayTex;

uniform vec2 uResolution;
uniform vec2 uFullResolution;
uniform vec2 uTileOffset;
uniform float uScaleFactor;
uniform int uBypassEdits;

// Position of a tile-local uv inside the full image (identity when not tiling).
vec2 toGlobalUv(vec2 uv) {
  return (uTileOffset + uv * uResolution) / uFullResolution;
}

// Stage 2: 3D LUT via 2D tile atlas
uniform int uHasLut;
uniform float uFilterIntensity;
uniform float uLutSize;
uniform float uLutCols;
uniform vec2 uLutAtlasSize;
uniform vec3 uLutDomainMin;
uniform vec3 uLutDomainMax;

// Stage 3: Tonal & color adjustments
uniform float uExposure;
uniform float uContrast;
uniform float uHighlights;
uniform float uShadows;
uniform float uTemperature;
uniform float uTint;
uniform float uSaturation;
uniform float uSharpen;
uniform float uVignette;

// Optional H3 color balance extension
uniform int uHasColorBalance;
uniform vec3 uCbShadows;
uniform vec3 uCbMidtones;
uniform vec3 uCbHighlights;

// Stage 4: Optical & analog film effects
uniform float uAberration;
uniform float uHalationAmount;
uniform float uMistAmount;
uniform float uFadeAmount;
uniform float uGrainAmount;
uniform float uGrainTexelBase;
uniform int uGrainColor;
uniform float uGrainSeed;

// Stage 5: GPU raster overlays (Light Leaks & Analog Textures)
uniform int uHasLightLeak;
uniform float uLightLeakAlpha;
uniform int uLightLeakRot90;
uniform vec2 uLightLeakSrcSize;
uniform int uLightLeakBlend;

uniform int uHasTextureOverlay;
uniform float uTextureOverlayAlpha;
uniform int uTextureOverlayRot90;
uniform vec2 uTextureOverlaySrcSize;
uniform int uTextureOverlayBlend;

const vec3 LUMA_WEIGHTS = vec3(0.2126, 0.7152, 0.0722);

vec2 computeRotatedCoverUv(vec2 uv, vec2 targetSize, vec2 srcSize, int rot90) {
  vec2 rotUv = uv;
  vec2 rotTarget = targetSize;
  if (rot90 == 90) {
    rotUv = vec2(uv.y, 1.0 - uv.x);
    rotTarget = targetSize.yx;
  } else if (rot90 == 180) {
    rotUv = vec2(1.0 - uv.x, 1.0 - uv.y);
  } else if (rot90 == 270) {
    rotUv = vec2(1.0 - uv.y, uv.x);
    rotTarget = targetSize.yx;
  }

  float scale = max(rotTarget.x / max(srcSize.x, 1.0), rotTarget.y / max(srcSize.y, 1.0));
  vec2 drawnSize = srcSize * scale;
  vec2 srcUv = (rotUv - 0.5) * (rotTarget / max(drawnSize, vec2(1.0))) + 0.5;
  return clamp(srcUv, vec2(0.0), vec2(1.0));
}

float softLightCh(float cb, float cs) {
  if (cs <= 0.5) {
    return cb - (1.0 - 2.0 * cs) * cb * (1.0 - cb);
  }
  float d = (cb <= 0.25) ? (((16.0 * cb - 12.0) * cb + 4.0) * cb) : sqrt(cb);
  return cb + (2.0 * cs - 1.0) * (d - cb);
}

float overlayCh(float cb, float cs) {
  return (cb < 0.5) ? (2.0 * cb * cs) : (1.0 - 2.0 * (1.0 - cb) * (1.0 - cs));
}

vec3 blendRasterColor(vec3 cb, vec3 cs, int modeCode) {
  if (modeCode == 2) {
    return vec3(
      overlayCh(cb.r, cs.r),
      overlayCh(cb.g, cs.g),
      overlayCh(cb.b, cs.b)
    );
  }
  if (modeCode == 3) {
    return vec3(
      softLightCh(cb.r, cs.r),
      softLightCh(cb.g, cs.g),
      softLightCh(cb.b, cs.b)
    );
  }
  // modeCode == 1: screen
  return 1.0 - (1.0 - cb) * (1.0 - cs);
}

vec3 sampleLutAtlas(vec3 color) {
  vec3 span = max(uLutDomainMax - uLutDomainMin, vec3(1e-5));
  vec3 norm = clamp((color - uLutDomainMin) / span, 0.0, 1.0);

  float maxSlice = uLutSize - 1.0;
  float bScaled = norm.b * maxSlice;
  float slice0 = floor(bScaled);
  float slice1 = min(slice0 + 1.0, maxSlice);
  float bFrac = bScaled - slice0;

  float col0 = mod(slice0, uLutCols);
  float row0 = floor(slice0 / uLutCols);
  float col1 = mod(slice1, uLutCols);
  float row1 = floor(slice1 / uLutCols);

  float rPix = 0.5 + norm.r * maxSlice;
  float gPix = 0.5 + norm.g * maxSlice;

  vec2 uv0 = vec2(col0 * uLutSize + rPix, row0 * uLutSize + gPix) / uLutAtlasSize;
  vec2 uv1 = vec2(col1 * uLutSize + rPix, row1 * uLutSize + gPix) / uLutAtlasSize;

  vec3 c0 = texture(uLutAtlasTex, uv0).rgb;
  vec3 c1 = texture(uLutAtlasTex, uv1).rgb;
  return mix(c0, c1, bFrac);
}

vec4 sampleAberrated(vec2 uv) {
  vec4 center = texture(uOpticalTex, clamp(uv, vec2(0.0), vec2(1.0)));
  if (uAberration <= 0.001) {
    return center;
  }

  vec2 fromCenter = toGlobalUv(uv) - vec2(0.5);
  float dist = length(fromCenter);
  if (dist <= 1e-5) {
    return center;
  }

  float shiftPx = (uAberration / 100.0) * 18.0 * uScaleFactor * dist;
  vec2 offset = (fromCenter / dist) * (shiftPx / uResolution);

  float r = texture(uOpticalTex, clamp(uv + offset, vec2(0.0), vec2(1.0))).r;
  float b = texture(uOpticalTex, clamp(uv - offset, vec2(0.0), vec2(1.0))).b;
  return vec4(r, center.g, b, center.a);
}

vec3 applyLutAndTone(vec3 rgb) {
  vec3 color = rgb;

  // Stage 2: 3D LUT with linear intensity blend
  if (uHasLut == 1 && uFilterIntensity > 0.0001) {
    vec3 graded = sampleLutAtlas(color);
    color = mix(color, graded, clamp(uFilterIntensity, 0.0, 1.0));
  }

  // Stage 3a: Exposure (-2.4..+2.4 stops)
  if (abs(uExposure) > 0.001) {
    float ev = (uExposure / 100.0) * 2.4;
    color = clamp(color * pow(2.0, ev), 0.0, 1.0);
  }

  // Stage 3b: Contrast around 0.5 midpoint
  if (abs(uContrast) > 0.001) {
    float c = uContrast / 100.0;
    float factor = c >= 0.0 ? (1.0 + c * 1.35) : (1.0 + c * 0.75);
    color = clamp((color - 0.5) * factor + 0.5, 0.0, 1.0);
  }

  // Stage 3c: Highlights & Shadows luminance-masked recovery/lift
  if (abs(uHighlights) > 0.001 || abs(uShadows) > 0.001) {
    float lum = dot(color, LUMA_WEIGHTS);
    float shadowMask = pow(1.0 - clamp(lum, 0.0, 1.0), 1.85);
    float highlightMask = pow(clamp(lum, 0.0, 1.0), 1.85);
    float delta = (uShadows / 100.0) * 0.68 * shadowMask
                + (uHighlights / 100.0) * 0.68 * highlightMask;
    color = clamp(color + vec3(delta), 0.0, 1.0);
  }

  // Stage 3d: Temperature & Tint
  if (abs(uTemperature) > 0.001 || abs(uTint) > 0.001) {
    float temp = uTemperature / 100.0;
    float tnt = uTint / 100.0;
    color.r += temp * 0.26 + tnt * 0.14;
    color.g += temp * 0.03 - tnt * 0.20;
    color.b += -temp * 0.28 + tnt * 0.14;
    color = clamp(color, 0.0, 1.0);
  }

  // Stage 3e: Saturation (Rec.709 luminance preserve)
  if (abs(uSaturation) > 0.001) {
    float s = uSaturation / 100.0;
    float sat = s >= 0.0 ? (1.0 + s * 1.25) : max(0.0, 1.0 + s);
    float lum = dot(color, LUMA_WEIGHTS);
    color = clamp(mix(vec3(lum), color, sat), 0.0, 1.0);
  }

  // Stage 3f: Optional H3 color balance
  if (uHasColorBalance == 1) {
    float lum = dot(color, LUMA_WEIGHTS);
    float wShad = 1.0 - smoothstep(0.0, 0.55, lum);
    float wHigh = smoothstep(0.45, 1.0, lum);
    float wMid = clamp(1.0 - abs(lum - 0.5) * 2.0, 0.0, 1.0);
    vec3 shift = (uCbShadows * wShad + uCbMidtones * wMid + uCbHighlights * wHigh) * 0.25;
    color = clamp(color + shift, 0.0, 1.0);
  }

  return color;
}

void main() {
  if (uBypassEdits == 1) {
    fragColor = texture(uSourceTex, vUv);
    return;
  }

  vec4 sampled = sampleAberrated(vUv);
  vec3 color = sampled.rgb;

  // Stage 3g: 5-tap Unsharp Mask sharpening scaled by resolution
  if (uSharpen > 0.001) {
    vec2 stepUv = (1.25 * uScaleFactor) / uResolution;
    vec3 n = texture(uSourceTex, clamp(vUv + vec2(0.0, -stepUv.y), vec2(0.0), vec2(1.0))).rgb;
    vec3 s = texture(uSourceTex, clamp(vUv + vec2(0.0,  stepUv.y), vec2(0.0), vec2(1.0))).rgb;
    vec3 e = texture(uSourceTex, clamp(vUv + vec2( stepUv.x, 0.0), vec2(0.0), vec2(1.0))).rgb;
    vec3 w = texture(uSourceTex, clamp(vUv + vec2(-stepUv.x, 0.0), vec2(0.0), vec2(1.0))).rgb;
    vec3 blurCross = (n + s + e + w) * 0.25;
    float strength = (uSharpen / 100.0) * 1.9;
    color = clamp(color + (color - blurCross) * strength, 0.0, 1.0);
  }

  // Stage 2 (3D LUT) + Stage 3 (Tonal & color adjustments)
  color = applyLutAndTone(color);

  // Stage 4: Warm film halation glow from cached 1/4-res downsample pyramid
  if (uHalationAmount > 0.001) {
    float hEnergy = texture(uHalationTex, vUv).r * clamp(uHalationAmount / 100.0, 0.0, 1.0) * 1.45;
    vec3 glow = vec3(1.0, 0.24, 0.05) * hEnergy;
    color = clamp(color + glow * (1.0 - color * 0.28), 0.0, 1.0);
  }

  // Stage 4b: Pro-Mist neutral optical highlight diffusion (reuses 1/4-res scatter FBO)
  if (uMistAmount > 0.001) {
    float mStrength = clamp(uMistAmount / 100.0, 0.0, 1.0);
    float mEnergy = texture(uHalationTex, vUv).r * mStrength * 0.72;
    vec3 mistGlow = vec3(1.0, 0.985, 0.955) * mEnergy;
    color = clamp(color + mistGlow * (1.0 - color * 0.42), 0.0, 1.0);
    color = mix(color, color * 0.96 + vec3(0.025), mStrength * 0.28);
  }

  // Stage 4c: Analog print matte black-point fade
  if (uFadeAmount > 0.001) {
    float toe = clamp(uFadeAmount / 100.0, 0.0, 1.0) * 0.22;
    color = clamp(color * (1.0 - toe) + vec3(toe), 0.0, 1.0);
  }

  // Stage 3h: Radial editorial vignette
  if (abs(uVignette) > 0.001) {
    vec2 d = (toGlobalUv(vUv) - vec2(0.5)) * 2.0;
    float r2 = dot(d, d);
    float falloff = smoothstep(0.28, 1.85, r2);
    float vig = uVignette / 100.0;
    if (vig < 0.0) {
      color *= 1.0 - (-vig) * 0.92 * falloff;
    } else {
      color = mix(color, vec3(1.0), vig * 0.78 * falloff);
    }
  }

  // Stage 4: Resolution-invariant film grain via precomputed tileable texture
  if (uGrainAmount > 0.001) {
    float grainPx = max(0.5, uGrainTexelBase * uScaleFactor);
    vec2 grainCoord = floor((uTileOffset + vUv * uResolution) / grainPx);
    vec2 grainUv = (grainCoord + vec2(uGrainSeed * 17.31, uGrainSeed * 41.17)) / 256.0;
    vec4 gSample = (texture(uGrainTex, grainUv) - 0.5) * 2.0;

    float lum = dot(color, LUMA_WEIGHTS);
    float midWeight = 0.45 + 0.55 * (1.0 - abs(2.0 * lum - 1.0));
    float amp = (uGrainAmount / 100.0) * 0.44 * midWeight;

    if (uGrainColor == 1) {
      vec3 dyeNoise = vec3(
        gSample.r * 0.7 + gSample.g * 0.3,
        gSample.r * 0.7 + gSample.b * 0.3,
        gSample.r * 0.7 + gSample.a * 0.3
      );
      color = clamp(color + dyeNoise * amp, 0.0, 1.0);
    } else {
      color = clamp(color + vec3(gSample.r * amp), 0.0, 1.0);
    }
  }

  // Stage 5: Light leak & analog texture overlays composited directly on GPU
  if (uHasLightLeak == 1 && uLightLeakAlpha > 0.0001) {
    vec2 leakUv = computeRotatedCoverUv(vUv, uResolution, uLightLeakSrcSize, uLightLeakRot90);
    vec4 leakSample = texture(uLightLeakTex, leakUv);
    float effAlpha = clamp(uLightLeakAlpha, 0.0, 1.0) * leakSample.a;
    vec3 blended = blendRasterColor(color, leakSample.rgb, uLightLeakBlend);
    color = clamp(mix(color, blended, effAlpha), 0.0, 1.0);
  }

  if (uHasTextureOverlay == 1 && uTextureOverlayAlpha > 0.0001) {
    vec2 texUv = computeRotatedCoverUv(
      vUv,
      uResolution,
      uTextureOverlaySrcSize,
      uTextureOverlayRot90
    );
    vec4 texSample = texture(uTextureOverlayTex, texUv);
    float effAlpha = clamp(uTextureOverlayAlpha, 0.0, 1.0) * texSample.a;
    vec3 blended = blendRasterColor(color, texSample.rgb, uTextureOverlayBlend);
    color = clamp(mix(color, blended, effAlpha), 0.0, 1.0);
  }

  fragColor = vec4(clamp(color, 0.0, 1.0), sampled.a);
}
`;

interface UniformLocations {
  uSourceTex: WebGLUniformLocation | null;
  uLutAtlasTex: WebGLUniformLocation | null;
  uGrainTex: WebGLUniformLocation | null;
  uOpticalTex: WebGLUniformLocation | null;
  uHalationTex: WebGLUniformLocation | null;
  uResolution: WebGLUniformLocation | null;
  uFullResolution: WebGLUniformLocation | null;
  uTileOffset: WebGLUniformLocation | null;
  uScaleFactor: WebGLUniformLocation | null;
  uBypassEdits: WebGLUniformLocation | null;
  uHasLut: WebGLUniformLocation | null;
  uFilterIntensity: WebGLUniformLocation | null;
  uLutSize: WebGLUniformLocation | null;
  uLutCols: WebGLUniformLocation | null;
  uLutAtlasSize: WebGLUniformLocation | null;
  uLutDomainMin: WebGLUniformLocation | null;
  uLutDomainMax: WebGLUniformLocation | null;
  uExposure: WebGLUniformLocation | null;
  uContrast: WebGLUniformLocation | null;
  uHighlights: WebGLUniformLocation | null;
  uShadows: WebGLUniformLocation | null;
  uTemperature: WebGLUniformLocation | null;
  uTint: WebGLUniformLocation | null;
  uSaturation: WebGLUniformLocation | null;
  uSharpen: WebGLUniformLocation | null;
  uVignette: WebGLUniformLocation | null;
  uHasColorBalance: WebGLUniformLocation | null;
  uCbShadows: WebGLUniformLocation | null;
  uCbMidtones: WebGLUniformLocation | null;
  uCbHighlights: WebGLUniformLocation | null;
  uAberration: WebGLUniformLocation | null;
  uHalationAmount: WebGLUniformLocation | null;
  uMistAmount: WebGLUniformLocation | null;
  uFadeAmount: WebGLUniformLocation | null;
  uGrainAmount: WebGLUniformLocation | null;
  uGrainTexelBase: WebGLUniformLocation | null;
  uGrainColor: WebGLUniformLocation | null;
  uGrainSeed: WebGLUniformLocation | null;
  uLightLeakTex: WebGLUniformLocation | null;
  uHasLightLeak: WebGLUniformLocation | null;
  uLightLeakAlpha: WebGLUniformLocation | null;
  uLightLeakRot90: WebGLUniformLocation | null;
  uLightLeakSrcSize: WebGLUniformLocation | null;
  uLightLeakBlend: WebGLUniformLocation | null;
  uTextureOverlayTex: WebGLUniformLocation | null;
  uHasTextureOverlay: WebGLUniformLocation | null;
  uTextureOverlayAlpha: WebGLUniformLocation | null;
  uTextureOverlayRot90: WebGLUniformLocation | null;
  uTextureOverlaySrcSize: WebGLUniformLocation | null;
  uTextureOverlayBlend: WebGLUniformLocation | null;
}

interface CachedOverlayState {
  id: string;
  assetRef: CanvasImageSource;
  width: number;
  height: number;
}

interface BlurUniformLocations {
  uInputTex: WebGLUniformLocation | null;
  uTexelStep: WebGLUniformLocation | null;
}

interface HalationUniformLocations {
  uInputTex: WebGLUniformLocation | null;
  uMode: WebGLUniformLocation | null;
  uEvMult: WebGLUniformLocation | null;
  uTexelStep: WebGLUniformLocation | null;
}

interface CachedLutState {
  id: string;
  sourceSize: number;
  effectiveSize: number;
  dataRef: Float32Array;
  atlas: Lut2DAtlas;
}

interface FboTarget {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  width: number;
  height: number;
}

const renderSourceIds = new WeakMap<RenderSource, number>();
let nextRenderSourceId = 1;

function getRenderSourceId(source: RenderSource): number {
  let id = renderSourceIds.get(source);
  if (!id) {
    id = nextRenderSourceId++;
    renderSourceIds.set(source, id);
  }
  return id;
}

function buildGeometryCacheKey(input: RenderInput): string {
  const srcId = getRenderSourceId(input.source);
  const g = input.edit.geometry;
  return [
    srcId,
    `${input.sourceWidth}x${input.sourceHeight}`,
    input.maxDimension ?? 0,
    `${g.crop.x.toFixed(5)},${g.crop.y.toFixed(5)},${g.crop.w.toFixed(5)},${g.crop.h.toFixed(5)}`,
    g.rotation90,
    g.straighten.toFixed(3),
    g.flipH ? 1 : 0,
    g.flipV ? 1 : 0,
  ].join('|');
}

function hashSeedString(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 100.0;
}

function normalizeShift(shift?: RgbShift): [number, number, number] {
  if (!shift) return [0, 0, 0];
  return [shift.r / 100, shift.g / 100, shift.b / 100];
}

function hasActiveColorBalance(edit: VelumEditDocument): boolean {
  const cb = edit.adjust.extensions?.colorBalance;
  if (!cb) return false;
  const check = (s?: RgbShift): boolean =>
    Boolean(s && (Math.abs(s.r) > 0.001 || Math.abs(s.g) > 0.001 || Math.abs(s.b) > 0.001));
  return check(cb.shadows) || check(cb.midtones) || check(cb.highlights);
}

function grainSizeToBaseTexels(size: GrainSize): number {
  switch (size) {
    case 'fine':
      return 1.05;
    case 'coarse':
      return 3.0;
    case 'medium':
    default:
      return 1.85;
  }
}

function createGlSurface(width: number, height: number): SurfaceCanvas {
  // Prefer HTMLCanvasElement on main thread so iOS Safari reliably composites WebGL2 via drawImage.
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(width, height);
  }
  throw new PipelineRenderError('UNKNOWN', 'No canvas surface available for WebGL2.');
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) {
    throw new PipelineRenderError('UNKNOWN', 'Failed to allocate WebGL2 shader object.');
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? 'Unknown shader compile error';
    gl.deleteShader(shader);
    throw new PipelineRenderError('UNKNOWN', `WebGL2 shader compile failed: ${log}`);
  }
  return shader;
}

function linkProgram(
  gl: WebGL2RenderingContext,
  vertexSource: string,
  fragmentSource: string,
): WebGLProgram {
  const vert = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const frag = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vert);
    gl.deleteShader(frag);
    throw new PipelineRenderError('UNKNOWN', 'Failed to allocate WebGL2 program.');
  }

  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);

  gl.deleteShader(vert);
  gl.deleteShader(frag);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? 'Unknown program link error';
    gl.deleteProgram(program);
    throw new PipelineRenderError('UNKNOWN', `WebGL2 program link failed: ${log}`);
  }

  return program;
}

/**
 * Hardware-accelerated WebGL2 implementation of Velum's image pipeline.
 *
 * Uses an internal WebGL2 surface for Stages 2–4 so any caller-provided output
 * `<canvas>` remains 2D-capable for Stages 5–6 overlays/frames and seamless
 * fallback to `Canvas2DPipelineRenderer`.
 */
export class WebGL2PipelineRenderer implements ImagePipelineRenderer {
  readonly backend = 'webgl2' as const;
  readonly capabilities: RendererCapabilities;

  private readonly outputCanvas?: SurfaceCanvas;
  private readonly createCanvas: CanvasFactory;
  private readonly glCanvas: SurfaceCanvas;
  private readonly gl: WebGL2RenderingContext;
  private program!: WebGLProgram;
  private blurProgram!: WebGLProgram;
  private halationProgram!: WebGLProgram;
  private vao: WebGLVertexArrayObject | null = null;
  private sourceTexture!: WebGLTexture;
  private lutTexture!: WebGLTexture;
  private grainTexture!: WebGLTexture;
  private lightLeakTexture!: WebGLTexture;
  private surfaceOverlayTexture!: WebGLTexture;
  private blurTargetA!: FboTarget;
  private blurTargetB!: FboTarget;
  private halationTargetA!: FboTarget;
  private halationTargetB!: FboTarget;
  private uniforms!: UniformLocations;
  private blurUniforms!: BlurUniformLocations;
  private halationUniforms!: HalationUniformLocations;

  private cachedLut: CachedLutState | null = null;
  private cachedLightLeak: CachedOverlayState | null = null;
  private cachedSurfaceOverlay: CachedOverlayState | null = null;
  private cachedStage1Canvas: SurfaceCanvas | null = null;
  private cachedStage1Width = 0;
  private cachedStage1Height = 0;
  private cachedGeometryKey: string | null = null;
  private tileSerial = 0;
  private cachedSourceTexKey: string | null = null;
  private cachedBlurKey: string | null = null;
  private cachedHalationKey: string | null = null;
  private stageCompCanvas: SurfaceCanvas | null = null;
  private onContextRestoredCallback: (() => void) | null = null;
  private contextLost = false;
  private disposed = false;

  private readonly handleContextLost = (event: Event): void => {
    event.preventDefault();
    this.contextLost = true;
    this.cachedGeometryKey = null;
    this.cachedSourceTexKey = null;
    this.cachedBlurKey = null;
    this.cachedHalationKey = null;
    this.cachedLut = null;
    this.cachedLightLeak = null;
    this.cachedSurfaceOverlay = null;
  };

  private readonly handleContextRestored = (): void => {
    this.contextLost = false;
    this.cachedGeometryKey = null;
    this.cachedSourceTexKey = null;
    this.cachedBlurKey = null;
    this.cachedHalationKey = null;
    this.cachedLut = null;
    this.cachedLightLeak = null;
    this.cachedSurfaceOverlay = null;
    try {
      this.initGpuResources();
      this.onContextRestoredCallback?.();
    } catch {
      this.contextLost = true;
    }
  };

  constructor(outputCanvas?: SurfaceCanvas, createCanvas: CanvasFactory = createDefaultCanvas) {
    this.outputCanvas = outputCanvas;
    this.createCanvas = createCanvas;
    this.glCanvas = createGlSurface(2, 2);

    const context = this.glCanvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    }) as WebGL2RenderingContext | null;

    if (!context) {
      throw new PipelineRenderError('UNKNOWN', 'WebGL2 context is unavailable on this device.');
    }

    this.gl = context;

    if ('addEventListener' in this.glCanvas && typeof this.glCanvas.addEventListener === 'function') {
      this.glCanvas.addEventListener('webglcontextlost', this.handleContextLost);
      this.glCanvas.addEventListener('webglcontextrestored', this.handleContextRestored);
    }

    const maxTextureSize = Number(this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE)) || 4096;
    perfMonitor.recordWebGLContextDelta(1);
    this.capabilities = {
      backend: 'webgl2',
      maxTextureSize,
      supportsTexture3D: true,
      supportsOffscreenCanvas: typeof OffscreenCanvas !== 'undefined',
    };

    this.initGpuResources();
  }

  setOnContextRestored(cb: (() => void) | null): void {
    this.onContextRestoredCallback = cb;
  }

  private initGpuResources(): void {
    this.program = linkProgram(this.gl, VERTEX_SHADER_SOURCE, FRAGMENT_SHADER_SOURCE);
    this.blurProgram = linkProgram(this.gl, FBO_VERTEX_SHADER_SOURCE, BLUR_FRAGMENT_SHADER_SOURCE);
    this.halationProgram = linkProgram(
      this.gl,
      FBO_VERTEX_SHADER_SOURCE,
      HALATION_FRAGMENT_SHADER_SOURCE,
    );
    this.vao = this.gl.createVertexArray();

    const srcTex = this.gl.createTexture();
    const lutTex = this.gl.createTexture();
    const grainTex = this.gl.createTexture();
    const leakTex = this.gl.createTexture();
    const overlayTex = this.gl.createTexture();
    if (!srcTex || !lutTex || !grainTex || !leakTex || !overlayTex) {
      this.dispose();
      throw new PipelineRenderError('UNKNOWN', 'Failed to allocate WebGL2 textures.');
    }
    this.sourceTexture = srcTex;
    this.lutTexture = lutTex;
    this.grainTexture = grainTex;
    this.lightLeakTexture = leakTex;
    this.surfaceOverlayTexture = overlayTex;

    this.configureTexture(this.sourceTexture);
    this.configureTexture(this.lutTexture);
    this.configureTexture(this.lightLeakTexture);
    this.configureTexture(this.surfaceOverlayTexture);

    // Precompute 256x256 tileable Gaussian film grain tile once (1 fetch/pixel in main shader).
    this.gl.bindTexture(this.gl.TEXTURE_2D, this.grainTexture);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_S, this.gl.REPEAT);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_T, this.gl.REPEAT);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MIN_FILTER, this.gl.NEAREST);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.NEAREST);
    this.gl.pixelStorei(this.gl.UNPACK_ALIGNMENT, 1);
    this.gl.pixelStorei(this.gl.UNPACK_FLIP_Y_WEBGL, 0);
    this.gl.texImage2D(
      this.gl.TEXTURE_2D,
      0,
      this.gl.RGBA,
      256,
      256,
      0,
      this.gl.RGBA,
      this.gl.UNSIGNED_BYTE,
      generateTileableGrainRgba(256),
    );

    // Seed 1x1 neutral placeholder textures so every sampler2D binding is complete.
    const emptyPixel = new Uint8Array([0, 0, 0, 255]);
    for (const tex of [this.lutTexture, this.lightLeakTexture, this.surfaceOverlayTexture]) {
      this.gl.bindTexture(this.gl.TEXTURE_2D, tex);
      this.gl.texImage2D(
        this.gl.TEXTURE_2D,
        0,
        this.gl.RGBA,
        1,
        1,
        0,
        this.gl.RGBA,
        this.gl.UNSIGNED_BYTE,
        emptyPixel,
      );
    }

    this.blurTargetA = this.createFboTarget();
    this.blurTargetB = this.createFboTarget();
    this.halationTargetA = this.createFboTarget();
    this.halationTargetB = this.createFboTarget();

    this.uniforms = {
      uSourceTex: this.gl.getUniformLocation(this.program, 'uSourceTex'),
      uLutAtlasTex: this.gl.getUniformLocation(this.program, 'uLutAtlasTex'),
      uGrainTex: this.gl.getUniformLocation(this.program, 'uGrainTex'),
      uOpticalTex: this.gl.getUniformLocation(this.program, 'uOpticalTex'),
      uHalationTex: this.gl.getUniformLocation(this.program, 'uHalationTex'),
      uResolution: this.gl.getUniformLocation(this.program, 'uResolution'),
      uFullResolution: this.gl.getUniformLocation(this.program, 'uFullResolution'),
      uTileOffset: this.gl.getUniformLocation(this.program, 'uTileOffset'),
      uScaleFactor: this.gl.getUniformLocation(this.program, 'uScaleFactor'),
      uBypassEdits: this.gl.getUniformLocation(this.program, 'uBypassEdits'),
      uHasLut: this.gl.getUniformLocation(this.program, 'uHasLut'),
      uFilterIntensity: this.gl.getUniformLocation(this.program, 'uFilterIntensity'),
      uLutSize: this.gl.getUniformLocation(this.program, 'uLutSize'),
      uLutCols: this.gl.getUniformLocation(this.program, 'uLutCols'),
      uLutAtlasSize: this.gl.getUniformLocation(this.program, 'uLutAtlasSize'),
      uLutDomainMin: this.gl.getUniformLocation(this.program, 'uLutDomainMin'),
      uLutDomainMax: this.gl.getUniformLocation(this.program, 'uLutDomainMax'),
      uExposure: this.gl.getUniformLocation(this.program, 'uExposure'),
      uContrast: this.gl.getUniformLocation(this.program, 'uContrast'),
      uHighlights: this.gl.getUniformLocation(this.program, 'uHighlights'),
      uShadows: this.gl.getUniformLocation(this.program, 'uShadows'),
      uTemperature: this.gl.getUniformLocation(this.program, 'uTemperature'),
      uTint: this.gl.getUniformLocation(this.program, 'uTint'),
      uSaturation: this.gl.getUniformLocation(this.program, 'uSaturation'),
      uSharpen: this.gl.getUniformLocation(this.program, 'uSharpen'),
      uVignette: this.gl.getUniformLocation(this.program, 'uVignette'),
      uHasColorBalance: this.gl.getUniformLocation(this.program, 'uHasColorBalance'),
      uCbShadows: this.gl.getUniformLocation(this.program, 'uCbShadows'),
      uCbMidtones: this.gl.getUniformLocation(this.program, 'uCbMidtones'),
      uCbHighlights: this.gl.getUniformLocation(this.program, 'uCbHighlights'),
      uAberration: this.gl.getUniformLocation(this.program, 'uAberration'),
      uHalationAmount: this.gl.getUniformLocation(this.program, 'uHalationAmount'),
      uMistAmount: this.gl.getUniformLocation(this.program, 'uMistAmount'),
      uFadeAmount: this.gl.getUniformLocation(this.program, 'uFadeAmount'),
      uGrainAmount: this.gl.getUniformLocation(this.program, 'uGrainAmount'),
      uGrainTexelBase: this.gl.getUniformLocation(this.program, 'uGrainTexelBase'),
      uGrainColor: this.gl.getUniformLocation(this.program, 'uGrainColor'),
      uGrainSeed: this.gl.getUniformLocation(this.program, 'uGrainSeed'),
      uLightLeakTex: this.gl.getUniformLocation(this.program, 'uLightLeakTex'),
      uHasLightLeak: this.gl.getUniformLocation(this.program, 'uHasLightLeak'),
      uLightLeakAlpha: this.gl.getUniformLocation(this.program, 'uLightLeakAlpha'),
      uLightLeakRot90: this.gl.getUniformLocation(this.program, 'uLightLeakRot90'),
      uLightLeakSrcSize: this.gl.getUniformLocation(this.program, 'uLightLeakSrcSize'),
      uLightLeakBlend: this.gl.getUniformLocation(this.program, 'uLightLeakBlend'),
      uTextureOverlayTex: this.gl.getUniformLocation(this.program, 'uTextureOverlayTex'),
      uHasTextureOverlay: this.gl.getUniformLocation(this.program, 'uHasTextureOverlay'),
      uTextureOverlayAlpha: this.gl.getUniformLocation(this.program, 'uTextureOverlayAlpha'),
      uTextureOverlayRot90: this.gl.getUniformLocation(this.program, 'uTextureOverlayRot90'),
      uTextureOverlaySrcSize: this.gl.getUniformLocation(this.program, 'uTextureOverlaySrcSize'),
      uTextureOverlayBlend: this.gl.getUniformLocation(this.program, 'uTextureOverlayBlend'),
    };

    this.blurUniforms = {
      uInputTex: this.gl.getUniformLocation(this.blurProgram, 'uInputTex'),
      uTexelStep: this.gl.getUniformLocation(this.blurProgram, 'uTexelStep'),
    };

    this.halationUniforms = {
      uInputTex: this.gl.getUniformLocation(this.halationProgram, 'uInputTex'),
      uMode: this.gl.getUniformLocation(this.halationProgram, 'uMode'),
      uEvMult: this.gl.getUniformLocation(this.halationProgram, 'uEvMult'),
      uTexelStep: this.gl.getUniformLocation(this.halationProgram, 'uTexelStep'),
    };
  }

  private createFboTarget(): FboTarget {
    const gl = this.gl;
    const tex = gl.createTexture();
    const fbo = gl.createFramebuffer();
    if (!tex || !fbo) {
      throw new PipelineRenderError('UNKNOWN', 'Failed to allocate WebGL2 FBO target.');
    }
    this.configureTexture(tex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([0, 0, 0, 255]),
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, width: 1, height: 1 };
  }

  private resizeFboTarget(target: FboTarget, width: number, height: number): void {
    const safeW = Math.max(1, Math.round(width));
    const safeH = Math.max(1, Math.round(height));
    if (target.width === safeW && target.height === safeH) {
      return;
    }
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, target.tex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      safeW,
      safeH,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
    target.width = safeW;
    target.height = safeH;
  }

  private deleteFboTarget(target: FboTarget): void {
    this.gl.deleteFramebuffer(target.fbo);
    this.gl.deleteTexture(target.tex);
  }

  private configureTexture(texture: WebGLTexture): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }

  private ensureLutUploaded(lut: LutPayload, mode: RenderMode): Lut2DAtlas {
    const effectiveSize = mode === 'preview' && lut.size > 33 ? 33 : lut.size;
    if (
      this.cachedLut &&
      this.cachedLut.id === lut.id &&
      this.cachedLut.sourceSize === lut.size &&
      this.cachedLut.effectiveSize === effectiveSize &&
      this.cachedLut.dataRef === lut.data
    ) {
      return this.cachedLut.atlas;
    }

    const effectiveLut = effectiveSize < lut.size ? downsampleLut3D(lut, effectiveSize) : lut;
    const atlas = packLutTo2DAtlas({
      title: effectiveLut.id,
      size: effectiveLut.size,
      domainMin: effectiveLut.domainMin,
      domainMax: effectiveLut.domainMax,
      data: effectiveLut.data,
    });

    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.lutTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      atlas.width,
      atlas.height,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      atlas.pixels,
    );

    this.cachedLut = {
      id: lut.id,
      sourceSize: lut.size,
      effectiveSize,
      dataRef: lut.data,
      atlas,
    };

    return atlas;
  }

  private ensureOverlayTextureUploaded(
    unitIndex: number,
    glTexture: WebGLTexture,
    id: string,
    asset: CanvasImageSource,
    cache: CachedOverlayState | null,
  ): CachedOverlayState {
    if (cache && cache.id === id && cache.assetRef === asset) {
      this.gl.activeTexture(this.gl.TEXTURE0 + unitIndex);
      this.gl.bindTexture(this.gl.TEXTURE_2D, glTexture);
      return cache;
    }

    const { width, height } = getSourceDimensions(asset);
    this.gl.activeTexture(this.gl.TEXTURE0 + unitIndex);
    this.gl.bindTexture(this.gl.TEXTURE_2D, glTexture);
    this.gl.pixelStorei(this.gl.UNPACK_ALIGNMENT, 4);
    this.gl.pixelStorei(this.gl.UNPACK_FLIP_Y_WEBGL, 0);
    this.gl.texImage2D(
      this.gl.TEXTURE_2D,
      0,
      this.gl.RGBA,
      this.gl.RGBA,
      this.gl.UNSIGNED_BYTE,
      asset as TexImageSource,
    );

    return { id, assetRef: asset, width, height };
  }

  private assertReady(): void {
    if (this.disposed) {
      throw new PipelineRenderError('UNKNOWN', 'Renderer has been disposed.');
    }
    if (this.contextLost || this.gl.isContextLost()) {
      throw new PipelineRenderError('CONTEXT_LOST', 'WebGL2 rendering context was lost.');
    }
  }

  private acquireReusableCanvas(
    existing: SurfaceCanvas | null,
    width: number,
    height: number,
  ): SurfaceCanvas {
    const safeW = Math.max(1, Math.round(width));
    const safeH = Math.max(1, Math.round(height));
    if (existing) {
      if (existing.width !== safeW || existing.height !== safeH) {
        existing.width = safeW;
        existing.height = safeH;
      } else {
        getContext2D(existing, { willReadFrequently: true }).clearRect(0, 0, safeW, safeH);
      }
      return existing;
    }
    return this.createCanvas(safeW, safeH);
  }

  private runSeparableBlurFbo(width: number, height: number, blurAmount: number, scaleFactor: number): void {
    const gl = this.gl;
    const blurW = Math.max(1, Math.round(width * 0.5));
    const blurH = Math.max(1, Math.round(height * 0.5));
    this.resizeFboTarget(this.blurTargetA, blurW, blurH);
    this.resizeFboTarget(this.blurTargetB, blurW, blurH);

    // Offset across 4 taps so radius spans the optical blur width at 1/2 res.
    const radiusHalfPx = (blurAmount / 100) * 15 * scaleFactor * 0.5;
    const stepFrac = radiusHalfPx / 4;

    gl.useProgram(this.blurProgram);
    if (this.vao) {
      gl.bindVertexArray(this.vao);
    }
    gl.viewport(0, 0, blurW, blurH);

    // Pass H: sourceTexture -> blurTargetA
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.blurTargetA.fbo);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sourceTexture);
    gl.uniform1i(this.blurUniforms.uInputTex, 0);
    gl.uniform2f(this.blurUniforms.uTexelStep, stepFrac / blurW, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Pass V: blurTargetA.tex -> blurTargetB
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.blurTargetB.fbo);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.blurTargetA.tex);
    gl.uniform1i(this.blurUniforms.uInputTex, 0);
    gl.uniform2f(this.blurUniforms.uTexelStep, 0, stepFrac / blurH);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private runHalationPyramidFbo(
    width: number,
    height: number,
    exposure: number,
    radius: number,
    scaleFactor: number,
  ): void {
    const gl = this.gl;
    const haloW = Math.max(1, Math.round(width * 0.25));
    const haloH = Math.max(1, Math.round(height * 0.25));
    this.resizeFboTarget(this.halationTargetA, haloW, haloH);
    this.resizeFboTarget(this.halationTargetB, haloW, haloH);

    const haloRadiusQuarterPx = (6.0 + Math.max(0, Math.min(1, radius)) * 36.0) * scaleFactor * 0.25;
    const stepFrac = haloRadiusQuarterPx / 3.5;
    const evMult = Math.abs(exposure) > 0.001 ? Math.pow(2.0, (exposure / 100.0) * 2.4) : 1.0;

    gl.useProgram(this.halationProgram);
    if (this.vao) {
      gl.bindVertexArray(this.vao);
    }
    gl.viewport(0, 0, haloW, haloH);

    // Pass H: extract highlights + horizontal scatter -> halationTargetA
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.halationTargetA.fbo);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sourceTexture);
    gl.uniform1i(this.halationUniforms.uInputTex, 0);
    gl.uniform1i(this.halationUniforms.uMode, 0);
    gl.uniform1f(this.halationUniforms.uEvMult, evMult);
    gl.uniform2f(this.halationUniforms.uTexelStep, stepFrac / haloW, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Pass V: vertical scatter -> halationTargetB
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.halationTargetB.fbo);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.halationTargetA.tex);
    gl.uniform1i(this.halationUniforms.uInputTex, 0);
    gl.uniform1i(this.halationUniforms.uMode, 1);
    gl.uniform1f(this.halationUniforms.uEvMult, 1.0);
    gl.uniform2f(this.halationUniforms.uTexelStep, 0, stepFrac / haloH);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private executePipeline(input: RenderInput): {
    canvas: SurfaceCanvas;
    width: number;
    height: number;
    geometryDirty: boolean;
    blurPasses: number;
    halationPasses: number;
    usedCpuStage5Or6: boolean;
    needCpuLightLeak: boolean;
    needCpuTexture: boolean;
  } {
    this.assertReady();

    input.onProgress?.({ stage: 'geometry', progress: 0.1 });

    // Stage 1: Geometry (crop, rotate90, straighten, flip, maxDimension) — cached across slider ticks.
    // Tiles reuse one canvas with changing pixels, so each tile gets a unique key (never a stale cache hit).
    const geometryKey = input.tileContext
      ? `tile|${this.tileSerial++}`
      : buildGeometryCacheKey(input);
    const cacheKeys = buildStageCacheKeys(input, geometryKey);
    const geometryDirty =
      geometryKey !== this.cachedGeometryKey || this.cachedStage1Canvas === null;

    if (geometryDirty) {
      const geo = renderGeometryStage(
        input.source,
        input.sourceWidth,
        input.sourceHeight,
        input.edit.geometry,
        input.maxDimension,
        (w, h) => {
          this.cachedStage1Canvas = this.acquireReusableCanvas(this.cachedStage1Canvas, w, h);
          return this.cachedStage1Canvas;
        },
      );
      this.cachedStage1Canvas = geo.canvas;
      this.cachedStage1Width = geo.layout.width;
      this.cachedStage1Height = geo.layout.height;
      this.cachedGeometryKey = geometryKey;
      this.cachedSourceTexKey = null;
      this.cachedBlurKey = null;
      this.cachedHalationKey = null;
    }

    const width = this.cachedStage1Width;
    const height = this.cachedStage1Height;
    const stage1Canvas = this.cachedStage1Canvas!;

    // Fast path for Before/After comparison: geometry only, zero shader passes.
    if (input.bypassEdits) {
      return {
        canvas: stage1Canvas,
        width,
        height,
        geometryDirty,
        blurPasses: 0,
        halationPasses: 0,
        usedCpuStage5Or6: false,
        needCpuLightLeak: false,
        needCpuTexture: false,
      };
    }

    const effectiveMaxTex =
      input.mode === 'preview'
        ? Math.min(this.capabilities.maxTextureSize, 4096)
        : this.capabilities.maxTextureSize;

    if (width > effectiveMaxTex || height > effectiveMaxTex) {
      throw new PipelineRenderError(
        'TEXTURE_LIMIT_EXCEEDED',
        `Image dimensions (${width}x${height}) exceed WebGL2 MAX_TEXTURE_SIZE (${effectiveMaxTex}).`,
      );
    }

    input.onProgress?.({ stage: 'lut', progress: 0.3 });

    const gl = this.gl;
    if (this.glCanvas.width !== width || this.glCanvas.height !== height) {
      this.glCanvas.width = width;
      this.glCanvas.height = height;
    }

    // Bind & upload Stage 1 texture only when geometry/source changed.
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sourceTexture);
    if (this.cachedSourceTexKey !== geometryKey) {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        stage1Canvas as TexImageSource,
      );
      this.cachedSourceTexKey = geometryKey;
      this.cachedBlurKey = null;
      this.cachedHalationKey = null;
    }

    const edit = input.edit;
    const fullWidth = input.tileContext?.fullWidth ?? width;
    const fullHeight = input.tileContext?.fullHeight ?? height;
    const scaleFactor = Math.max(fullWidth, fullHeight) / REFERENCE_LONG_EDGE_PX;

    let blurPasses = 0;
    if (cacheKeys.blurKey !== null) {
      if (cacheKeys.blurKey !== this.cachedBlurKey) {
        this.runSeparableBlurFbo(width, height, edit.effects.blur, scaleFactor);
        this.cachedBlurKey = cacheKeys.blurKey;
        blurPasses = 2;
      }
    }

    let halationPasses = 0;
    if (cacheKeys.halationKey !== null) {
      if (cacheKeys.halationKey !== this.cachedHalationKey) {
        const effectiveRadius = edit.effects.halation.amount > 0.001 ? edit.effects.halation.radius : 0.55;
        this.runHalationPyramidFbo(
          width,
          height,
          edit.adjust.exposure,
          effectiveRadius,
          scaleFactor,
        );
        this.cachedHalationKey = cacheKeys.halationKey;
        halationPasses = 2;
      }
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.useProgram(this.program);
    if (this.vao) {
      gl.bindVertexArray(this.vao);
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sourceTexture);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.grainTexture);

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(
      gl.TEXTURE_2D,
      cacheKeys.blurKey !== null ? this.blurTargetB.tex : this.sourceTexture,
    );

    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.halationTargetB.tex);

    gl.uniform1i(this.uniforms.uSourceTex, 0);
    gl.uniform1i(this.uniforms.uLutAtlasTex, 1);
    gl.uniform1i(this.uniforms.uGrainTex, 2);
    gl.uniform1i(this.uniforms.uOpticalTex, 3);
    gl.uniform1i(this.uniforms.uHalationTex, 4);
    gl.uniform2f(this.uniforms.uResolution, width, height);
    gl.uniform2f(this.uniforms.uFullResolution, fullWidth, fullHeight);
    gl.uniform2f(
      this.uniforms.uTileOffset,
      input.tileContext?.offsetX ?? 0,
      input.tileContext?.offsetY ?? 0,
    );
    gl.uniform1f(this.uniforms.uScaleFactor, scaleFactor);
    gl.uniform1i(this.uniforms.uBypassEdits, 0);

    // Stage 2: 3D LUT
    const lutActive =
      input.lut !== null &&
      input.lut !== undefined &&
      edit.filter.id !== null &&
      edit.filter.intensity > 0;

    if (lutActive && input.lut) {
      const atlas = this.ensureLutUploaded(input.lut, input.mode);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.lutTexture);
      gl.uniform1i(this.uniforms.uHasLut, 1);
      gl.uniform1f(this.uniforms.uFilterIntensity, edit.filter.intensity);
      gl.uniform1f(this.uniforms.uLutSize, atlas.size);
      gl.uniform1f(this.uniforms.uLutCols, atlas.cols);
      gl.uniform2f(this.uniforms.uLutAtlasSize, atlas.width, atlas.height);
      gl.uniform3fv(this.uniforms.uLutDomainMin, atlas.domainMin);
      gl.uniform3fv(this.uniforms.uLutDomainMax, atlas.domainMax);
    } else {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.lutTexture);
      gl.uniform1i(this.uniforms.uHasLut, 0);
      gl.uniform1f(this.uniforms.uFilterIntensity, 0);
      gl.uniform1f(this.uniforms.uLutSize, 1);
      gl.uniform1f(this.uniforms.uLutCols, 1);
      gl.uniform2f(this.uniforms.uLutAtlasSize, 1, 1);
      gl.uniform3f(this.uniforms.uLutDomainMin, 0, 0, 0);
      gl.uniform3f(this.uniforms.uLutDomainMax, 1, 1, 1);
    }

    input.onProgress?.({ stage: 'adjust', progress: 0.48 });

    // Stage 3: Tonal & color adjustments
    const adj = edit.adjust;
    gl.uniform1f(this.uniforms.uExposure, adj.exposure);
    gl.uniform1f(this.uniforms.uContrast, adj.contrast);
    gl.uniform1f(this.uniforms.uHighlights, adj.highlights);
    gl.uniform1f(this.uniforms.uShadows, adj.shadows);
    gl.uniform1f(this.uniforms.uTemperature, adj.temperature);
    gl.uniform1f(this.uniforms.uTint, adj.tint);
    gl.uniform1f(this.uniforms.uSaturation, adj.saturation);
    gl.uniform1f(this.uniforms.uSharpen, adj.sharpen);
    gl.uniform1f(this.uniforms.uVignette, adj.vignette);

    const cbActive = hasActiveColorBalance(edit);
    gl.uniform1i(this.uniforms.uHasColorBalance, cbActive ? 1 : 0);
    if (cbActive && adj.extensions?.colorBalance) {
      const cb = adj.extensions.colorBalance;
      gl.uniform3fv(this.uniforms.uCbShadows, normalizeShift(cb.shadows));
      gl.uniform3fv(this.uniforms.uCbMidtones, normalizeShift(cb.midtones));
      gl.uniform3fv(this.uniforms.uCbHighlights, normalizeShift(cb.highlights));
    } else {
      gl.uniform3f(this.uniforms.uCbShadows, 0, 0, 0);
      gl.uniform3f(this.uniforms.uCbMidtones, 0, 0, 0);
      gl.uniform3f(this.uniforms.uCbHighlights, 0, 0, 0);
    }

    input.onProgress?.({ stage: 'effects', progress: 0.65 });

    // Stage 4: Optical & analog effects (blur & halation pyramid already bound via FBOs)
    const fx = edit.effects;
    gl.uniform1f(this.uniforms.uAberration, fx.aberration);
    gl.uniform1f(this.uniforms.uHalationAmount, fx.halation.amount);
    gl.uniform1f(this.uniforms.uMistAmount, fx.mist ?? 0);
    gl.uniform1f(this.uniforms.uFadeAmount, fx.fade ?? 0);
    gl.uniform1f(this.uniforms.uGrainAmount, fx.grain.amount);
    gl.uniform1f(this.uniforms.uGrainTexelBase, grainSizeToBaseTexels(fx.grain.size));
    gl.uniform1i(this.uniforms.uGrainColor, fx.grain.color ? 1 : 0);
    gl.uniform1f(this.uniforms.uGrainSeed, hashSeedString(input.grainSeed ?? 'velum'));

    // Stage 5: Composite cached WebP light leak & analog texture directly on GPU
    const leakId = fx.lightLeak.id;
    const leakActive = leakId !== null && fx.lightLeak.intensity > 0;
    const leakAsset = leakActive ? getCachedTextureAsset(leakId) : null;
    const lightLeakInGpu = Boolean(leakActive && leakAsset);

    gl.uniform1i(this.uniforms.uLightLeakTex, 5);
    if (lightLeakInGpu && leakId && leakAsset) {
      this.cachedLightLeak = this.ensureOverlayTextureUploaded(
        5,
        this.lightLeakTexture,
        leakId,
        leakAsset,
        this.cachedLightLeak,
      );
      gl.uniform1i(this.uniforms.uHasLightLeak, 1);
      gl.uniform1f(this.uniforms.uLightLeakAlpha, Math.max(0, Math.min(1, fx.lightLeak.intensity / 100)));
      gl.uniform1i(this.uniforms.uLightLeakRot90, normalizeRotation90(fx.lightLeak.rotation90));
      gl.uniform2f(
        this.uniforms.uLightLeakSrcSize,
        this.cachedLightLeak.width,
        this.cachedLightLeak.height,
      );
      gl.uniform1i(this.uniforms.uLightLeakBlend, getRasterBlendModeCode(leakId));
    } else {
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, this.lightLeakTexture);
      gl.uniform1i(this.uniforms.uHasLightLeak, 0);
      gl.uniform1f(this.uniforms.uLightLeakAlpha, 0);
      gl.uniform1i(this.uniforms.uLightLeakRot90, 0);
      gl.uniform2f(this.uniforms.uLightLeakSrcSize, 1, 1);
      gl.uniform1i(this.uniforms.uLightLeakBlend, 1);
    }

    const texId = fx.texture.id;
    const texActive = texId !== null && fx.texture.intensity > 0;
    const texAsset = texActive ? getCachedTextureAsset(texId) : null;
    const textureInGpu = Boolean(texActive && texAsset);

    gl.uniform1i(this.uniforms.uTextureOverlayTex, 6);
    if (textureInGpu && texId && texAsset) {
      this.cachedSurfaceOverlay = this.ensureOverlayTextureUploaded(
        6,
        this.surfaceOverlayTexture,
        texId,
        texAsset,
        this.cachedSurfaceOverlay,
      );
      gl.uniform1i(this.uniforms.uHasTextureOverlay, 1);
      gl.uniform1f(
        this.uniforms.uTextureOverlayAlpha,
        Math.max(0, Math.min(1, fx.texture.intensity / 100)),
      );
      gl.uniform1i(this.uniforms.uTextureOverlayRot90, normalizeRotation90(fx.texture.rotation90));
      gl.uniform2f(
        this.uniforms.uTextureOverlaySrcSize,
        this.cachedSurfaceOverlay.width,
        this.cachedSurfaceOverlay.height,
      );
      gl.uniform1i(this.uniforms.uTextureOverlayBlend, getRasterBlendModeCode(texId));
    } else {
      gl.activeTexture(gl.TEXTURE6);
      gl.bindTexture(gl.TEXTURE_2D, this.surfaceOverlayTexture);
      gl.uniform1i(this.uniforms.uHasTextureOverlay, 0);
      gl.uniform1f(this.uniforms.uTextureOverlayAlpha, 0);
      gl.uniform1i(this.uniforms.uTextureOverlayRot90, 0);
      gl.uniform2f(this.uniforms.uTextureOverlaySrcSize, 1, 1);
      gl.uniform1i(this.uniforms.uTextureOverlayBlend, 1);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.flush();

    if (this.gl.isContextLost()) {
      this.contextLost = true;
      throw new PipelineRenderError('CONTEXT_LOST', 'WebGL2 context lost during draw.');
    }

    // Remaining Stage 5 fallback (uncached texture) + Stage 6 (date stamp, frame, free text)
    const needCpuLightLeak = leakActive && !lightLeakInGpu;
    const needCpuTexture = texActive && !textureInGpu;
    const needCpuStage6 = hasStage6Finish(edit.finish);
    const usedCpuStage5Or6 = needCpuLightLeak || needCpuTexture || needCpuStage6;

    if (usedCpuStage5Or6) {
      input.onProgress?.({ stage: 'overlays', progress: 0.78 });

      // Copy WebGL2 result to dedicated Stage 5–6 compositing surface so cached Stage 1 stays pristine.
      this.stageCompCanvas = this.acquireReusableCanvas(this.stageCompCanvas, width, height);
      const compCtx = getContext2D(this.stageCompCanvas);
      compCtx.drawImage(this.glCanvas as CanvasImageSource, 0, 0, width, height);

      input.onProgress?.({ stage: 'finish', progress: 0.88 });
      const finished = applyStage5And6(
        this.stageCompCanvas,
        width,
        height,
        edit.effects,
        edit.finish,
        {
          capturedAt: input.capturedAt,
          grainSeed: input.grainSeed,
          createCanvas: this.createCanvas,
          skipLightLeak: lightLeakInGpu,
          skipTexture: textureInGpu,
        },
      );

      return {
        ...finished,
        geometryDirty,
        blurPasses,
        halationPasses,
        usedCpuStage5Or6,
        needCpuLightLeak,
        needCpuTexture,
      };
    }

    return {
      canvas: this.glCanvas,
      width,
      height,
      geometryDirty,
      blurPasses,
      halationPasses,
      usedCpuStage5Or6: false,
      needCpuLightLeak: false,
      needCpuTexture: false,
    };
  }

  async render(input: RenderInput): Promise<RenderOutput> {
    const start = performance.now();
    const result = this.executePipeline(input);

    const isPreview = input.mode === 'preview';
    let passes = result.geometryDirty ? 1 : 0; // Stage 1 geometry 2D (0 on cache hit)
    if (!input.bypassEdits) {
      passes += 1 + result.blurPasses + result.halationPasses;
      if (result.usedCpuStage5Or6) {
        passes += 1; // GL -> 2D compositing copy
        if (result.needCpuLightLeak) passes += 1;
        if (result.needCpuTexture) passes += 1;
        if (input.edit.finish.frame.id) passes += 1;
      }
    }
    if (this.outputCanvas) {
      passes += 1; // Final drawImage to outputCanvas
    }

    const basePxBytes = result.width * result.height * 4;
    const fbCount =
      2 + // Stage 1 + glCanvas
      (result.usedCpuStage5Or6 && input.edit.finish.frame.id ? 1 : 0) +
      (this.outputCanvas ? 1 : 0);
    const fboBytes =
      (this.blurTargetA.width * this.blurTargetA.height * 2 +
        this.halationTargetA.width * this.halationTargetA.height * 2 +
        256 * 256) *
      4;
    const overlayBytes =
      ((this.cachedLightLeak ? this.cachedLightLeak.width * this.cachedLightLeak.height : 0) +
        (this.cachedSurfaceOverlay
          ? this.cachedSurfaceOverlay.width * this.cachedSurfaceOverlay.height
          : 0)) *
      4;
    const lutBytes = this.cachedLut ? this.cachedLut.atlas.width * this.cachedLut.atlas.height * 4 : 0;
    const estGpuMemMB = (basePxBytes * fbCount + fboBytes + overlayBytes + lutBytes) / (1024 * 1024);

    if (this.outputCanvas) {
      if (this.outputCanvas.width !== result.width || this.outputCanvas.height !== result.height) {
        this.outputCanvas.width = result.width;
        this.outputCanvas.height = result.height;
      }
      const outCtx = getContext2D(this.outputCanvas);
      outCtx.clearRect(0, 0, result.width, result.height);
      outCtx.drawImage(result.canvas as CanvasImageSource, 0, 0, result.width, result.height);

      const durationMs = performance.now() - start;
      if (isPreview) {
        perfMonitor.recordFrame({
          durationMs,
          width: result.width,
          height: result.height,
          backend: this.backend,
          passesPerFrame: passes,
          estimatedGpuMemoryMB: estGpuMemMB,
        });
      }

      return {
        width: result.width,
        height: result.height,
        backend: this.backend,
        durationMs,
      };
    }

    let bitmap: ImageBitmap | undefined;
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(result.canvas as ImageBitmapSource);
    }

    const durationMs = performance.now() - start;
    if (isPreview) {
      perfMonitor.recordFrame({
        durationMs,
        width: result.width,
        height: result.height,
        backend: this.backend,
        passesPerFrame: passes,
        estimatedGpuMemoryMB: estGpuMemMB,
      });
    }

    return {
      width: result.width,
      height: result.height,
      backend: this.backend,
      durationMs,
      bitmap,
    };
  }

  async renderToBlob(input: RenderInput, options: ExportOptions): Promise<RenderBlobOutput> {
    const start = performance.now();
    const result = this.executePipeline(input);

    input.onProgress?.({ stage: 'encode', progress: 0.94 });
    let blob: Blob;
    try {
      blob = await encodeCanvasToBlob(result.canvas, options);
    } catch (error) {
      throw new PipelineRenderError(
        'ENCODE_FAILED',
        error instanceof Error ? error.message : 'Failed to encode exported image.',
      );
    }
    input.onProgress?.({ stage: 'encode', progress: 1 });

    return {
      blob,
      width: result.width,
      height: result.height,
      backend: this.backend,
      durationMs: performance.now() - start,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    perfMonitor.recordWebGLContextDelta(-1);

    if (
      'removeEventListener' in this.glCanvas &&
      typeof this.glCanvas.removeEventListener === 'function'
    ) {
      this.glCanvas.removeEventListener('webglcontextlost', this.handleContextLost);
      this.glCanvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    }

    if (!this.gl.isContextLost()) {
      this.gl.deleteTexture(this.sourceTexture);
      this.gl.deleteTexture(this.lutTexture);
      this.gl.deleteTexture(this.grainTexture);
      this.gl.deleteTexture(this.lightLeakTexture);
      this.gl.deleteTexture(this.surfaceOverlayTexture);
      this.deleteFboTarget(this.blurTargetA);
      this.deleteFboTarget(this.blurTargetB);
      this.deleteFboTarget(this.halationTargetA);
      this.deleteFboTarget(this.halationTargetB);
      this.gl.deleteProgram(this.program);
      this.gl.deleteProgram(this.blurProgram);
      this.gl.deleteProgram(this.halationProgram);
      if (this.vao) {
        this.gl.deleteVertexArray(this.vao);
      }
    }

    this.cachedLut = null;
    this.cachedLightLeak = null;
    this.cachedSurfaceOverlay = null;
    this.onContextRestoredCallback = null;
    this.cachedGeometryKey = null;
    this.cachedSourceTexKey = null;
    this.cachedBlurKey = null;
    this.cachedHalationKey = null;
    if (this.cachedStage1Canvas) {
      this.cachedStage1Canvas.width = 1;
      this.cachedStage1Canvas.height = 1;
      this.cachedStage1Canvas = null;
    }
    if (this.stageCompCanvas) {
      this.stageCompCanvas.width = 1;
      this.stageCompCanvas.height = 1;
      this.stageCompCanvas = null;
    }
    this.glCanvas.width = 1;
    this.glCanvas.height = 1;
  }
}
