// Minimal in-memory IndexedDB (open / transaction / objectStore get, put, delete) for unit tests.
type Req<T> = {
  result?: T;
  error?: unknown;
  onsuccess?: () => void;
  onerror?: () => void;
  onupgradeneeded?: () => void;
};

export function installFakeIdb(): {
  stores: Map<string, Map<string, unknown>>;
} {
  const stores = new Map<string, Map<string, unknown>>();
  const later = (f: () => void) => setTimeout(f, 0);
  type Tx = { oncomplete?: () => void; onabort?: () => void };
  const objectStore = (name: string, tx: Tx) => {
    const m = stores.get(name)!;
    const op = <T>(fn: () => T): Req<T> => {
      const r: Req<T> = {};
      later(() => {
        try {
          r.result = fn();
        } catch (e) {
          // a write the store refuses (a test standing in for a full quota)
          r.error = e;
          r.onerror?.();
          tx.onabort?.();
          return;
        }
        r.onsuccess?.();
        tx.oncomplete?.();
      });
      return r;
    };
    return {
      get: (k: string) => op(() => m.get(k)),
      put: (v: unknown, k: string) => op(() => void m.set(k, v)),
      delete: (k: string) => op(() => void m.delete(k)),
    };
  };
  const db = {
    objectStoreNames: { contains: (n: string) => stores.has(n) },
    createObjectStore: (n: string) => void stores.set(n, new Map()),
    transaction: (n: string) => {
      const tx: Tx & { objectStore?: () => unknown } = {};
      tx.objectStore = () => objectStore(n, tx);
      return tx;
    },
    close: () => {},
  };
  (globalThis as { indexedDB?: unknown }).indexedDB = {
    open: () => {
      const r: Req<typeof db> = { result: db };
      later(() => {
        r.onupgradeneeded?.();
        r.onsuccess?.();
      });
      return r;
    },
  };
  return { stores };
}

export const removeFakeIdb = () =>
  void delete (globalThis as { indexedDB?: unknown }).indexedDB;
