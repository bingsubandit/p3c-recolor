import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { newSet, openSetup } from './helpers';

const CUBE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
  'painted_cube.3mf',
);

// While a stored setup loads, the setup chip and its warning appear once, where they stay, and a press on the
// chip is not lost to a part of it being replaced.

for (const [device, size, model] of [
  ['desktop', { width: 1280, height: 720 }, false],
  ['desktop with a model', { width: 1280, height: 720 }, true],
  ['phone', { width: 390, height: 844 }, false],
  ['phone with a model', { width: 390, height: 844 }, true],
] as const) {
  test(`${device}: the chip and the warning do not move during a load`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.addInitScript(() => {
      const seen = new Set<string>();
      (window as unknown as { seen: Set<string> }).seen = seen;
      const look = () => {
        for (const sel of ['.setupchip', '.warnchip']) {
          const el = document.querySelector(sel);
          if (!el || getComputedStyle(el).visibility === 'hidden') continue;
          const r = el.getBoundingClientRect();
          seen.add(
            [sel, r.x, r.y, r.width, r.height]
              .map((v) => (typeof v === 'number' ? Math.round(v) : v))
              .join(' '),
          );
        }
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    // slow enough for the estimate's progress to be on screen
    await page.goto('/');
    await openSetup(page);
    await newSet(page, 'CMY');
    // one PETG spool among PLA ones, so that there is a warning
    await page.getByRole('button', { name: /^Slot 3:/ }).click();
    await page.getByRole('button', { name: 'Custom filament…' }).click();
    await page.getByLabel('Filament name').fill('Yellow PETG');
    await page.getByLabel('Filament material').selectOption('PETG');
    await page.getByLabel('Filament colour', { exact: true }).fill('#f4ee2a');
    await page
      .getByRole('dialog', { name: /^Filament for slot/ })
      .getByRole('button', { name: 'Save', exact: true })
      .click();
    await expect(page.locator('.topbar .warnchip')).toBeVisible();
    if (model) {
      await page
        .locator('input[type="file"]:not([accept*="json"])')
        .setInputFiles(CUBE);
      await expect(page.locator('.palette .row')).toHaveCount(3);
      // the session is saved a moment after the change
      await page.waitForTimeout(1500);
    }
    await page.reload();
    const chip = page.getByTestId('setup-chip');
    await expect(chip).toContainText(/Updating \d\d%/, { timeout: 90_000 });
    const seen = await page.evaluate(() => [
      ...(window as unknown as { seen: Set<string> }).seen,
    ]);
    expect(seen.map((s) => s.split(' ')[0]).sort()).toEqual([
      '.setupchip',
      '.warnchip',
    ]);

    // the pointer over any part of the chip presses the button itself
    const spool = (await chip.locator('.spools .spool').first().boundingBox())!;
    expect(
      await page.evaluate(
        ([x, y]) =>
          document.elementFromPoint(x, y)?.getAttribute('data-testid'),
        [spool.x + spool.width / 2, spool.y + spool.height / 2],
      ),
    ).toBe('setup-chip');
  });
}
