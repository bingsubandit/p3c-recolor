import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { loadCube } from './helpers';

const HERE = dirname(fileURLToPath(import.meta.url));
const PHOTO = join(
  HERE,
  '..',
  'tests',
  'fixtures',
  'files',
  'synth_swatch.png',
);
const SHOTS = process.env.SHOTS;

const menu = async (page: Page, item: RegExp) => {
  // on a phone the menu bar is folded behind one button
  const folded = page.getByRole('button', { name: 'Menu', exact: true });
  if (await folded.isVisible()) await folded.click();
  await page.getByRole('menuitem', { name: 'Calibrate' }).click();
  await page.getByRole('menuitem', { name: item }).click();
};

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page
    .getByTestId('swatch-source')
    .evaluate((e) => e.previousElementSibling?.scrollIntoView());
  await page.screenshot({ path: join(SHOTS, `swatch-${name}.png`) });
}

for (const [device, viewport] of [
  ['desktop', { width: 1440, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const)
  test(`a photo is read against the printed swatch after the palette changed (${device})`, async ({ browser }) => {
    const ctx = await browser.newContext({
      viewport,
      deviceScaleFactor: 2,
      acceptDownloads: true,
    });
    const page = await ctx.newPage();
    await loadCube(page, '/');
    const dlg = page.getByRole('dialog', { name: 'Calibrate' });

    await menu(page, /Photograph a printed swatch/);
    await expect(dlg.getByTestId('swatch-unsaved')).toBeVisible();
    await shot(page, `unsaved-${device}`);
    await dlg.getByRole('button', { name: 'Close' }).click();

    const files: string[] = [];
    page.on('download', async (d) => {
      if (d.suggestedFilename().endsWith('.md'))
        files.push(readFileSync((await d.path())!, 'utf8'));
    });
    await menu(page, /Print a swatch of this model/);
    await expect.poll(() => files.length).toBe(1);
    const printed = [...files[0].matchAll(/^\| \d+ \|.*?\| ([^|]*%) \(/gm)].map(
      (m) => m[1],
    );
    expect(printed).toHaveLength(3);

    // another mix for the first colour: the palette's own swatch now differs
    await page.locator('.palette .row .rowhead').first().click();
    const sliders = page.locator('.custommix input[type="range"]');
    let raised = -1;
    for (let i = 0; i < 5 && raised < 0; i++)
      if (
        (await sliders.nth(i).inputValue()) === '0' &&
        (await sliders.nth(i).isEnabled())
      )
        raised = i;
    await sliders.nth(raised).fill('25');
    await expect(sliders.nth(raised)).toHaveValue('25');
    await page.keyboard.press('Escape');

    await menu(page, /Photograph a printed swatch/);
    await expect(dlg.getByTestId('swatch-source')).toContainText('3 mixes');
    await expect(dlg.getByTestId('swatch-unsaved')).toHaveCount(0);
    await shot(page, `saved-${device}`);
    await dlg.getByLabel('Choose photo').setInputFiles(PHOTO);
    const rows = dlg
      .getByRole('table', { name: 'Swatch measurements' })
      .locator('tbody tr');
    await expect(rows).toHaveCount(3);
    const read = await rows.locator('td:nth-child(2)').allTextContents();
    expect([...read].sort()).toEqual([...printed].sort());
    await dlg.getByRole('button', { name: 'Apply measured colours' }).click();
    await expect(dlg.getByText(/3 measured colours recorded/)).toBeVisible();
    // the re-solve leaves the printed mixes and the readings as they were
    expect(await rows.locator('td:nth-child(2)').allTextContents()).toEqual(
      read,
    );
    await ctx.close();
  });
