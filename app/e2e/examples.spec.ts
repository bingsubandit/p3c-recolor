import { expect, test, type Page } from '@playwright/test';
import { openSetup, pickMenu, setupReaches } from './helpers';

const NAMES = [
  'Lighthouse',
  'Slopes',
  'Colours',
  'Details',
  'Window',
  'Beach ball',
];
const rows = (page: Page) => page.locator('.palette .row');
const tiles = (page: Page) =>
  page.getByRole('group', { name: 'Examples' }).getByRole('button');

for (const [screen, width, height] of [
  ['desktop', 1440, 900],
  ['phone', 390, 844],
] as const)
  test(`${screen}: every example is a picture tile on the start page, the lighthouse first`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await expect(tiles(page)).toHaveText(NAMES);
    for (const img of await tiles(page).locator('img').all())
      expect(
        await img.evaluate((el: HTMLImageElement) =>
          el.decode().then(() => el.naturalWidth),
        ),
      ).toBeGreaterThan(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
    await tiles(page).filter({ hasText: 'Slopes' }).click();
    await expect(rows(page)).toHaveCount(4);
  });

test('File > Examples replaces the open model in one undo step', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Window' }).click();
  await expect(rows(page)).toHaveCount(2);
  await pickMenu(page, 'File', 'Examples…');
  const dialog = page.getByRole('dialog', { name: 'Examples' });
  await dialog.getByRole('button', { name: 'Colours' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(rows(page)).toHaveCount(16);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(rows(page)).toHaveCount(2);
});

test('the textured example opens through the texture path', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Beach ball' }).click();
  await expect(rows(page).nth(3)).toBeVisible({ timeout: 40_000 });
});

/** Window with SUNLU PLA Transparent added as another spool; the glass and frame rows. */
async function windowWithClear(page: Page, query: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(query);
  await page.getByRole('button', { name: 'Window' }).click();
  await expect(rows(page)).toHaveCount(2);
  const frame = rows(page).filter({
    has: page.getByText('Colour 1', { exact: true }),
  });
  const glass = rows(page).filter({
    has: page.getByText('Colour 2', { exact: true }),
  });
  await openSetup(page);
  await page.getByRole('button', { name: 'Add filament' }).click();
  const picker = page.getByRole('dialog', { name: /^Filament for slot/ });
  const entry = picker.getByRole('button', {
    name: 'SUNLU PLA Transparent',
    exact: true,
  });
  // the picker of a slot just added can drop what was typed while it is still settling (seen on webkit)
  await expect(async () => {
    await picker.getByRole('searchbox').fill('SUNLU PLA Transparent');
    await expect(entry).toBeVisible({ timeout: 2000 });
  }).toPass();
  await entry.click();
  await page.getByRole('button', { name: 'Close setup' }).click();
  // the glass takes a mix with the transparent filament
  await expect(glass.locator('.rowhead .mixbar')).toHaveAttribute(
    'aria-label',
    /Transparent \d+ percent/,
    { timeout: 60_000 },
  );
  return { frame: frame.locator('.rowhead .mixbar'), glass };
}

test('Window: no clear in the opaque frame while the rough estimate is shown', async ({ page }) => {
  // the default photon count: the full estimate takes minutes
  const { frame } = await windowWithClear(page, '/');
  await expect(page.getByTestId('setup-chip')).toContainText(/Updating \d+%/);
  await expect(frame).not.toHaveAttribute('aria-label', /Transparent/);
});

test('Window: adding SUNLU PLA Transparent turns the glass see-through', async ({ page }) => {
  // a quick estimate: the test is about the glass, not the colours
  const { frame, glass } = await windowWithClear(page, '/?calphotons=100');
  await setupReaches(page, 'estimate');
  await expect(page.getByTestId('setup-chip')).not.toContainText('Updating');
  await expect(frame).not.toHaveAttribute('aria-label', /Transparent/);
  // the row says what the mix reaches
  const mark = glass.getByRole('img', {
    name: /^Transparency (80 percent wanted, print reaches )?[1-9]\d* percent$/,
  });
  await expect(mark).toBeVisible({ timeout: 60_000 });
  await glass.locator('.rowhead').click();
  await expect(page.getByTestId('see-estimate')).toBeVisible({
    timeout: 60_000,
  });
  // the slider says the same number as the row
  const reached = /(\d+) percent$/.exec(
    (await mark.getAttribute('aria-label'))!,
  )![1];
  await expect(
    page.getByRole('slider', { name: 'Transparency' }),
  ).toHaveAttribute(
    'aria-valuetext',
    `Transparency 80 percent, print reaches ${reached} percent`,
  );
  await expect(page.getByTestId('transparent-added')).toHaveCount(0);
});

