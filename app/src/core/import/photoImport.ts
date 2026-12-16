import exifr from 'exifr';
import { putPhoto } from '../storage/db';
import type { VelumPhotoRecord } from '../types/edit';
import { createDefaultEdit } from '../utils/editDiff';

export const ACCEPTED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/avif',
] as const;

export type AcceptedImageMimeType = (typeof ACCEPTED_IMAGE_MIME_TYPES)[number];

const MIME_SET: ReadonlySet<string> = new Set(ACCEPTED_IMAGE_MIME_TYPES);

const EXTENSION_TO_MIME: Readonly<Record<string, AcceptedImageMimeType>> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
  '.avif': 'image/avif',
};

export const ACCEPT_IMAGE_ATTRIBUTE = [
  ...ACCEPTED_IMAGE_MIME_TYPES,
  ...Object.keys(EXTENSION_TO_MIME),
].join(',');

const MAX_PREVIEW_LONG_EDGE = 1600;
const MAX_INTERACTIVE_PREVIEW_LONG_EDGE = 1024;
const MAX_LIBRARY_THUMB_LONG_EDGE = 420;
const PREVIEW_JPEG_QUALITY = 0.9;
const LIBRARY_THUMB_JPEG_QUALITY = 0.82;

interface DecodedImageResult {
  width: number;
  height: number;
  previewBlob: Blob;
  previewWidth: number;
  previewHeight: number;
  interactivePreviewBlob: Blob;
  interactivePreviewWidth: number;
  interactivePreviewHeight: number;
  libraryThumbBlob: Blob;
}

/** Resolve a supported image MIME type from file.type or filename extension, or null if unsupported. */
export function resolveSupportedImageMime(file: File): AcceptedImageMimeType | null {
  const normalizedType = file.type.trim().toLowerCase();
  if (MIME_SET.has(normalizedType)) {
    return normalizedType as AcceptedImageMimeType;
  }

  const name = file.name.trim().toLowerCase();
  const dotIdx = name.lastIndexOf('.');
  if (dotIdx !== -1) {
    const ext = name.slice(dotIdx);
    const mapped = EXTENSION_TO_MIME[ext];
    if (mapped) {
      return mapped;
    }
  }

  return null;
}

function generatePhotoId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const rand = Math.random().toString(36).slice(2, 10);
  return `velum-${Date.now().toString(36)}-${rand}`;
}

function normalizeExifTimestamp(value: unknown): string | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }
    // EXIF dates often use colon separators in the date segment: "YYYY:MM:DD HH:MM:SS"
    const normalized = trimmed.replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3');
    const parsed = new Date(normalized);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }

  return null;
}

async function extractCapturedAt(file: File): Promise<string | null> {
  try {
    const metadata: unknown = await exifr.parse(file, ['DateTimeOriginal', 'CreateDate']);
    if (!metadata || typeof metadata !== 'object') {
      return null;
    }
    const record = metadata as Record<string, unknown>;
    return (
      normalizeExifTimestamp(record.DateTimeOriginal) ??
      normalizeExifTimestamp(record.CreateDate) ??
      null
    );
  } catch {
    return null;
  }
}

function computePreviewDimensions(
  width: number,
  height: number,
  maxLongEdge: number = MAX_PREVIEW_LONG_EDGE,
): { previewWidth: number; previewHeight: number } {
  const longEdge = Math.max(width, height);
  if (longEdge <= maxLongEdge) {
    return { previewWidth: width, previewHeight: height };
  }
  const scale = maxLongEdge / longEdge;
  return {
    previewWidth: Math.max(1, Math.round(width * scale)),
    previewHeight: Math.max(1, Math.round(height * scale)),
  };
}

