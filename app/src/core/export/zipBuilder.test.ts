import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { StreamingZipBuilder } from './zipBuilder';

function bytesOf(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

describe('StreamingZipBuilder', () => {
  it('produces a valid archive whose files match the originals', async () => {
    const a = new Uint8Array([1, 2, 3, 4, 5, 250, 251]);
    const b = new Uint8Array(70_000).map((_, i) => i % 251);
    const builder = new StreamingZipBuilder();
    await builder.addBlob('a.jpg', new Blob([a]));
    await builder.addBlob('b.png', new Blob([b]));
    const zip = builder.finish();

    expect(zip.type).toBe('application/zip');
    const files = unzipSync(await bytesOf(zip));
    expect(Object.keys(files).sort()).toEqual(['a.jpg', 'b.png']);
    expect(Array.from(files['a.jpg'])).toEqual(Array.from(a));
    expect(files['b.png'].length).toBe(b.length);
    expect(files['b.png'][69_999]).toBe(b[69_999]);
  });

  it('rejects files added after finishing', async () => {
    const builder = new StreamingZipBuilder();
    await builder.addBlob('x.jpg', new Blob([new Uint8Array([1])]));
    builder.finish();
    await expect(builder.addBlob('y.jpg', new Blob([new Uint8Array([2])]))).rejects.toThrow();
  });
});
