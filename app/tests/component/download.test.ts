// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveFile } from '../../src/lib/download';
import { blobBytes, captureDownloads } from './helpers';

let dl: ReturnType<typeof captureDownloads>;
beforeEach(() => {
  dl = captureDownloads();
});
afterEach(() => {
  dl.restore();
  delete (window as unknown as { claude?: unknown }).claude;
  vi.useRealTimers();
});

describe('saveFile', () => {
  it('uses an anchor download outside the claude.ai frame (bytes, string and Blob)', async () => {
    expect(await saveFile('a.3mf', new Uint8Array([1, 2, 3]))).toEqual({
      filename: 'a.3mf',
    });
    await saveFile('b.md', '# hi', 'text/markdown');
    await saveFile('c.bin', new Blob([new Uint8Array([9])]));
    expect(dl.saved.map((s) => s.filename)).toEqual(['a.3mf', 'b.md', 'c.bin']);
    expect(Array.from(await blobBytes(dl.saved[0].blob))).toEqual([1, 2, 3]);
    expect(dl.saved[1].blob.type).toBe('text/markdown');
    expect(Array.from(await blobBytes(dl.saved[2].blob))).toEqual([9]);
  });
  it('inside the frame: .3mf gets a .zip suffix and a rename hint, other files keep their name', async () => {
    const save = vi.fn(async () => undefined);
    (window as unknown as { claude: unknown }).claude = {
      use: async () => ({ save }),
    };
    const r = await saveFile('m.3mf', new Uint8Array([1]));
    expect(r.filename).toBe('m.3mf.zip');
    expect(r.renameTo).toBe('m.3mf');
    expect(r.note).toMatch(/Rename/);
    expect(await saveFile('x.json', '{}')).toEqual({ filename: 'x.json' });
    expect(save).toHaveBeenCalledTimes(2);
    expect(dl.saved).toHaveLength(0);
  });
  it('falls back to an anchor download when the frame has no downloads capability', async () => {
    (window as unknown as { claude: unknown }).claude = {
      use: async () => null,
    };
    await saveFile('m.3mf', new Uint8Array([1]));
    expect(dl.saved.map((s) => s.filename)).toEqual(['m.3mf']);
  });
  it('revokes the object URL after a delay', async () => {
    vi.useFakeTimers();
    const revoke = vi.fn();
    (URL as unknown as { revokeObjectURL: unknown }).revokeObjectURL = revoke;
    await saveFile('a.txt', 'x');
    expect(revoke).not.toHaveBeenCalled();
    vi.advanceTimersByTime(5001);
    expect(revoke).toHaveBeenCalledTimes(1);
  });
});