async function renderPreviewBlob(
  source: CanvasImageSource,
  previewWidth: number,
  previewHeight: number,
  quality: number = PREVIEW_JPEG_QUALITY,
): Promise<Blob | null> {
  if (typeof OffscreenCanvas !== 'undefined') {
    try {
      const offscreen = new OffscreenCanvas(previewWidth, previewHeight);
      const ctx = offscreen.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, previewWidth, previewHeight);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(source, 0, 0, previewWidth, previewHeight);
        return await offscreen.convertToBlob({
          type: 'image/jpeg',
          quality,
        });
      }
    } catch {
      // Fall through to HTMLCanvasElement fallback.
    }
  }

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = previewWidth;
    canvas.height = previewHeight;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, previewWidth, previewHeight);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(source, 0, 0, previewWidth, previewHeight);

      return await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
      });
    }
  }

  return null;
}

function loadHtmlImage(file: Blob): Promise<{ image: HTMLImageElement; cleanup: () => void }> {
  return new Promise((resolve, reject) => {
    if (typeof Image === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
      reject(new Error('HTMLImageElement decoding is unavailable in this environment.'));
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const cleanup = () => URL.revokeObjectURL(objectUrl);
    const img = new Image();
    img.decoding = 'async';

    img.onload = () => {
      resolve({ image: img, cleanup });
    };
    img.onerror = () => {
      cleanup();
      reject(new Error('Unable to decode image file.'));
    };
    img.src = objectUrl;
  });
}

async function decodeAndGeneratePreview(file: File): Promise<DecodedImageResult> {
  if (typeof createImageBitmap === 'function') {
    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await createImageBitmap(file);
      const width = bitmap.width;
      const height = bitmap.height;
      if (width > 0 && height > 0) {
        const { previewWidth, previewHeight } = computePreviewDimensions(
          width,
          height,
          MAX_PREVIEW_LONG_EDGE,
        );
        const {
          previewWidth: interactivePreviewWidth,
          previewHeight: interactivePreviewHeight,
        } = computePreviewDimensions(width, height, MAX_INTERACTIVE_PREVIEW_LONG_EDGE);
        const {
          previewWidth: libThumbW,
          previewHeight: libThumbH,
        } = computePreviewDimensions(width, height, MAX_LIBRARY_THUMB_LONG_EDGE);
        const generated = await renderPreviewBlob(bitmap, previewWidth, previewHeight);
        if (generated) {
          const sameAsFull =
            interactivePreviewWidth === previewWidth &&
            interactivePreviewHeight === previewHeight;
          const interactiveGenerated = sameAsFull
            ? generated
            : ((await renderPreviewBlob(
                bitmap,
                interactivePreviewWidth,
                interactivePreviewHeight,
              )) ?? generated);
          const libSameAsInteractive =
            libThumbW === interactivePreviewWidth && libThumbH === interactivePreviewHeight;
          const libraryThumbBlob = libSameAsInteractive
            ? interactiveGenerated
            : ((await renderPreviewBlob(
                bitmap,
                libThumbW,
                libThumbH,
                LIBRARY_THUMB_JPEG_QUALITY,
              )) ?? interactiveGenerated);
          return {
            width,
            height,
            previewBlob: generated,
            previewWidth,
            previewHeight,
            interactivePreviewBlob: interactiveGenerated,
            interactivePreviewWidth: sameAsFull ? previewWidth : interactivePreviewWidth,
            interactivePreviewHeight: sameAsFull ? previewHeight : interactivePreviewHeight,
            libraryThumbBlob,
          };
        }
        return {
          width,
          height,
          previewBlob: file,
          previewWidth: width,
          previewHeight: height,
          interactivePreviewBlob: file,
          interactivePreviewWidth: width,
          interactivePreviewHeight: height,
          libraryThumbBlob: file,
        };
      }
    } catch {
      // Fall back to HTMLImageElement decoding below.
    } finally {
      bitmap?.close();
    }
  }

  const { image, cleanup } = await loadHtmlImage(file);
  try {
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (width <= 0 || height <= 0) {
      throw new Error('Decoded image has invalid dimensions.');
    }

    const { previewWidth, previewHeight } = computePreviewDimensions(
      width,
      height,
      MAX_PREVIEW_LONG_EDGE,
    );
    const {
      previewWidth: interactivePreviewWidth,
      previewHeight: interactivePreviewHeight,
    } = computePreviewDimensions(width, height, MAX_INTERACTIVE_PREVIEW_LONG_EDGE);
    const {
      previewWidth: libThumbW,
      previewHeight: libThumbH,
    } = computePreviewDimensions(width, height, MAX_LIBRARY_THUMB_LONG_EDGE);
    const generated = await renderPreviewBlob(image, previewWidth, previewHeight);
    if (generated) {
      const sameAsFull =
        interactivePreviewWidth === previewWidth &&
        interactivePreviewHeight === previewHeight;
      const interactiveGenerated = sameAsFull
        ? generated
        : ((await renderPreviewBlob(
            image,
            interactivePreviewWidth,
            interactivePreviewHeight,
          )) ?? generated);
      const libSameAsInteractive =
        libThumbW === interactivePreviewWidth && libThumbH === interactivePreviewHeight;
      const libraryThumbBlob = libSameAsInteractive
        ? interactiveGenerated
        : ((await renderPreviewBlob(
            image,
            libThumbW,
            libThumbH,
            LIBRARY_THUMB_JPEG_QUALITY,
          )) ?? interactiveGenerated);
      return {
        width,
        height,
        previewBlob: generated,
        previewWidth,
        previewHeight,
        interactivePreviewBlob: interactiveGenerated,
        interactivePreviewWidth: sameAsFull ? previewWidth : interactivePreviewWidth,
        interactivePreviewHeight: sameAsFull ? previewHeight : interactivePreviewHeight,
        libraryThumbBlob,
      };
    }

    return {
      width,
      height,
      previewBlob: file,
      previewWidth: width,
      previewHeight: height,
      interactivePreviewBlob: file,
      interactivePreviewWidth: width,
      interactivePreviewHeight: height,
      libraryThumbBlob: file,
    };
  } finally {
    cleanup();
  }
}

