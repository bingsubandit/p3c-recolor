/** Waits of component tests for work of the app: as long as the app shows that it works, not for a fixed time. */
import { screen, waitFor } from '@testing-library/react';

/**
 * Upper bound of one wait while the app still shows progress. The solve behind it is real work (up to the full
 * colour table, on the test's own thread) whose length is the machine's, so this only ends a stuck progress.
 */
const WORKING_MS = 300_000;
/**
 * How long the app may show neither progress nor the awaited element: the steps between two progress displays
 * (the orientation job, a file being read) show nothing. Also counted in polls, so that one long block of the
 * thread is not taken for a quiet app.
 */
const QUIET_MS = 5_000;
const QUIET_POLLS = 20;
/** For the files whose tests wait here: room for several whole waits, so the test's timeout cuts none short. */
export const WORK_TEST_TIMEOUT = 3 * WORKING_MS;

export async function awaitWork<T>(
  what: string,
  find: () => T | null | undefined,
  working: () => boolean,
  quietMs = QUIET_MS,
): Promise<T> {
  let since = Date.now();
  let polls = 0;
  const found = await waitFor(
    () => {
      const busy = working();
      if (busy) {
        since = Date.now();
        polls = 0;
      }
      const el = find();
      if (el) return { el };
      if (!busy && ++polls > QUIET_POLLS && Date.now() - since > quietMs)
        return {};
      throw new Error(`${what} is not there yet, the app still works`);
    },
    { timeout: WORKING_MS, interval: 50 },
  );
  if (found.el) return found.el;
  const shown = [...document.querySelectorAll('[role="dialog"]')];
  throw new Error(
    `${what} is not there and the app shows no progress. Shown: ${(shown.length
      ? shown
      : [document.body]
    )
      .map((e) => e.textContent)
      .join(' | ')
      .slice(0, 2000)}`,
  );
}

const exporting = () =>
  !!document.querySelector('.xp-wait') ||
  !!screen.queryByText('Preparing the file…');

/** The export page, once the colours it waits for are finished. */
export const exportDialog = () =>
  awaitWork(
    'The dialog "Export 3MF"',
    () =>
      exporting()
        ? screen
            .queryByText('Preparing the file…')
            ?.closest<HTMLElement>('[role="dialog"]')
        : screen.queryByRole('dialog', { name: 'Export 3MF' }),
    exporting,
  );

/** The export page's download button, once the file is built. */
export const downloadButton = () =>
  awaitWork(
    'The download button',
    () =>
      document.querySelector<HTMLButtonElement>(
        'button[aria-label^="Download 3MF: "]:not(:disabled)',
      ),
    exporting,
  );

const loading = () =>
  !!document.querySelector('.processing') ||
  [...document.querySelectorAll('h2')].some((h) =>
    /^(Processing|Loading)…$/.test(h.textContent!),
  );

/** A heading of an opened model: "Palette" unless named. */
export const modelShown = (name = 'Palette') =>
  awaitWork(
    `The heading "${name}"`,
    () =>
      [...document.querySelectorAll<HTMLElement>('h1, h2, h3, h4')].find(
        (h) => h.textContent === name,
      ),
    loading,
  );
