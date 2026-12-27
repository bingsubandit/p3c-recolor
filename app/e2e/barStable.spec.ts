import { expect, test } from '@playwright/test';
import { newSet, openSetup } from './helpers';

// While a stored setup loads, the setup chip and its warning appear once, where they stay, and a press on the
// chip is not lost to a part of it being replaced.

for (const [device, size] of [
  ['desktop', { width: 1280, height: 720 }],
  ['phone', { width: 390, height: 844 }],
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
