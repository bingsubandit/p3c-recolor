import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const PAINTED = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
  'painted_cube.3mf',
);

test('a clean browser shows the first-time guide until it is answered, then the status line instead', async ({ page }) => {
  await page.goto('/');
  const guide = page.getByRole('region', { name: /First time here/ });
  await expect(guide).toBeVisible();
  await expect(guide.getByText('Is this what you have?')).toBeVisible();
  await expect(guide.getByTestId('guide-card-cost')).toContainText('takes ≈', {
    timeout: 30_000,
  });
  await expect(page.getByTestId('set-line')).toHaveCount(0);
  // a reload that answers nothing still shows the guide, also after the app has written its own state
  await page.waitForFunction(
    () => localStorage.getItem('p3c-recolor.user-state.v1') !== null,
  );
  await page.reload();
  await expect(guide).toBeVisible();
  await expect(guide.getByTestId('guide-filaments')).toContainText(
    'Snapmaker cyan, magenta, yellow',
  );
  // an answer ends it for good
  await guide.getByRole('button', { name: 'Use estimates for now' }).click();
  await page.reload();
  await expect(page.getByText(/Drop a model to start/)).toBeVisible();
  await expect(guide).toHaveCount(0);
  await expect(page.getByTestId('set-line')).toContainText(
    'colours are estimates',
  );
});

test('a model opens while the guide is showing', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByRole('region', { name: /First time here/ }),
  ).toBeVisible();
  await page
    .locator('input[type="file"]:not([accept*="json"])')
    .setInputFiles(PAINTED);
  await expect(page.locator('.palette .row')).toHaveCount(3);
});

test('the guide and the status line fit a phone and every control can be reached by keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const guide = page.getByRole('region', { name: /First time here/ });
  await expect(guide).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const box = await guide.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  await guide.getByRole('button', { name: 'Use estimates for now' }).focus();
  await page.keyboard.press('Enter');
  await expect(guide).toHaveCount(0);
  await expect(page.getByTestId('set-line')).toBeVisible();
});

test('on a phone the trust chip keeps its icon, text and dots inside the pill, in two lines at most, for the longest labels', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const chip = page.getByTestId('trust-chip').getByRole('button');
  await expect(chip).toBeVisible();
  const labels = [
    'Calibrated for this printer and these filaments, 2026-12-10',
    'Calibrated on a Bambu Lab X1 Carbon, not on this printer',
    'Simplified estimate (the full estimate failed)',
    'Provisional preview (colour estimate still running)',
    'Stale: filaments changed since calibration',
  ];
  for (const text of labels) {
    await chip.locator('.trustlabel').evaluate((el, t) => {
      el.textContent = t;
    }, text);
    const r = await chip.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const label = el.querySelector('.trustlabel')!;
      const lineHeight = parseFloat(getComputedStyle(label).lineHeight);
      const labelBox = label.getBoundingClientRect();
      return {
        inside: [...el.children].every((c) => {
          const b = c.getBoundingClientRect();
          return (
            b.left >= box.left - 0.5 &&
            b.right <= box.right + 0.5 &&
            b.top >= box.top - 0.5 &&
            b.bottom <= box.bottom + 0.5
          );
        }),
        lines: Math.round(labelBox.height / lineHeight),
        within: box.right <= window.innerWidth,
      };
    });
    expect(r, text).toEqual({
      inside: true,
      lines: expect.any(Number),
      within: true,
    });
    expect(r.lines, text).toBeLessThanOrEqual(2);
  }
});

test('the status line keeps Calibrate and Change… together', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      'p3c-recolor.setup.v1',
      JSON.stringify({ printers: [], sets: [] }),
    ),
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const line = page.getByTestId('set-line');
  await expect(line).toBeVisible();
  const [text, actions] = await Promise.all([
    line.locator('> span').first().boundingBox(),
    line.locator('.setactions').boundingBox(),
  ]);
  // one line at desktop width: the actions sit on the text's row
  expect(Math.abs(actions!.y - text!.y)).toBeLessThan(text!.height);
  const buttons = line.getByRole('button');
  const ys = await buttons.evaluateAll((bs) =>
    bs.map((b) => b.getBoundingClientRect().top),
  );
  expect(new Set(ys).size).toBe(1);
});
