import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';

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

/**
 * What a real colour picker does: many `input` events while the user drags, then one `change` when it
 * closes. Each event goes through the native value setter, as the browser does, so React sees a real change.
 */
async function drag(input: Locator, hexes: string[], withChange = true) {
  await input.evaluate(
    async (el: HTMLInputElement, { steps, withChange }) => {
      const set = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!;
      for (const h of steps) {
        set.call(el, h);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 30));
      }
      if (withChange) el.dispatchEvent(new Event('change', { bubbles: true }));
    },
    { steps: hexes, withChange },
  );
}

const DRAG = ['#101010', '#203040', '#406080', '#8040c0', '#c04080', '#12ab34'];
const END = '#12ab34';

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

const canvasPng = (page: Page) => page.locator('canvas').first().screenshot();
const bg = (loc: Locator) =>
  loc.evaluate((e) => getComputedStyle(e).backgroundColor);
const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`;
};

async function loadCube(page: Page) {
  await page.goto('/');
  await upload(page, 'painted_cube.3mf');
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await expect(page.locator('canvas').first()).toBeVisible();
}

const RECIPE = '.rowtext .recipe';

// One browser flow for the colour inputs; the per-input behaviour (target, adjust, tint, filament) is covered
// by component tests (tests/component/PalettePanel.test.tsx, FilamentPickerColour.test.tsx).
test('colour pickers in a real browser: a pick stays picked, re-solves, repaints the preview and survives a reload', async ({ page }) => {
  await loadCube(page);
  // row 3 is the blue front face, visible from the default camera
  const row = page.locator('.palette .row').nth(2);
  const target = row.locator('.sw-pair .sw.big').first();
  const input = target.locator('input[type="color"]');
  const recipe0 = await row.locator(RECIPE).first().innerText();
  const before = await canvasPng(page);
  await drag(input, DRAG);
  await expect(input).toHaveValue(END);
  await expect.poll(() => bg(target)).toBe(rgb(END));
  await expect
    .poll(async () => row.locator(RECIPE).first().innerText())
    .not.toBe(recipe0);
  await expect
    .poll(async () => !(await canvasPng(page)).equals(before))
    .toBe(true);
  await saved(page, (s) =>
    Object.values(s.project?.palette?.targets ?? {}).includes('#12AB34'),
  );
  await page.reload();
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await expect
    .poll(async () =>
      bg(
        page
          .locator('.palette .row')
          .nth(2)
          .locator('.sw-pair .sw.big')
          .first(),
      ),
    )
    .toBe(rgb(END));

  // Adjust to print: the user drags in the open picker and pauses. The pick must stay (it used to snap back
  // to the predicted colour after 300 ms, when the recipe was re-solved under the open picker).
  const row2 = page.locator('.palette .row').nth(2);
  await row2.locator('.rowhead').click();
  const adjust = row2.getByLabel('Observed print color');
  const recipe1 = await row2.locator(RECIPE).first().innerText();
  await drag(adjust, ['#203040', '#c04080'], false);
  await page.waitForTimeout(1500);
  await expect(adjust).toHaveValue('#c04080');
  expect(await row2.locator(RECIPE).first().innerText()).toBe(recipe1);
  await adjust.evaluate((el) =>
    el.dispatchEvent(new Event('change', { bubbles: true })),
  );
  await expect(page.locator('.palette .row')).toHaveCount(3);
});
