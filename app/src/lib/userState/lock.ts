// One writer at a time for the stored setup as a whole: the mirror, a clear and a restore, in this tab and (with
// Web Locks) across tabs.
const NAME = 'p3c-recolor.user-data';

let queue: Promise<unknown> = Promise.resolve();

export function withDataLock<T>(job: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  const locked = (): Promise<T> =>
    locks ? (locks.request(NAME, job) as Promise<T>) : job();
  const done = queue.then(locked, locked);
  queue = done.catch(() => {});
  return done;
}