/**
 * Import user-selected image files into local IndexedDB storage.
 * Preserves each original binary untouched while generating a <=1600px JPEG working preview.
 */
export async function importPhotoFiles(files: FileList | File[]): Promise<VelumPhotoRecord[]> {
  const candidates = Array.from(files);
  const created: VelumPhotoRecord[] = [];
  const baseTimestamp = Date.now();

  for (let index = 0; index < candidates.length; index += 1) {
    const file = candidates[index];
    if (!file) {
      continue;
    }

    const mimeType = resolveSupportedImageMime(file);
    if (!mimeType) {
      continue;
    }

    try {
      const [capturedAt, decoded] = await Promise.all([
        extractCapturedAt(file),
        decodeAndGeneratePreview(file),
      ]);

      const timestamp = new Date(baseTimestamp + index).toISOString();
      const record: VelumPhotoRecord = {
        id: generatePhotoId(),
        name: file.name || 'Untitled',
        mimeType,
        width: decoded.width,
        height: decoded.height,
        originalBlob: file,
        previewBlob: decoded.previewBlob,
        previewWidth: decoded.previewWidth,
        previewHeight: decoded.previewHeight,
        interactivePreviewBlob: decoded.interactivePreviewBlob,
        interactivePreviewWidth: decoded.interactivePreviewWidth,
        interactivePreviewHeight: decoded.interactivePreviewHeight,
        libraryThumbBlob: decoded.libraryThumbBlob,
        capturedAt,
        createdAt: timestamp,
        updatedAt: timestamp,
        edit: createDefaultEdit(),
      };

      await putPhoto(record);
      created.push(record);
    } catch {
      // Skip unreadable or unsupported-codec files without aborting the remaining batch.
      continue;
    }
  }

  return created;
}
