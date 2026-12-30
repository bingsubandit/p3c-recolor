import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { loadCube, pickMenu, searchCard } from './helpers';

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

    await pickMenu(page, 'Calibrate', /Photograph a printed swatch/);
    await expect(dlg.getByTestId('swatch-unsaved')).toBeVisible();
    // the mixes of the palette's own swatch: the ones the download below prints
    const printed = await dlg
      .getByRole('table', { name: 'Mixes assumed on the swatch' })
      .locator('tbody td:nth-child(3)')
      .allTextContents();
    expect(printed).toHaveLength(3);
    await shot(page, `unsaved-${device}`);
    await dlg.getByRole('button', { name: 'Close' }).click();

    const download = page.waitForEvent('download');
    await pickMenu(page, 'Calibrate', /Print a swatch/);
    expect((await download).suggestedFilename()).toMatch(/_swatch\.3mf$/);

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

    await pickMenu(page, 'Calibrate', /Photograph a printed swatch/);
    await expect(dlg.getByTestId('swatch-source')).toContainText('3 mixes');
    await expect(dlg.getByTestId('swatch-unsaved')).toHaveCount(0);
    await shot(page, `saved-${device}`);
    await searchCard(dlg, () =>
      dlg.getByLabel('Choose photo').setInputFiles(PHOTO),
    );
    await expect(dlg.getByTestId('card-found')).toBeVisible();
    await dlg.getByRole('button', { name: 'Next', exact: true }).click();
    const rows = dlg
      .getByRole('table', { name: 'Swatch measurements' })
      .locator('tbody tr');
    await expect(rows).toHaveCount(3);
    const read = await rows.locator('td:nth-child(2)').allTextContents();
    expect([...read].sort()).toEqual([...printed].sort());
    // the fixture photo is not of this palette's colours
    await dlg.getByLabel(/patches are right/).check();
    await dlg.getByRole('button', { name: 'Apply measured colours' }).click();
    await expect(dlg.getByText(/3 colours recorded/)).toBeVisible();
    // the photo and its reading are kept with the corrections, also over a reload
    const kept = () =>
      page.evaluate(
        () =>
          new Promise<string[]>((resolve, reject) => {
            const open = indexedDB.open('p3c-recolor');
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
              const all = open.result
                .transaction('kv')
                .objectStore('kv')
                .getAllKeys();
              all.onsuccess = () => {
                open.result.close();
                resolve(
                  (all.result as string[]).filter((k) => k.includes('swatch')),
                );
              };
            };
          }),
      );
    await expect.poll(async () => (await kept()).length).toBe(2);
    // the re-solve leaves the printed mixes and the readings as they were
    expect(await rows.locator('td:nth-child(2)').allTextContents()).toEqual(
      read,
    );
    await page.reload();
    await page.waitForLoadState('networkidle');
    expect(await kept()).toHaveLength(2);
    await ctx.close();
  });
