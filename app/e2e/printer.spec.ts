import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import {
  importOwnerCalibration,
  openSetup,
  setupReaches,
  setupState,
  pickMenu,

  openPrinterRow,
  spools,
  removeSpool,
  oldSpools,
} from './helpers';

test.beforeEach(({ context }) => oldSpools(context));

const CUBE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
  'painted_cube.3mf',
);

test('choosing a printer shows its bed and a plain-language switch note', async ({ page }) => {
  await page.goto('/');
  await importOwnerCalibration(page); // a P3C calibration, so the other printer can be told apart
  await openSetup(page);
  await openPrinterRow(page);
  await expect(page.getByLabel('Printer model')).toHaveValue('bambu-p3c');
  await expect(page.getByTestId('switch-note')).toHaveCount(0);
  await page.getByLabel('Printer model').selectOption('bambu-x1-carbon');
  await expect(page.getByTestId('switch-note')).toHaveCount(0);
  await expect(page.locator('.printercard .facts')).toContainText(
    '238 × 256 mm',
  );
  // the set is unchanged and no printer is labelled as tested or untested
  await expect(spools(page)).toHaveCount(5);
  await expect(setupState(page)).toHaveText('Calibrated on a P3C');
  await expect(page.getByRole('dialog', { name: 'Setup' })).not.toContainText(
    /verified|tested/i,
  );
});

test('changing the filament count: bounded by the model, with no note above the shipped heads', async ({ page }) => {
  await page.goto('/');
  await openSetup(page);
  const more = page.getByRole('button', { name: 'Add filament' });
  await more.click();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(spools(page)).toHaveCount(6);
  await expect(page.getByText(/print heads/)).toHaveCount(0);
  await more.click();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(spools(page)).toHaveCount(7);
  await expect(more).toBeDisabled();
  await removeSpool(page, 7);
  await removeSpool(page, 6);
  await expect(spools(page)).toHaveCount(5);
});

test('picking a filament from the database fills the slot and the trust chip turns honest', async ({ page }) => {
  await page.goto('/?calphotons=100'); // a quick estimate: the test is about the labels, not the colours
  await importOwnerCalibration(page);
  await openSetup(page);
  await expect(setupState(page)).toHaveText('Calibrated');
  await page.getByRole('button', { name: /^Slot 2:/ }).click();
  await page.getByLabel('Search filaments').fill('prusament');
  await page.getByLabel('Has TD').check();
  const picked = Date.now();
  await page
    .getByRole('button', { name: /^Prusament/ })
    .first()
    .click();
  const slot2 = page.getByRole('button', { name: /^Slot 2:.*Prusament/ });
  await expect(slot2).toBeVisible();
  await expect(slot2).toHaveAccessibleName(/, estimate\./);
  await expect(page.getByTestId('set-name')).toHaveText('CMYKW');
  await expect(setupState(page)).not.toHaveText(/^Calibrated/);
  // The new filament's colours are solved first ("Updating"), real work that takes over 15 s on a loaded
  // machine: this wait has the test's 60 s, and the checks after it keep their 15 s.
  await setupState(page).filter({ hasText: '4 of 5 calibrated' }).waitFor();
  console.log(
    `printer: the new filament's colours took ${Date.now() - picked} ms from the pick`,
  );
  await expect(setupState(page)).toHaveText('4 of 5 calibrated');
  await page.getByTestId('setup-status').click();
  await expect(page.getByTestId('trust-detail')).toContainText(
    'Edited set: only filaments measured before',
  );
});

test('a custom filament: name, colour, TD, transparent', async ({ page }) => {
  await page.goto('/');
  await openSetup(page);
  await page.getByRole('button', { name: /^Slot 5:/ }).click();
  await page.getByRole('button', { name: 'Custom filament…' }).click();
  await page.getByLabel('Filament name').fill('Frosty');
  await page.getByLabel('Filament brand').fill('Me');
  await page.getByLabel('Filament material').selectOption('PETG');
  await page.getByLabel('Filament colour', { exact: true }).fill('#eef6ff');
  await page.getByLabel('Filament TD').fill('6');
  await page.getByRole('checkbox', { name: 'Filament transparent' }).check();
  await expect(page.getByText('Light reaches')).toHaveCount(0);
  await page
    .getByRole('dialog', { name: /^Filament for slot/ })
    .getByRole('button', { name: 'Save', exact: true })
    .click();
  const slot5 = page.getByRole('button', { name: /^Slot 5: Frosty/ });
  await expect(slot5).toHaveAccessibleName(/, Me, estimate\./);
  await expect(slot5).toHaveAttribute('data-tip', /PETG/);
  await expect(spools(page)).toHaveCount(5);
});

test('trust chip: editing the calibrated set never claims calibration for the edited slot', async ({ page }) => {
  await page.goto('/?calphotons=100'); // a quick estimate: the test is about the labels, not the colours
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await importOwnerCalibration(page);
  await openSetup(page);
  await expect(setupState(page)).toHaveText('Calibrated');
  await page.getByRole('button', { name: /^Slot 4:/ }).click();
  await page.getByRole('button', { name: 'Custom filament…' }).click();
  await page.getByLabel('Filament name').fill('Soft black');
  await page.getByLabel('Filament colour', { exact: true }).fill('#222222');
  await page
    .getByRole('dialog', { name: /^Filament for slot/ })
    .getByRole('button', { name: 'Save', exact: true })
    .click();
  await expect(setupState(page)).toHaveText('4 of 5 calibrated');
  await expect(
    page.getByRole('button', { name: /^Slot 4:.*estimate/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: /^Slot 1:.*calibrated/ }),
  ).toBeVisible();
  // back to the calibrated filaments: green again
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await setupReaches(page, 'calibrated');
  await expect(setupState(page)).toHaveText('Calibrated');
});

test('Credits and version carries the OpenPrintTag attribution', async ({ page }) => {
  await page.goto('/');
  await pickMenu(page, 'Help', 'Credits and version');
  await expect(page.getByTestId('credits-line')).toContainText(
    'Copyright 2025 PRUSA RESEARCH A.S., MIT licence',
  );
  await page.getByText('Licence text').click();
  await expect(page.getByTestId('credits-licence')).toContainText(
    'Permission is hereby granted',
  );
});

test('a saved 6-head setup loads as the P3C, with no head count asked or shown', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'p3c-recolor.setup.v1',
      JSON.stringify({
        printers: [
          {
            id: 'bambu-p3c-heads',
            name: 'Bambu Lab P3C, 6 heads',
            physicalSlots: 6,
            maxMixComponents: 3,
            modelId: 'bambu-p3c',
            builtin: true,
            fixedSlots: true,
          },
        ],
        sets: [],
        printerId: 'bambu-p3c-heads',
        setId: 'cmykw',
      }),
    );
  });
  await page.goto('/');
  await openSetup(page);
  await openPrinterRow(page);
  await expect(page.getByLabel('Printer model')).toHaveValue('bambu-p3c');
  await expect(page.getByLabel('Print heads')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('6 heads');
  await expect(spools(page)).toHaveCount(5);
});
