import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import {
  importOwnerCalibration,
  openHeadsAdvanced,
  openPrinter,
} from './helpers';

const CUBE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
  'painted_cube.3mf',
);

const trust = (page: Page) => page.getByTestId('trust-chip');

test('choosing a printer shows its bed and a plain-language switch note', async ({ page }) => {
  await page.goto('/');
  await importOwnerCalibration(page); // a P3C calibration, so the other printer can be told apart
  await openPrinter(page);
  await expect(page.getByLabel('Printer model')).toHaveValue('bambu-p3c');
  await expect(page.getByTestId('switch-note')).toContainText('own print head');
  await page.getByLabel('Printer model').selectOption('bambu-x1-carbon');
  await expect(page.getByTestId('switch-note')).toContainText(
    'One nozzle prints every colour',
  );
  await expect(page.locator('.printercard .facts')).toContainText(
    '238 × 256 mm',
  );
  // the set is unchanged and no printer is labelled as tested or untested
  await expect(page.getByTestId('filament-count')).toHaveText('5');
  await expect(trust(page)).toContainText(
    'Calibrated on a P3C, not on this printer',
  );
  await expect(
    page.getByRole('dialog', { name: 'Printer and filaments' }),
  ).not.toContainText(/verified|tested/i);
});

test('changing the filament count: bounded by the model, with a note above the shipped heads', async ({ page }) => {
  await page.goto('/');
  await openPrinter(page);
  const more = page.getByRole('button', { name: 'More filaments' });
  await more.click();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByTestId('filament-count')).toHaveText('6');
  await expect(page.getByTestId('above-shipped')).toContainText(
    'comes with 5 print heads',
  );
  await more.click();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByTestId('filament-count')).toHaveText('7');
  await expect(more).toBeDisabled();
  await page.getByRole('button', { name: 'Fewer filaments' }).click();
  await page.getByRole('button', { name: 'Fewer filaments' }).click();
  await expect(page.getByTestId('filament-count')).toHaveText('5');
  await expect(page.getByTestId('above-shipped')).toHaveCount(0);
});

test('picking a filament from the database fills the slot and the trust chip turns honest', async ({ page }) => {
  await page.goto('/?calphotons=100'); // a quick estimate: the test is about the labels, not the colours
  await importOwnerCalibration(page);
  await openPrinter(page);
  await expect(trust(page)).toContainText('Calibrated for this printer');
  await page.getByRole('button', { name: /^Slot 2:/ }).click();
  await page.getByLabel('Search filaments').fill('prusament');
  await page.getByLabel('Has TD').check();
  await page
    .getByRole('button', { name: /^Prusament/ })
    .first()
    .click();
  const slot2 = page.getByRole('button', { name: /^Slot 2:.*Prusament/ });
  await expect(slot2).toBeVisible();
  await expect(slot2).toContainText('estimate');
  await expect(page.getByTestId('set-name')).toContainText('Your set');
  await expect(trust(page)).not.toContainText(/^Calibrated/);
  await expect(trust(page)).toContainText(
    'Partly calibrated: 1 filament estimated',
  );
  await trust(page).getByRole('button').click();
  await expect(trust(page)).toContainText('You changed this set');
});

test('a custom filament: name, colour, TD, see-through', async ({ page }) => {
  await page.goto('/');
  await openPrinter(page);
  await page.getByRole('button', { name: /^Slot 5:/ }).click();
  await page.getByRole('button', { name: 'Custom filament…' }).click();
  await page.getByLabel('Filament name').fill('Frosty');
  await page.getByLabel('Filament brand').fill('Me');
  await page.getByLabel('Filament material').selectOption('PETG');
  await page.getByLabel('Filament colour', { exact: true }).fill('#eef6ff');
  await page.getByLabel('Filament TD').fill('6');
  await page.getByLabel('Filament see-through').selectOption('tinted');
  await page.getByLabel('Filament attenuation').fill('2');
  await page.getByRole('button', { name: 'Use this filament' }).click();
  const slot5 = page.getByRole('button', { name: /^Slot 5: Frosty/ });
  await expect(slot5).toContainText('Me · PETG');
  await expect(slot5).toContainText('estimate');
  await expect(page.getByTestId('filament-count')).toHaveText('5');
});

