import { Zip, ZipPassThrough } from 'fflate';

function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer().then((buffer) => new Uint8Array(buffer));
  }
  // Older browsers and jsdom: fall back to FileReader.
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read exported file.'));
    reader.readAsArrayBuffer(blob);
  });
}

/**
 * Builds a store-only ZIP one file at a time. Each finished piece is handed to a Blob
 * immediately, so the JS heap only ever holds the file being added (not the whole archive),
 * which keeps batch exports within reach of phones with 2-4 GB of RAM.
 */
export class StreamingZipBuilder {
  private readonly parts: Blob[] = [];
  private failure: Error | null = null;
  private finished = false;
  private readonly zip: Zip;

  constructor() {
    this.zip = new Zip((error, chunk) => {
      if (error) {
        this.failure = error;
        return;
      }
      this.parts.push(new Blob([chunk as BlobPart]));
    });
  }

  /** Add one already-compressed file (JPEG/PNG) without compressing it again. */
  async addBlob(name: string, blob: Blob): Promise<void> {
    if (this.finished) {
      throw new Error('ZIP already finalized.');
    }
    const bytes = await readBlobBytes(blob);
    const entry = new ZipPassThrough(name);
    this.zip.add(entry);
    entry.push(bytes, true);
    if (this.failure) {
      throw this.failure;
    }
  }

  finish(): Blob {
    if (!this.finished) {
      this.zip.end();
      this.finished = true;
    }
    if (this.failure) {
      throw this.failure;
    }
    return new Blob(this.parts, { type: 'application/zip' });
  }

  /** Drop everything collected so far (used when an export is cancelled). */
  discard(): void {
    this.parts.length = 0;
    this.finished = true;
  }
}
