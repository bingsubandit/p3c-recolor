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
