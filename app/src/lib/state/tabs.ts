// Which tabs of the app are open, from the Web Locks API: every tab holds a shared lock for its whole life, so an
// exclusive one is granted only when there is no other tab. While one tab holds it, a new tab waits to join.
const LOCK = 'p3c-recolor.tab';

let joined: Promise<void> | null = null;
let release: () => void = () => {};
let held: Promise<unknown> = Promise.resolve();

/** Mark this tab as open. Resolves once no other tab is at work alone. Without Web Locks it resolves at once. */
export function joinTabs(): Promise<void> {
  const locks = globalThis.navigator?.locks;
  if (!locks) return Promise.resolve();
  return (joined ??= new Promise<void>((resolve) => {
    held = locks
      .request(
        LOCK,
        { mode: 'shared' },
        () =>
          new Promise<void>((done) => {
            release = done;
            resolve();
          }),
      )
      .catch(() => resolve());
  }));
}

export const canSeeTabs = (): boolean => !!globalThis.navigator?.locks;

let queue: Promise<unknown> = Promise.resolve();

/**
 * Run `job` while this is the only open tab of the app, keeping new ones waiting. Null when another tab is open, or
 * without Web Locks, where that cannot be known: the job does not run.
 */
export function asOnlyTab<T>(job: () => Promise<T>): Promise<{ value: T } | null> {
  const run = async (): Promise<{ value: T } | null> => {
    const locks = globalThis.navigator?.locks;
    if (!locks) return null;
    const rejoin = !!joined;
    if (rejoin) {
      await joined;
      release();
      await held;
      joined = null;
    }
    try {
      return (await locks.request(
        LOCK,
        { ifAvailable: true },
        async (lock) => (lock ? { value: await job() } : null),
      )) as { value: T } | null;
    } finally {
      // not awaited: with other tabs about, it is granted as soon as none of them is at work alone
      if (rejoin) void joinTabs();
    }
  };
  const done = queue.then(run, run);
  queue = done.catch(() => {});
  return done;
}

let first: Promise<void> | undefined;

/**
 * Called on every start of the setup; only the first call of a page load does anything. It runs `job` when no other
 * tab is open (then nothing but storage refers to anything: this page's undo history is still empty), and marks
 * this tab as open.
 */
export function atPageLoadIfOnlyTab(job: () => Promise<void>): Promise<void> {
  return (first ??= (async () => {
    await asOnlyTab(job).catch(() => {});
    void joinTabs();
  })());
}
