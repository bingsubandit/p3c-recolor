import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { openSetup, newSet } from './helpers';
import { REOPT_DEBOUNCE_MS } from '../src/lib/reoptDebounce';

test.setTimeout(180_000);

// The export waits for the full colour estimate (with progress and a cancel). A table that arrives after the
// export (here: swapping a filament, whose re-bake finishes later) never changes what was exported silently.
// `?calphotons=100` keeps the bakes quick; `__p3cForceResolveChange` makes the new table find a different recipe
// for one colour (the real estimate rarely does at 100 photons).
const FIX = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
);

const waitDialog = (page: Page) =>
  page.getByRole('dialog', { name: 'Finishing colours' });

async function openCmy(page: Page, force: boolean, hold: boolean) {
  await page.addInitScript(
    ({ forceChange, holdIt }) => {
      const w = window as unknown as {
        __p3cForceResolveChange?: boolean;
        __p3cHoldEstimate?: Promise<void>;
        __p3cReleaseEstimate?: () => void;
      };
      w.__p3cForceResolveChange = forceChange;
      // the full estimate waits for the test, so the export can be seen waiting for it
      if (holdIt)
        w.__p3cHoldEstimate = new Promise<void>(
          (r) => (w.__p3cReleaseEstimate = r),
        );
    },
    { forceChange: force, holdIt: hold },
  );
  await page.goto('/?calphotons=100');
  await openSetup(page);
  await newSet(page, 'CMY');
  await expect(
    page.getByRole('button', { name: /^Slot 3: Yellow/ }),
  ).toBeVisible();
  await page
    .locator('input[type="file"]:not([accept*="json"])')
    .setInputFiles(join(FIX, 'painted_cube.3mf'));
  await expect(page.locator('.palette .row')).toHaveCount(3);
}
async function openCmyAndExport(page: Page, force: boolean) {
  await openCmy(page, force, false);
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  await expect(page.getByRole('dialog', { name: 'Export 3MF' })).toBeVisible({
    timeout: 120_000,
  });
}
// each row's mix in words
const mixes = (page: Page) =>
  page
    .locator('.palette .row')
    .evaluateAll((els) =>
      els.map(
        (e) =>
          e
            .querySelector('[role="img"][aria-label*="percent"]')
            ?.getAttribute('aria-label') ?? 'pure',
      ),
    );
// estimates that start from now on wait for releaseEstimate
const holdEstimate = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as {
      __p3cHoldEstimate?: Promise<void>;
      __p3cReleaseEstimate?: () => void;
    };
    w.__p3cHoldEstimate = new Promise<void>(
      (r) => (w.__p3cReleaseEstimate = r),
    );
  });
// A new table also brings its print corrections, and their re-solve runs once, REOPT_DEBOUNCE_MS later (the notice
// is up before that). Page timers of one delay fire in the order they were set, so this one ends after it. Needed
// before accepting a forced change: the hook is in the notice's solve only, so a re-solve still pending would
// compute the unforced mixes over the accepted ones (without the hook the two solves are the same).
const reoptimized = (page: Page) =>
  page.evaluate(
    (ms) => new Promise<void>((r) => setTimeout(r, ms)),
    REOPT_DEBOUNCE_MS,
  );
// a table change after the export: swap the yellow, its re-bake finishes later and re-solves the colours
const swapYellow = async (page: Page) => {
  await openSetup(page);
  await page.getByRole('button', { name: /^Slot 3:/ }).click();
  await page.getByLabel('Search filaments').fill('Jade White');
  await expect(page.getByLabel('Search filaments')).toHaveValue('Jade White');
  await page
    .getByRole('button', { name: /Jade White/ })
    .first()
    .click();
  // the panel would cover the notice
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Setup' })).toBeHidden();
};
const releaseEstimate = (page: Page) =>
  page.evaluate(() =>
    (
      window as unknown as { __p3cReleaseEstimate: () => void }
    ).__p3cReleaseEstimate(),
  );

