import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { openCalibrate } from './helpers';

const FIX = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
);
// stage 3A: a set that is not CMYKW (four filaments, no white) goes through calibration setup and export
const SETUP = JSON.stringify({
  printers: [],
  sets: [
    {
      id: 'e2e-nowhite',
      name: 'Orange green violet black',
      filaments: [
        ['Orange', '#E8761A', 3],
        ['Leaf', '#2FA04A', 3],
        ['Violet', '#6A2FA0', 2],
        ['Jet Black', '#101010', 0.6],
      ].map(([name, hex, td], i) => ({ slot: i + 1, name, hex, td })),
    },
  ],
  printerId: 'bambu-p3c',
  setId: 'e2e-nowhite',
});

test('a set without white: the calibration setup and the export both say so', async ({ page }) => {
  await page.addInitScript((setup) => {
    if (!localStorage.getItem('seeded')) {
      localStorage.setItem('seeded', '1');
      localStorage.setItem('p3c-recolor.setup.v1', setup);
    }
  }, SETUP);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?calphotons=100');
  await page
    .locator('.stage input[type=file]')
    .setInputFiles(join(FIX, 'painted_cube.3mf'));
  await expect(page.locator('.palette .row')).toHaveCount(3);

  const cal = await openCalibrate(page);
  // the card is planned for the four filaments (no white): 9 colour patches, and the set says it needs paper in the photo
  await cal.getByRole('button', { name: 'About the card' }).click();
  await expect(cal.getByText(/9 colour patches in 2 rows/)).toBeVisible();
  await expect(cal.getByText('4 spools')).toBeVisible();
  await expect(cal.getByTestId('low-contrast-note')).toBeVisible();
  await cal.getByRole('button', { name: 'Close' }).click();
  await expect(cal).toBeHidden();

  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Export 3MF' });
  const warn = dlg.getByTestId('cl-no-white');
  await warn.getByRole('button').click();
  await expect(warn).toContainText('no white filament');
  await expect(warn).toContainText('instead of white');
  await expect(warn).not.toContainText(/role/i);
});
