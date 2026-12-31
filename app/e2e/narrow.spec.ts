// Narrow layouts: the top bar never passes the window's edge, and a palette row's swatch never covers its name.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const CUBE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
  'painted_cube.3mf',
);
// a long name, and one PETG spool among PLA ones so that the warning chip is there
const SETUP = JSON.stringify({
  printers: [],
  sets: [
    {
      id: 'e2e-long',
      name: 'Workshop shelf spools with a very long set name indeed',
      filaments: [
        ['Orange', '#E8761A', 3],
        ['Leaf', '#2FA04A', 3],
        ['Violet', '#6A2FA0', 2],
        ['Jet Black', '#101010', 0.6],
      ].map(([name, hex, td], i) => ({
        slot: i + 1,
        name,
        hex,
        td,
        material: name === 'Violet' ? 'PETG' : 'PLA',
      })),
    },
  ],
  printerId: 'bambu-p3c',
  setId: 'e2e-long',
  v: 2,
});

async function openLong(page: Page) {
  await page.addInitScript((setup) => {
    localStorage.setItem('p3c-recolor.setup.v1', setup);
  }, SETUP);
  await page.goto('/?calphotons=100');
  await page.locator('.stage input[type=file]').setInputFiles({
    name: 'a_lighthouse_on_a_rocky_island_final_version_two_really.3mf',
    mimeType: 'model/3mf',
    buffer: readFileSync(CUBE),
  });
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await expect(page.locator('.topbar .warnchip')).toBeVisible();
}

/** The controls of the top bar (and of the phone's dock) that pass the window's edge or lie on one another. */
const faults = (page: Page) =>
  page.evaluate(() => {
    const shown = [
      ...document.querySelectorAll(
        '.topbar button, .topbar .modeltitle, .topbar .popwrap',
      ),
    ]
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 1 && r.height > 1);
    const name = (el: Element) =>
      el.getAttribute('aria-label') || el.textContent || el.className;
    const out = shown
      .filter(({ r }) => r.left < -0.5 || r.right > window.innerWidth + 0.5)
      .map(({ el, r }) => `${name(el)} at ${r.left}..${r.right}`);
    for (const [i, a] of shown.entries())
      for (const b of shown.slice(i + 1))
        if (
          !a.el.contains(b.el) &&
          !b.el.contains(a.el) &&
          Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 0.5 &&
          Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 0.5
        )
          out.push(`${name(a.el)} on ${name(b.el)}`);
    // and the warning chip shows all of what it says: its count, or two lines of words
    const face = document.querySelector('.topbar .warnchip .popface')!;
    const edge = face.getBoundingClientRect();
    const words = face.querySelector('.words')!;
    const cut = [...face.children].some((c) => {
      const r = c.getBoundingClientRect();
      return r.left < edge.left || r.right > edge.right;
    });
    if (cut || words.scrollWidth > words.clientWidth + 1)
      out.push('warning clipped');
    return out;
  });

test('no part of the top bar passes the window edge, and Export stays in view', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await openLong(page);
  // a step, so that undo and redo are in the bar too
  await page.locator('.palette .row').first().hover();
  await page.getByRole('button', { name: 'Keep this mix' }).first().click();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  const exp = page.getByRole('button', { name: /^Export 3MF/ });
  const widths = [];
  for (let w = 360; w < 1440; w += 40) widths.push(w);
  for (const width of [...widths, 719, 720, 820, 1100, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(exp).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.topbar .warnchip > button')).toBeInViewport({
      ratio: 1,
    });
    expect(await faults(page), `at ${width} px`).toEqual([]);
  }
});

test("a row's swatch does not cover its name, from the narrowest palette to the widest", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openLong(page);
  const handle = page.getByRole('separator', { name: 'Resize palette' });
  // Home: the minimum width; Enter: the default; End: the maximum. Then the window that sets 272 px itself.
  for (const [width, key] of [
    [1440, 'Home'],
    [1440, 'Enter'],
    [1440, 'End'],
    [820, 'Enter'],
    [390, ''],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    if (key) await handle.press(key);
    const covered = await page.evaluate(() =>
      [...document.querySelectorAll('.palette .rowhead')].flatMap((row) => {
        const box = (s: string) =>
          row.querySelector(s)!.getBoundingClientRect();
        const swatch = box('.ui-split');
        return ['.rowname .name', '.mixbar']
          .map((s) => ({ s, by: swatch.right - box(s).left }))
          .filter((x) => x.by > 0)
          .map((x) => `${x.s} under the swatch by ${x.by} px`);
      }),
    );
    expect(covered, `${width} px ${key}`).toEqual([]);
  }
});