// the colour each palette row will print (the preview swatch)
const colours = (page: Page) =>
  page
    .locator('.palette .row')
    .evaluateAll((els) =>
      els.map(
        (e) =>
          (e.querySelectorAll('.ui-split > span[role="img"]')[1] as HTMLElement)
            .style.background,
      ),
    );
// the export dialog is modal: close it to reach the notice behind it (the notice waits there)
const closeExport = async (page: Page) => {
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Export 3MF' })).toHaveCount(0);
};

test('a table change after the export is offered, Apply takes it and asks to export again', async ({ page }) => {
  await openCmyAndExport(page, true);
  const notice = page.getByTestId('late-estimate');
  await closeExport(page);
  await swapYellow(page);
  await expect(notice).toContainText(/\d+ colours? (has|have) a better mix/, {
    timeout: 90_000,
  });
  // nothing changed on screen while the question is open
  const before = await colours(page);
  expect(before.length).toBe(3);
  await page.waitForTimeout(500);
  expect(await colours(page)).toEqual(before);
  await notice.getByRole('button', { name: 'Update and re-export' }).click();
  await expect(notice).toHaveCount(0);
  expect(await colours(page)).not.toEqual(before);
  // the export has to be opened again
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  await expect(page.getByRole('dialog', { name: 'Export 3MF' })).toBeVisible();
});

test('the notice waits for the finished estimate, and accepting it gives the mixes that are exported', async ({ page }) => {
  await openCmyAndExport(page, true);
  const notice = page.getByTestId('late-estimate');
  await closeExport(page);
  await holdEstimate(page);
  await swapYellow(page);
  // the quick preview of the new filament is on screen and the estimate runs (held)
  await expect(
    page.getByRole('button', { name: /^Setup: .*Updating/ }),
  ).toBeVisible();
  await page.waitForTimeout(4000);
  await expect(notice).toHaveCount(0);
  await releaseEstimate(page);
  await expect(notice).toContainText(/\d+ colours? (has|have) a better mix/, {
    timeout: 90_000,
  });
  const offered = Number((await notice.textContent())!.match(/\d+/)![0]);
  const before = await mixes(page);
  await reoptimized(page);
  await notice.getByRole('button', { name: 'Update and re-export' }).click();
  await expect(notice).toHaveCount(0);
  const accepted = await mixes(page);
  expect(accepted.filter((m, i) => m !== before[i])).toHaveLength(offered);
  // no estimate is left to wait for: one that started now would be held and the dialog would not open
  await holdEstimate(page);
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  await expect(page.getByRole('dialog', { name: 'Export 3MF' })).toBeVisible();
  expect(await mixes(page)).toEqual(accepted);
});

test('a table change after the export: Keep what you exported leaves the colours alone', async ({ page }) => {
  await openCmyAndExport(page, true);
  const notice = page.getByTestId('late-estimate');
  await closeExport(page);
  await swapYellow(page);
  await expect(notice).toBeVisible({ timeout: 90_000 });
  const before = await colours(page);
  await notice.getByRole('button', { name: 'Keep export' }).click();
  await expect(notice).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await colours(page)).toEqual(before);
});

test('the export waits for the full estimate, shows its progress, can be cancelled and then goes on', async ({ page }) => {
  await openCmy(page, false, true);
  const exportBtn = page.getByRole('button', { name: /^Export 3MF/ });
  await exportBtn.click();
  const wait = waitDialog(page);
  await expect(wait).toBeVisible();
  await expect(wait).toContainText(/Finishing your colours: \d+%/);
  await expect(page.getByRole('dialog', { name: 'Export 3MF' })).toHaveCount(0);
  await wait.getByRole('button', { name: 'Cancel export' }).click();
  await expect(wait).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Export 3MF' })).toHaveCount(0);
  // again: it waits, and when the estimate is released the export dialog opens with the finished estimate
  await exportBtn.click();
  await expect(wait).toBeVisible();
  await releaseEstimate(page);
  await expect(page.getByRole('dialog', { name: 'Export 3MF' })).toBeVisible({
    timeout: 120_000,
  });
  await expect(wait).toHaveCount(0);
});
