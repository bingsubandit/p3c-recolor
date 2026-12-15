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

describe('storage that cannot even be read (cookies blocked)', () => {
  const g = globalThis as Record<string, unknown>;
  const savedLs = Object.getOwnPropertyDescriptor(g, 'localStorage');
  const savedIdb = Object.getOwnPropertyDescriptor(g, 'indexedDB');
  beforeEach(() => vi.resetModules());
  const restore = () => {
    if (savedLs) Object.defineProperty(g, 'localStorage', savedLs);
    if (savedIdb) Object.defineProperty(g, 'indexedDB', savedIdb);
    else delete g.indexedDB;
  };
  const block = (name: string) =>
    Object.defineProperty(g, name, {
      configurable: true,
      get() {
        throw new DOMException('denied', 'SecurityError');
      },
    });

  it('falls back to memory, reports the failure and reads the value back', async () => {
    block('localStorage');
    try {
      const S = await import('./storage');
      expect(S.lsMem()).not.toBeNull();
      expect(S.lsWriteJSON('k', { a: 1 })).toBe(false);
      expect(S.lsReadJSON('k')).toEqual({ a: 1 });
      expect(S.storageFailed()).toBe(true);
      S.lsRemove('k');
      expect(S.lsReadJSON('k')).toBeNull();
    } finally {
      restore();
    }
  });

  it('a calibration saved with localStorage and IndexedDB both blocked is read back and reported', async () => {
    block('localStorage');
    block('indexedDB');
    try {
      const S = await import('./storage');
      expect(S.hasIdb()).toBe(false);
      expect(await S.idbPut('kv', 'x', 1)).toBe(false);
      const L = await import('../calibration/library');
      L.saveLibrary({ ...L.loadLibrary(), entries: { x: {} as never } });
      expect(Object.keys(L.loadLibrary().entries)).toEqual(['x']);
      expect(S.storageFailed()).toBe(true);
    } finally {
      restore();
    }
  });
});