test('Window: the picture follows the transparency slider while its thumb is dragged', async ({ page }) => {
  const { glass } = await windowWithClear(page, '/?calphotons=100');
  await setupReaches(page, 'estimate');
  await expect(page.getByTestId('setup-chip')).not.toContainText('Updating');
  await glass.locator('.rowhead').click();
  const slider = page.getByRole('slider', { name: 'Transparency' });
  await expect(page.getByTestId('see-estimate')).toBeVisible({
    timeout: 60_000,
  });
  const track = (await slider.boundingBox())!;
  const at = (percent: number) =>
    [
      track.x + 10 + ((track.width - 20) * percent) / 100,
      track.y + track.height / 2,
    ] as const;
  // the middle of the pane; a screenshot of the canvas with the rest hidden would take the slider's focus
  const canvas = (await page.locator('.viewer canvas').boundingBox())!;
  const pane = () =>
    page.screenshot({
      clip: {
        x: canvas.x + canvas.width / 2 - 30,
        y: canvas.y + canvas.height / 2 - 30,
        width: 60,
        height: 60,
      },
    });
  const mix = glass.locator('.rowhead .mixbar');
  await page.mouse.move(...at(80));
  await page.mouse.down();
  let picture = await pane();
  let label = await mix.getAttribute('aria-label');
  // the button stays down throughout
  for (const percent of [50, 10, 90]) {
    await page.mouse.move(...at(percent), { steps: 5 });
    await expect(slider).toHaveValue(String(percent));
    await expect(mix).not.toHaveAttribute('aria-label', label!);
    await expect.poll(async () => (await pane()).equals(picture)).toBe(false);
    picture = await pane();
    label = await mix.getAttribute('aria-label');
  }
  await page.mouse.up();
  // the whole drag is one step
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(slider).toHaveValue('80');
});

test('Window, no transparent filament: the slider changes the Model view and the model swatch, not the print', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?peel&calphotons=100');
  await page.getByRole('button', { name: 'Window' }).click();
  await setupReaches(page, 'estimate');
  await rows(page)
    .filter({ has: page.getByText('Colour 2', { exact: true }) })
    .locator('.rowhead')
    .click();
  await page.getByRole('button', { name: 'Model', exact: true }).click();
  const view = page.locator('[data-peel]');
  await expect(view).toHaveAttribute('data-peel', 'rest', { timeout: 40_000 });
  const head = page.locator('.inspector .insswatch');
  const model = head.getByRole('img', { name: /^Colour to match/ });
  const print = head.getByRole('img', { name: /^Will print/ });
  await expect(model).toHaveAccessibleName(/80 percent transparent$/);
  await expect(print).toHaveAccessibleName(/0 percent transparent$/);
  const printed = await print.getAttribute('style');
  const wanted = await model.getAttribute('style');
  const canvas = (await page.locator('.viewer canvas').boundingBox())!;
  const pane = () =>
    page.screenshot({
      clip: {
        x: canvas.x + canvas.width / 2 - 30,
        y: canvas.y + canvas.height / 2 - 30,
        width: 60,
        height: 60,
      },
    });
  const before = await pane();
  const slider = page.getByRole('slider', { name: 'Transparency' });
  const track = (await slider.boundingBox())!;
  const y = track.y + track.height / 2;
  await page.mouse.move(track.x + 10 + (track.width - 20) * 0.8, y);
  await page.mouse.down();
  await page.mouse.move(track.x + 10 + (track.width - 20) * 0.2, y);
  await page.mouse.up();
  await expect(slider).toHaveValue('20');
  await expect(model).toHaveAccessibleName(/20 percent transparent$/);
  expect(await model.getAttribute('style')).not.toBe(wanted);
  expect(await print.getAttribute('style')).toBe(printed);
  await expect.poll(async () => (await pane()).equals(before)).toBe(false);
});
