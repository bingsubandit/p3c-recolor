// Which tabs of the app are open, from the Web Locks API: every tab holds a shared lock for its whole life, so an
// exclusive one is granted only when there is no other tab.
const LOCK = 'p3c-recolor.tab';

let first: Promise<void> | undefined;

/**
 * Called on every start of the setup; only the first call of a page load does anything. It runs `job` when no other
 * tab is open (then nothing but storage refers to anything: this page's undo history is still empty), and marks
 * this tab as open. Without Web Locks other tabs cannot be seen, so `job` never runs.
 */
export function atPageLoadIfOnlyTab(job: () => Promise<void>): Promise<void> {
  return (first ??= (async () => {
    const locks = globalThis.navigator?.locks;
    if (!locks) return;
    try {
      await locks.request(LOCK, { ifAvailable: true }, async (lock) => {
        if (lock) await job();
      });
    } finally {
      // never released: the browser drops it when the tab goes
      void locks.request(
        LOCK,
        { mode: 'shared' },
        () => new Promise<never>(() => {}),
      );
    }
  })().catch(() => {}));
}
