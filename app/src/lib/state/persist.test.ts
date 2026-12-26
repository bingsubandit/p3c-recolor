import { describe, expect, it, vi } from 'vitest';
import { createFileSync, createRecordSync } from './persist';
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

describe('createRecordSync (one record per source)', () => {
  const make = () => {
    const store = { put: vi.fn(), delete: vi.fn() };
    return { store, sync: createRecordSync(store, 'r') };
  };
  const written = (s: { put: ReturnType<typeof vi.fn> }) =>
    s.put.mock.calls.map(([f, record]) => [f[0].name, record]);

  it('a plate of one keeps to the first record, also when the model is replaced', () => {
    const { store, sync } = make();
    sync.sync([files('a')]);
    sync.sync([files('b')]);
    expect(written(store)).toEqual([
      ['a', 'r'],
      ['b', 'r'],
    ]);
    expect(store.delete).not.toHaveBeenCalled();
  });

  it('adding writes only the new source; copies share it; removing deletes only its record', () => {
    const { store, sync } = make();
    const a = files('a');
    const b = files('b');
    sync.sync([a]);
    sync.sync([a, b, b]);
    expect(written(store)).toEqual([
      ['a', 'r'],
      ['b', 'r-2'],
    ]);
    sync.sync([b]);
    expect(store.delete.mock.calls).toEqual([['r']]);
    expect(store.put).toHaveBeenCalledTimes(2);
    expect(sync.recordOf(b)).toBe('r-2');
    // undo brings it back where it was
    sync.sync([a, b]);
    expect(written(store)[2]).toEqual(['a', 'r']);
  });

  it('clear deletes what is stored; a restored source is not written back', () => {
    const { store, sync } = make();
    const a = files('a');
    sync.prime(a, 'r');
    sync.sync([a]);
    expect(store.put).not.toHaveBeenCalled();
    sync.sync([]);
    expect(store.delete.mock.calls).toEqual([['r']]);
  });
});
