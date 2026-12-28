// A message never lies over a dialog, wherever in the page the dialog is opened from, and is there again after it.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { openSetup } from './helpers';

const CUBE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
  'painted_cube.3mf',
);

/** Whether what is on top at the middle of the message belongs to the dialog layer. */
const underDialog = (page: Page) =>
  page.locator('.messages .message').evaluate((m) => {
    const r = m.getBoundingClientRect();
    const top = document.elementFromPoint(
      r.x + r.width / 2,
      r.y + r.height / 2,
    );
    return !!top?.closest('.overlay');
  });

/** Pick a command of the phone's one menu. */
async function command(page: Page, group: string, item: string) {
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  const entry = page.getByRole('menuitem', { name: item });
  if (!(await entry.isVisible()))
    await page.getByRole('menuitem', { name: group, exact: true }).click();
  await entry.click();
}

test('messages stay under every dialog on a phone, and the filament Save can be pressed', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?calphotons=100');
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  await expect(page.locator('.palette .row')).toHaveCount(3);
  // an error stays until it is dismissed
  await page.locator('.stage input[type=file]').setInputFiles({
    name: 'broken.3mf',
    mimeType: 'model/3mf',
    buffer: Buffer.from('not a zip'),
  });
  const message = page.locator('.messages .message');
  await expect(message).toBeVisible();

  const check = async (open: () => Promise<void>, name: RegExp) => {
    await open();
    const dialog = page.getByRole('dialog', { name });
    await expect(dialog).toBeVisible();
    await expect(message).toBeVisible();
    expect(await underDialog(page), `${name}`).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  };

  await check(() => command(page, 'File', 'Examples…'), /^Examples/);
  await check(() => command(page, 'File', 'Export 3MF…'), /^Export/);
  await check(
    () => command(page, 'Calibrate', 'Calibrate filaments…'),
    /calibrat/i,
  );
  await check(() => command(page, 'Help', 'Getting started'), /^Getting/);
  await check(() => command(page, 'Help', 'Credits and version'), /^Credits/);
  await check(
    async () => {
      await openSetup(page);
      await page.getByRole('button', { name: 'Clear…' }).click();
    },
    /^Clear/,
  );

  // the filament dialog is opened from the Setup panel, a positioned layer of its own
  await openSetup(page);
  await page.getByRole('button', { name: /^Slot 1:/ }).click();
  const picker = page.getByRole('dialog', { name: /^Filament for slot/ });
  await picker.getByRole('button', { name: 'Edit details' }).click();
  await expect(message).toBeVisible();
  expect(await underDialog(page)).toBe(true);
  await picker.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(picker).toBeHidden();
  await expect(message).toBeVisible();
});