test('trust chip: editing the calibrated set never claims calibration for the edited slot', async ({ page }) => {
  await page.goto('/?calphotons=100'); // a quick estimate: the test is about the labels, not the colours
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await importOwnerCalibration(page);
  await openPrinter(page);
  await expect(trust(page)).toContainText(
    'Calibrated for this printer and these filaments',
  );
  await page.getByRole('button', { name: /^Slot 4:/ }).click();
  await page.getByRole('button', { name: 'Custom filament…' }).click();
  await page.getByLabel('Filament name').fill('Soft black');
  await page.getByLabel('Filament colour', { exact: true }).fill('#222222');
  await page.getByRole('button', { name: 'Use this filament' }).click();
  await expect(trust(page)).toContainText(
    'Partly calibrated: 1 filament estimated',
  );
  await expect(
    page.getByRole('button', { name: /^Slot 4:.*estimate/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: /^Slot 1:.*calibrated/ }),
  ).toBeVisible();
  // back to the calibrated set: green again
  await page.getByRole('button', { name: 'Sets…' }).click();
  await page.getByRole('menuitem', { name: /^CMYKW starter set/ }).click();
  await expect(trust(page)).toContainText(
    'Calibrated for this printer and these filaments',
  );
});

test('credits popover carries the OpenPrintTag attribution', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Credits' }).click();
  await expect(page.getByTestId('credits-line')).toContainText(
    'Copyright 2025 PRUSA RESEARCH A.S., MIT licence',
  );
  await page.getByText('Licence text').click();
  await expect(page.getByTestId('credits-licence')).toContainText(
    'Permission is hereby granted',
  );
});

test('P3C head count and per-slot "use for colours": any N', async ({ page }) => {
  await page.goto('/');
  await openPrinter(page);
  const heads = page.getByLabel('Print heads');
  await expect(heads).toHaveValue('5');
  // all-colour profile: the Advanced disclosure is closed
  await expect(
    page
      .getByTestId('heads-advanced')
      .evaluate((e) => (e as HTMLDetailsElement).open),
  ).resolves.toBe(false);
  await expect(page.getByLabel('Slot 6 use for colours')).toHaveCount(0);
  await heads.fill('6');
  // a non-colour head opens the disclosure so it can be seen
  await expect(page.getByTestId('heads-advanced')).toHaveJSProperty(
    'open',
    true,
  );
  // a head beyond the filament count starts as "not for colour": five colours fit, a sixth filament does not
  await expect(page.getByLabel('Slot 6 use for colours')).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(page.getByTestId('filament-count')).toHaveText('5');
  await expect(
    page.getByRole('button', { name: 'More filaments' }),
  ).toBeDisabled();
  await openHeadsAdvanced(page);
  await page.getByLabel('Slot 6 use for colours').click();
  await expect(page.getByLabel('Slot 6 use for colours')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(
    page.getByRole('button', { name: 'More filaments' }),
  ).toBeEnabled();
  await heads.fill('8');
  await expect(page.getByLabel('Slot 8 use for colours')).toBeVisible();
  await heads.fill('5');
  await expect(page.getByTestId('filament-count')).toHaveText('5');
});

test('a saved profile with a non-colour head opens the Advanced heads disclosure', async ({ page }) => {
  await page.goto('/');
  await openPrinter(page);
  await page.getByLabel('Print heads').fill('6');
  await page.reload();
  await openPrinter(page);
  await expect(page.getByTestId('heads-advanced')).toHaveJSProperty(
    'open',
    true,
  );
  await expect(page.getByLabel('Slot 6 use for colours')).toBeVisible();
});
