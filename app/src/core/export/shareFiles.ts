/** One exported image ready to be saved or shared. */
export interface ExportedFile {
  blob: Blob;
  filename: string;
}

function toFiles(files: readonly ExportedFile[]): File[] {
  return files.map(
    (item) => new File([item.blob], item.filename, { type: item.blob.type || 'image/jpeg' }),
  );
}

/** True on iPhone and iPad (including iPadOS, which reports itself as a Mac). */
export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') {
    return false;
  }
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

/**
 * Phones and tablets are better served by the system share sheet ("Save Image" on iOS,
 * Photos/Gallery on Android) than by a file download. Desktops keep the normal download.
 */
export function prefersShareSheet(): boolean {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof navigator.canShare !== 'function' ||
    typeof window === 'undefined' ||
    typeof window.matchMedia !== 'function'
  ) {
    return false;
  }
  return window.matchMedia('(pointer: coarse)').matches;
}

export function canShareFiles(files: readonly ExportedFile[]): boolean {
  if (files.length === 0 || typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    return navigator.canShare({ files: toFiles(files) });
  } catch {
    return false;
  }
}

/**
 * Opens the system share sheet with the exported images. Must be called straight from a tap.
 * Resolves when the sheet closes; rejects with an AbortError if the user dismisses it.
 */
export async function shareFiles(files: readonly ExportedFile[]): Promise<void> {
  await navigator.share({ files: toFiles(files) });
}
