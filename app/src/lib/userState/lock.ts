// One writer at a time for the stored setup as a whole within this tab: the mirror, a clear and a restore. Other
// tabs are shut out of a clear and a restore altogether (state/tabs.ts).
let queue: Promise<unknown> = Promise.resolve();

export function withDataLock<T>(job: () => Promise<T>): Promise<T> {
  const done = queue.then(job, job);
  queue = done.catch(() => {});
  return done;
}
