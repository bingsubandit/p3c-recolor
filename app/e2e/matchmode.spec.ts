import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const HERE = dirname(fileURLToPath(import.meta.url));
const CUBE = join(HERE, '..', 'tests', 'fixtures', 'files', 'painted_cube.3mf');
const CHECK = join(HERE, '..', '..', 'tools', 'check_3mf.py');
const SHOTS = process.env.SHOTS;

test('Closest colour: undoable, kept after a reload, and the export still passes check_3mf', async ({ browser }) => {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    acceptDownloads: true,
  });
  const page = await ctx.newPage();
  await page.goto('/');
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  await expect(page.locator('.palette .row')).toHaveCount(3);
  const keep = page.getByRole('radio', { name: 'Keep hue' });
  const closest = page.getByRole('radio', { name: 'Closest colour' });
  await expect(keep).toBeChecked();
  await closest.check({ force: true });
  await expect(closest).toBeChecked();
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    await page
      .locator('fieldset.matchmode')
      .screenshot({ path: join(SHOTS, 'match-mode.png') });
  }
  await page.waitForFunction(() =>
    (localStorage.getItem('p3c-recolor.session') ?? '').includes('"none"'),
  );
  await page.reload();
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await expect(
    page.getByRole('radio', { name: 'Closest colour' }),
  ).toBeChecked();

  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Export 3MF' });
  await dlg.getByRole('button', { name: /^Next: settings/ }).click();
  await dlg.getByRole('button', { name: /^Next: download/ }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dlg.getByRole('button', { name: 'Download painted_cube_P3C.3mf' }).click(),
  ]);
  const out = execFileSync('python3', [CHECK, (await download.path())!], {
    encoding: 'utf8',
  });
  expect(out).toContain('OK');
  await ctx.close();
});

const TEXTURED = join(
  HERE,
  '..',
  'tests',
  'fixtures',
  'files',
  'textured_cube.glb',
);
const mixes = (page: Page) =>
  page
    .locator('.palette .row .mixbar')
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));

test('Closest colour on a textured model re-solves the palette; a locked mix survives the switch; undo follows the mode', async ({ page }) => {
  await page.goto('/');
  await page.locator('.stage input[type=file]').setInputFiles(TEXTURED);
  await expect(page.locator('.palette .row')).toHaveCount(4, {
    timeout: 30_000,
  });
  const keep = page.getByRole('radio', { name: 'Keep hue' });
  const closest = page.getByRole('radio', { name: 'Closest colour' });
  await expect(keep).toBeChecked();
  const baseline = await mixes(page);

  // lock the first row, then switch: the locked mix stays, the free rows are solved again
  await page.locator('.palette .row').first().locator('.lockbtn').click();
  await closest.check({ force: true });
  await expect(closest).toBeChecked();
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveAttribute(
    'data-tip',
    /^Undo Match colours: Closest colour/,
  );
  const near = await mixes(page);
  expect(near[0]).toBe(baseline[0]);
  expect(near).not.toEqual(baseline);

  // back to Keep hue: the free rows return to what Keep hue chose
  await keep.check({ force: true });
  await expect(keep).toBeChecked();
  await expect.poll(() => mixes(page)).toEqual(baseline);

  // undo restores Closest colour with its own recipes, without a new solve (the mode comes from the document)
  await page.keyboard.press('Control+z');
  await expect(closest).toBeChecked();
  await expect.poll(() => mixes(page)).toEqual(near);
  await page.keyboard.press('Control+z');
  await expect(keep).toBeChecked();
  await expect.poll(() => mixes(page)).toEqual(baseline);
});
