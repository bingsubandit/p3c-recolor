import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { pickMenu } from './helpers';

const FIX = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
);
const upload = (page: Page, name: string) =>
  page
    .locator('input[type="file"]:not([accept*="json"])')
    .setInputFiles(join(FIX, name));

/** Wait until the debounced autosave wrote a session satisfying `pred`. */
const saved = (page: Page, pred: (s: Record<string, any>) => boolean) =>
  page.waitForFunction((src) => {
    try {
      const s = JSON.parse(
        localStorage.getItem('p3c-recolor.session') ?? 'null',
      );
      return !!s && (0, eval)(src)(s);
    } catch {
      return false;
    }
  }, pred.toString());

const panelWidth = (page: Page) =>
  page
    .locator('main')
    .evaluate((m) =>
      parseInt(getComputedStyle(m).getPropertyValue('--panel-w')),
    );

test('state survives a reload; clearing the model survives a reload too', async ({ page }) => {
  await page.goto('/');
  await upload(page, 'painted_cube.3mf');
  await expect(page.locator('.palette .row')).toHaveCount(3);

  // change: hide the first row, lock the second, painted view, wider panel (keyboard)
  const rows = page.locator('.palette .row');
  await rows.nth(0).getByRole('button', { name: 'Hide colour' }).click();
  await rows.nth(1).getByRole('button', { name: 'Keep this mix' }).click();
  await page.getByRole('button', { name: 'Model', exact: true }).click();
  // the inspector and its splitter are there while a colour is selected
  await rows.nth(1).locator('.rowhead').click();
  const w0 = await panelWidth(page);
  await page.getByRole('separator', { name: 'Resize side panel' }).focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
  expect(await panelWidth(page)).toBe(w0 + 48);
  await saved(
    page,
    (s) =>
      s.project?.hidden?.length === 1 &&
      s.project.palette.locked.length === 1 &&
      s.prefs.mode === 'painted' &&
      s.prefs.panelWidth > 344,
  );

  await page.reload();
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await expect(
    page
      .locator('.palette .row')
      .nth(0)
      .getByRole('button', { name: 'Show colour' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page
      .locator('.palette .row')
      .nth(1)
      .getByRole('button', { name: 'Keep this mix' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByRole('button', { name: 'Model', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  expect(await panelWidth(page)).toBe(w0 + 48);

  // clear the model: gone after a reload, the panel width (a global pref) stays
  await pickMenu(page, 'File', /^Close model/);
  await expect(page.getByText(/Drop a model to start/)).toBeVisible();
  await saved(page, (s) => s.project === null);
  await page.reload();
  await expect(page.getByText(/Drop a model to start/)).toBeVisible();
  await expect(page.locator('.palette .row')).toHaveCount(0);
  const blobs = await page.evaluate(
    () =>
      new Promise<number>((res) => {
        const r = indexedDB.open('p3c-recolor');
        r.onsuccess = () => {
          const g = r.result.transaction('blobs').objectStore('blobs').count();
          g.onsuccess = () => res(g.result);
        };
      }),
  );
  expect(blobs).toBe(0);
  // stored preferences are applied after startup, and nothing on the empty screen marks that moment
  await expect.poll(() => panelWidth(page)).toBe(w0 + 48);
});

test('corrupt stored state starts clean without errors', async ({ page }) => {
  const errs: string[] = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript(() => {
    if (!localStorage.getItem('seeded')) {
      localStorage.setItem('seeded', '1');
      localStorage.setItem(
        'p3c-recolor.session',
        '{"v":1,"prefs":{"panelWidth":"wide"},"project":{"name":5}}',
      );
    }
  });
  await page.goto('/');
  await expect(page.getByText(/Drop a model to start/)).toBeVisible();
  expect(errs).toEqual([]);
});

test('splitter: drag resizes the inspector within limits, double-click resets', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await upload(page, 'painted_cube.3mf');
  await page.locator('.palette .row .rowhead').first().click();
  const sep = page.getByRole('separator', { name: 'Resize side panel' });
  const box = (await sep.boundingBox())!;
  const w0 = await panelWidth(page);
  await page.mouse.move(box.x + 3, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x - 100, box.y + 200, { steps: 5 });
  await page.mouse.up();
  expect(await panelWidth(page)).toBeGreaterThan(w0 + 90);
  await page.mouse.move(box.x - 100 + 3, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(5, box.y + 200, { steps: 5 });
  await page.mouse.up();
  expect(await panelWidth(page)).toBe(720);
  await sep.dblclick();
  expect(await panelWidth(page)).toBe(344);
});

test('selecting a row highlights it; the eye hides it', async ({ page }) => {
  await page.goto('/');
  await upload(page, 'painted_cube.3mf');
  const row = page.locator('.palette .row').nth(1);
  await row.locator('.rowhead').click();
  await expect(row).toHaveClass(/active/);
  await row.getByRole('button', { name: 'Hide colour' }).click();
  await expect(row).toHaveClass(/hid/);
  await row.getByRole('button', { name: 'Show colour' }).click();
  await expect(row).not.toHaveClass(/hid/);
});
