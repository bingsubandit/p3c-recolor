/**
 * An in-memory `localStorage` for node tests: installs it on `globalThis` and returns the backing map (clear it in
 * `beforeEach`/`afterEach` to reset). `enumerable` adds `key()` and `length` for code that scans the keys.
 */
export function installMemStorage(opts: { enumerable?: boolean } = {}): Map<
  string,
  string
> {
  const mem = new Map<string, string>();
  const storage: Record<string, unknown> = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  };
  if (opts.enumerable) {
    storage.key = (i: number) => [...mem.keys()][i] ?? null;
    Object.defineProperty(storage, 'length', { get: () => mem.size });
  }
  (globalThis as { localStorage?: unknown }).localStorage = storage;
  return mem;
}
