import { describe, expect, it, vi } from 'vitest';
import { createFileSync } from './persist';
import type { StoredFile } from './session';

const files = (n: string): StoredFile[] => [
  { name: n, data: new ArrayBuffer(4) },
];

describe('createFileSync', () => {
  const make = () => {
    const store = { put: vi.fn(), delete: vi.fn() };
    return { store, sync: createFileSync(store) };
  };

  it('writes when the files change identity, once', () => {
    const { store, sync } = make();
    const a = files('a.3mf');
    sync.sync(a);
    sync.sync(a);
    expect(store.put).toHaveBeenCalledTimes(1);
    expect(store.delete).not.toHaveBeenCalled();
  });

  it('an empty start deletes nothing', () => {
    const { store, sync } = make();
    sync.sync(null);
    expect(store.delete).not.toHaveBeenCalled();
  });

  it('clear deletes once; undo of the clear puts the same files back', () => {
    const { store, sync } = make();
    const a = files('a.3mf');
    sync.sync(a);
    sync.sync(null);
    sync.sync(null);
    expect(store.delete).toHaveBeenCalledTimes(1);
    sync.sync(a);
    expect(store.put).toHaveBeenCalledTimes(2);
    expect(store.put.mock.calls[1][0]).toEqual(a);
  });

  it('files restored from the store are not written back', () => {
    const { store, sync } = make();
    const a = files('a.3mf');
    sync.prime(a);
    sync.sync(a);
    expect(store.put).not.toHaveBeenCalled();
    sync.sync(null);
    expect(store.delete).toHaveBeenCalledTimes(1);
  });
});
