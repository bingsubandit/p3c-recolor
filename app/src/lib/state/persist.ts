import type { StoredFile } from './session';

export interface FileStore {
  put(files: StoredFile[]): unknown;
  delete(): unknown;
}

/**
 * Keeps the project store equal to the open model's files, whatever put them there (an open, a Clear, an undo).
 * Writes only when the files object changes identity, deletes only when a stored model goes away, so it is
 * idempotent and a start with an empty document deletes nothing.
 */
export function createFileSync(store: FileStore) {
  let last: readonly StoredFile[] | null = null;
  return {
    sync(files: readonly StoredFile[] | null) {
      if (files === last) return;
      const prev = last;
      last = files;
      if (files) void store.put(files.slice());
      else if (prev) void store.delete();
    },
    /** Declare `files` already stored (a model restored from the store), so they are not written back. */
    prime(files: readonly StoredFile[] | null) {
      last = files;
    },
  };
}

export interface RecordStore {
  put(files: StoredFile[], record: string): unknown;
  delete(record: string): unknown;
}

/**
 * One record per source: `createFileSync` for each, so adding a file does not rewrite the others and objects that
 * share a source share its record. The first record is the one a plate of one object has always used; a source
 * takes the lowest record that no other source of the plate holds, and keeps it (undo brings it back there).
 */
export function createRecordSync(store: RecordStore, first: string) {
  const records = new WeakMap<readonly StoredFile[], string>();
  const syncs = new Map<string, ReturnType<typeof createFileSync>>();
  const syncOf = (record: string) => {
    let s = syncs.get(record);
    if (!s)
      syncs.set(
        record,
        (s = createFileSync({
          put: (files) => store.put(files, record),
          delete: () => store.delete(record),
        })),
      );
    return s;
  };
  return {
    /** the record a source of the synced plate is kept in */
    recordOf: (files: readonly StoredFile[]): string =>
      records.get(files) ?? first,
    /** `sources` are the files of every object of the plate; null = not stored */
    sync(sources: readonly (readonly StoredFile[] | null)[]) {
      const now = new Map<string, readonly StoredFile[]>();
      const distinct = new Set(sources.filter((f) => f !== null));
      const homeless: (readonly StoredFile[])[] = [];
      for (const files of distinct) {
        const record = records.get(files);
        if (record && !now.has(record)) now.set(record, files);
        else homeless.push(files);
      }
      for (const files of homeless) {
        let record = first;
        for (let n = 2; now.has(record); n++) record = `${first}-${n}`;
        now.set(record, files);
        records.set(files, record);
      }
      for (const [record, s] of syncs) if (!now.has(record)) s.sync(null);
      for (const [record, files] of now) syncOf(record).sync(files);
    },
    /** Declare `files` already stored in `record` (restored from it), so they are not written back. */
    prime(files: readonly StoredFile[], record: string) {
      records.set(files, record);
      syncOf(record).prime(files);
    },
  };
}
