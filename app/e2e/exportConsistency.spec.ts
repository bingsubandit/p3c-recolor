import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { openPrinter } from './helpers';

test.setTimeout(180_000);

// Export from the partial bake, then the full estimate: what was exported is never changed silently.
// `?calphotons=100` keeps the bakes quick; `__p3cForceResolveChange` makes the finished estimate find a
// different recipe for one colour (the real estimate rarely does at 100 photons).
const FIX = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
);

async function openCmyAndExport(page: Page, force: boolean) {
  await page.addInitScript((forceChange) => {
    const w = window as unknown as {
      __p3cForceResolveChange?: boolean;
      __p3cHoldEstimate?: Promise<void>;
      __p3cReleaseEstimate?: () => void;
    };
    w.__p3cForceResolveChange = forceChange;
    // the full estimate waits, so the export is made from the partial bake
    w.__p3cHoldEstimate = new Promise<void>(
      (r) => (w.__p3cReleaseEstimate = r),
    );
  }, force);
  await page.goto('/?calphotons=100');
  await openPrinter(page);
  await page.getByRole('button', { name: 'Sets…' }).click();
  await page.getByRole('menuitem', { name: /^CMY \(3\)/ }).click();
  await expect(
    page.getByRole('button', { name: /^Slot 3: Yellow/ }),
  ).toBeVisible();
  await page
    .locator('input[type="file"]:not([accept*="json"])')
    .setInputFiles(join(FIX, 'painted_cube.3mf'));
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  await expect(page.getByRole('dialog', { name: 'Export 3MF' })).toBeVisible({
    timeout: 60_000,
  });
}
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
        (e) => (e.querySelectorAll('.sw')[1] as HTMLElement).style.background,
      ),
    );
// the export dialog is modal: close it to reach the notice behind it (the notice waits there)
const closeExport = async (page: Page) => {
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Export 3MF' })).toHaveCount(0);
};

test('export finishes before the full table; a forced change is offered, Apply takes it and asks to export again', async ({ page }) => {
  await openCmyAndExport(page, true);
  const notice = page.getByTestId('late-estimate');
  await releaseEstimate(page);
  await expect(notice).toContainText(
    /A finished estimate found a closer match for \d+ colours?\./,
    { timeout: 90_000 },
  );
  // nothing changed on screen while the question is open
  await closeExport(page);
  const before = await colours(page);
  expect(before.length).toBe(3);
  await page.waitForTimeout(500);
  expect(await colours(page)).toEqual(before);
  await notice
    .getByRole('button', { name: /^Apply \(you'll need to export again\)/ })
    .click();
  await expect(notice).toHaveCount(0);
  expect(await colours(page)).not.toEqual(before);
  // the export has to be opened again
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  await expect(page.getByRole('dialog', { name: 'Export 3MF' })).toBeVisible();
});

test('export finishes before the full table; Keep what you exported leaves the colours alone', async ({ page }) => {
  await openCmyAndExport(page, true);
  const notice = page.getByTestId('late-estimate');
  await releaseEstimate(page);
  await expect(notice).toBeVisible({ timeout: 90_000 });
  await closeExport(page);
  const before = await colours(page);
  await notice.getByRole('button', { name: 'Keep what you exported' }).click();
  await expect(notice).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await colours(page)).toEqual(before);
});
