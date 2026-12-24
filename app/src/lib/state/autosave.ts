// Debounced autosave: `schedule(value)` keeps only the latest value and writes it after `delay` ms of quiet.
// `flush()` writes immediately (page hide), `cancel()` drops a pending write (clearing the model).
// Writes are serialised, so a slow write never overlaps the next one.

export interface Autosaver<T> {
  schedule(value: T): void;
  flush(): Promise<void>;
  cancel(): void;
}

export function createAutosaver<T>(
  write: (value: T) => Promise<unknown> | unknown,
  delay = 400,
): Autosaver<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: { value: T } | null = null;
  let chain: Promise<void> = Promise.resolve();
  const run = (): Promise<void> => {
    timer = undefined;
    const p = pending;
    pending = null;
    if (!p) return chain;
    chain = chain.then(async () => {
      try {
        await write(p.value);
      } catch {
        /* a failed write must not break later ones: the next change retries */
      }
    });
    return chain;
  };
  return {
    schedule(value) {
      pending = { value };
      clearTimeout(timer);
      timer = setTimeout(() => void run(), delay);
    },
    flush() {
      clearTimeout(timer);
      return run();
    },
    cancel() {
      clearTimeout(timer);
      timer = undefined;
      pending = null;
    },
  };
}
