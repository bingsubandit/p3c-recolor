import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { loadCube } from './helpers';

const LIGHTHOUSE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'public',
  'examples',
  'lighthouse.3mf',
);

const widthOf = (page: Page, sel: string) =>
  page.locator(sel).evaluate((e) => e.getBoundingClientRect().width);

/**
 * From here on, look at the canvas after every change of the stage's size, in the same frame and before it is
 * painted: this observer is registered after the viewer's, so it runs after it. An empty canvas (the clear colour
 * or nothing everywhere) is what the user would see as the model blinking out.
 */
async function watchFrames(page: Page) {
  await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>('.viewer')!;
    const canvas = el.querySelector('canvas')!;
    const probe = document.createElement('canvas');
    probe.width = probe.height = 64;
    const g = probe.getContext('2d', { willReadFrequently: true })!;
    const w = window as unknown as { frames_: boolean[] };
    w.frames_ = [];
    // the first call comes with observe() itself, when nothing was resized: the buffer is gone by then
    let first = true;
    new ResizeObserver(() => {
      if (first) return void (first = false);
      g.clearRect(0, 0, 64, 64);
      g.drawImage(canvas, 0, 0, 64, 64);
      const d = g.getImageData(0, 0, 64, 64).data;
      let drawn = false;
      for (let i = 4; i < d.length && !drawn; i += 4)
        drawn = d[i + 3] > 0 && [0, 1, 2].some((c) => d[i + c] !== d[c]);
      w.frames_.push(drawn);
    }).observe(el);
  });
}
const frames = (page: Page) =>
  page.evaluate(() => (window as unknown as { frames_: boolean[] }).frames_);

/** Resolves once the page has gone through a whole frame: callbacks, layout, resize observers, paint. */
const nextFrame = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      ),
  );

async function dragBy(page: Page, name: string, dx: number) {
  const box = (await page.getByRole('separator', { name }).boundingBox())!;
  await page.mouse.move(box.x + 3, box.y + 300);
  await page.mouse.down();
  // a painted frame after every step: engines join pointer moves that come within one frame (WebKit did in CI,
  // leaving fewer sizes to look at than asked for below)
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(box.x + 3 + (dx * i) / 12, box.y + 300);
    await nextFrame(page);
  }
  await page.mouse.up();
}

test('the palette panel drags within limits, remembers its width, and nothing in it wraps at the minimum', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loadCube(page);
  const w0 = await widthOf(page, 'aside.left');
  // the handle is grabbed 3 px into it, and the edge goes to the pointer
  await dragBy(page, 'Resize palette', 100);
  expect(await widthOf(page, 'aside.left')).toBe(w0 + 103);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('p3c-recolor.session') ?? '{}').prefs
            ?.leftWidth,
      ),
    )
    .toBe(w0 + 103);
  await page.reload();
  await expect(page.locator('.palette .row')).toHaveCount(3);
  expect(await widthOf(page, 'aside.left')).toBe(w0 + 103);
  await dragBy(page, 'Resize palette', 900);
  expect(await widthOf(page, 'aside.left')).toBe(480);
  await dragBy(page, 'Resize palette', -900);
  expect(await widthOf(page, 'aside.left')).toBe(272);
  // one line each: the header's parts and every row's parts sit side by side
  const wrapped = await page.evaluate(() =>
    [...document.querySelectorAll('.palrow, .palette .rowhead, .rowcaps')]
      .filter((row) => {
        const kids = [...row.children]
          .map((c) => c.getBoundingClientRect())
          .filter((r) => r.width && r.height);
        return kids.some(
          (k) => k.top >= Math.min(...kids.map((r) => r.bottom)),
        );
      })
      .map((row) => `${row.className}: ${row.textContent}`),
  );
  expect(wrapped).toEqual([]);
  await page
    .getByRole('separator', { name: 'Resize palette' })
    .press('ArrowRight');
  expect(await widthOf(page, 'aside.left')).toBe(288);
  await page.getByRole('separator', { name: 'Resize palette' }).dblclick();
  expect(await widthOf(page, 'aside.left')).toBe(w0);
});

test('no empty frame while either panel is dragged or the window changes size', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?calphotons=100');
  await page.locator('.stage input[type=file]').setInputFiles(LIGHTHOUSE);
  await expect(page.locator('.palette .row').first()).toBeVisible();
  await page.locator('.palette .row .rowhead').first().click();
  await expect(page.getByRole('separator')).toHaveCount(2);
  await page.waitForTimeout(500);
  await watchFrames(page);
  await dragBy(page, 'Resize palette', 150);
  await dragBy(page, 'Resize side panel', -200);
  await dragBy(page, 'Resize side panel', 200);
  await page.setViewportSize({ width: 1200, height: 800 });
  // a turned phone
  await page.setViewportSize({ width: 390, height: 844 });
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(300);
  const seen = await frames(page);
  expect(seen.length).toBeGreaterThan(10);
  expect(seen.filter((f) => !f)).toHaveLength(0);
});

test('a phone stacks the panels: no handle', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loadCube(page);
  await expect(page.getByRole('separator')).toHaveCount(0);
});
