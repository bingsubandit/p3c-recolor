// A blocked or full browser store: writes that fail are kept in memory for the session and reported once.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const real = new Map<string, string>();
let blocked = true;
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => real.get(k) ?? null,
  setItem: (k: string, v: string) => {
    if (blocked) throw new DOMException('full', 'QuotaExceededError');
    real.set(k, v);
  },
  removeItem: (k: string) => void real.delete(k),
};

describe('storage failure', () => {
  beforeEach(() => {
    real.clear();
    blocked = true;
    vi.resetModules();
  });

  it('keeps a failed write readable for the session, never throws, and reports the failure once', async () => {
    const S = await import('./storage');
    const seen = vi.fn();
    S.subscribeStorageFailure(seen);
    expect(S.storageFailed()).toBe(false);
    expect(S.lsWriteJSON('k', { a: 1 })).toBe(false);
    expect(S.lsReadJSON('k')).toEqual({ a: 1 });
    expect(real.size).toBe(0);
    expect(S.lsMem()?.setItem('k2', 'v')).toBe(false);
    expect(S.lsMem()?.getItem('k2')).toBe('v');
    expect(S.storageFailed()).toBe(true);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('a later successful write replaces the memory copy and a removal clears it', async () => {
    const S = await import('./storage');
    S.lsWriteJSON('k', 1);
    blocked = false;
    expect(S.lsWriteJSON('k', 2)).toBe(true);
    expect(S.lsReadJSON('k')).toBe(2);
    expect(real.get('k')).toBe('2');
    blocked = true;
    S.lsWriteJSON('j', 3);
    S.lsRemove('j');
    expect(S.lsReadJSON('j')).toBeNull();
  });

  it('the filament library still round-trips in memory', async () => {
    const L = await import('../calibration/library');
    const lib = L.loadLibrary();
    L.saveLibrary({ ...lib, entries: { x: { hex: '#fff' } as never } });
    expect(Object.keys(L.loadLibrary().entries)).toEqual(['x']);
  });
});
