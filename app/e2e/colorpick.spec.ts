import { expect, test, type Locator, type Page } from '@playwright/test';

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

/** A small vertex-coloured UV sphere in OBJ (`v x y z r g b`): 8 colour regions, clustered into palette rows. */
function sphereObj(W = 40, H = 24) {
  const REG = [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
    [255, 255, 0],
    [0, 255, 255],
    [255, 0, 255],
    [40, 40, 40],
    [230, 230, 230],
  ];
  const vid = (i: number, j: number) =>
    j === 0 ? 0 : j === H ? 1 : 2 + (j - 1) * W + (i % W);
  const L: string[] = [];
  const put = (v: number, j: number, i: number) => {
    const th = (Math.PI * j) / H,
      ph = (2 * Math.PI * i) / W;
    const c = REG[
      Math.min(7, Math.floor((i / W) * 4) + (j > H / 2 ? 4 : 0))
    ].map((x) => x / 255);
    L[
      v
    ] = `v ${50 * Math.sin(th) * Math.cos(ph)} ${50 * Math.cos(th)} ${50 * Math.sin(th) * Math.sin(ph)} ${c.join(' ')}`;
  };
  put(0, 0, 0);
  put(1, H, 0);
  for (let j = 1; j < H; j++) for (let i = 0; i < W; i++) put(vid(i, j), j, i);
  const F = (a: number, b: number, c: number) =>
    L.push(`f ${a + 1} ${b + 1} ${c + 1}`);
  for (let i = 0; i < W; i++) {
    F(vid(i, 0), vid(i, 1), vid(i + 1, 1));
    F(vid(i, H), vid(i + 1, H - 1), vid(i, H - 1));
  }
  for (let j = 1; j < H - 1; j++)
    for (let i = 0; i < W; i++) {
      F(vid(i, j), vid(i, j + 1), vid(i + 1, j));
      F(vid(i + 1, j), vid(i, j + 1), vid(i + 1, j + 1));
    }
  return Buffer.from(L.join('\n') + '\n');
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
  await page
    .locator('input[type="file"]:not([accept*="json"])')
    .setInputFiles({
      name: 'sphere.obj',
      mimeType: 'text/plain',
      buffer: sphereObj(),
    });
  await expect(page.locator('.palette .row')).toHaveCount(8, {
    timeout: 60_000,
  });
  await expect(page.locator('canvas').first()).toBeVisible();
}

const RECIPE = '.rowtext .mixbar';
/** The mix of a row, as the accessible name of its bar. */
const mixOf = (row: Locator) =>
  row.locator(RECIPE).first().getAttribute('aria-label');
/** Select a layer row: its inspector (the right panel) opens. A click on the selected row would deselect it. */
const openRow = async (row: Locator) => {
  if (!(await row.evaluate((e) => e.classList.contains('active'))))
    await row.locator('.rowhead').click();
  await expect(row).toHaveClass(/active/);
};
const inspector = (page: Page) => page.locator('aside.right');

// One browser flow for the colour inputs; the per-input behaviour (target, adjust, tint, filament) is covered
// by component tests (tests/component/PalettePanel.test.tsx, FilamentPickerColour.test.tsx).
test('colour pickers in a real browser: a pick stays picked, re-solves, repaints the preview and survives a reload', async ({ page }) => {
  await loadCube(page);
  const row = page.locator('.palette .row').nth(2);
  // the row's swatch shows the target colour; the picker lives in the inspector's "Target colour" section
  const target = row.getByRole('img', { name: /^Target colour #/ });
  await openRow(row);
  const ins = inspector(page);
  const input = ins.getByLabel('Target colour picker');
  const recipe0 = await mixOf(row);
  const before = await canvasPng(page);
  await drag(input, DRAG);
  await expect(input).toHaveValue(END);
  await expect.poll(() => bg(target)).toBe(rgb(END));
  await expect
    .poll(() => bg(ins.getByRole('img', { name: /^Target colour #/ })))
    .toBe(rgb(END));
  await expect(ins.getByLabel('Target colour hex')).toHaveValue(
    END.toUpperCase(),
  );
  await expect.poll(async () => mixOf(row)).not.toBe(recipe0);
  await expect
    .poll(async () => !(await canvasPng(page)).equals(before))
    .toBe(true);
  await saved(page, (s) =>
    Object.values(s.project?.palette?.targets ?? {}).includes('#12AB34'),
  );
  await page.reload();
  await expect(page.locator('.palette .row')).toHaveCount(8);
  await expect
    .poll(async () =>
      bg(
        page
          .locator('.palette .row')
          .nth(2)
          .getByRole('img', { name: /^Target colour #/ }),
      ),
    )
    .toBe(rgb(END));

  // After printing: the user drags in the open picker and pauses. The pick must stay (it used to snap back
  // to the predicted colour after 300 ms, when the recipe was re-solved under the open picker).
  const row2 = page.locator('.palette .row').nth(2);
  await openRow(row2);
  await ins.getByRole('button', { name: /^After printing/ }).click();
  const adjust = ins.getByLabel('Colour on my print');
  const recipe1 = await mixOf(row2);
  await drag(adjust, ['#203040', '#c04080'], false);
  await page.waitForTimeout(1500);
  await expect(adjust).toHaveValue('#c04080');
  expect(await mixOf(row2)).toBe(recipe1);
  await adjust.evaluate((el) =>
    el.dispatchEvent(new Event('change', { bubbles: true })),
  );
  await expect(page.locator('.palette .row')).toHaveCount(8);

  // Merge by distance on: a pick dragged next to another row's colour neither absorbs that row nor changes it.
  await page.getByRole('button', { name: 'Palette settings' }).click();
  const th = page.getByLabel('Merge colours closer than ΔE');
  await drag(th, ['10']);
  await expect(th).toHaveValue('10');
  // the settings popover covers the first rows: Escape closes it
  await page.keyboard.press('Escape');
  await expect(th).toBeHidden();
  const rows = page.locator('.palette .row');
  const n = await rows.count();
  // (one row is selected at a time: select each in turn)
  await openRow(rows.nth(0));
  const otherHex = await ins.getByLabel('Target colour picker').inputValue();
  await openRow(rows.nth(n - 1));
  const mine = ins.getByLabel('Target colour picker');
  await drag(mine, [otherHex, '#808080', otherHex], true);
  await expect(mine).toHaveValue(otherHex);
  await expect(rows).toHaveCount(n);
  await openRow(rows.nth(0));
  await expect(ins.getByLabel('Target colour picker')).toHaveValue(otherHex);
});
