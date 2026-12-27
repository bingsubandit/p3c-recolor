import { expect, test, type Page } from '@playwright/test';
import { loadCube, openSetup, setupReaches } from './helpers';

// A set whose filaments were calibrated with different shared terms: the conversion runs in workers, and a filament
// that cannot be converted shows as an estimate. The longest gap between two ticks of the page measures the freeze.

const OLD = { rback: 0.935, ri: 0.6, layer: 0.2, depth: 1.2 };
const CUR = {
  rback: 0.5705569661914365,
  ri: 0.5705569661914365,
  layer: 0.2,
  depth: 1.2000000000000002,
};
type Fit = {
  name: string;
  hex: string;
  mut: number;
  alb: number;
  t: typeof OLD;
};

async function stored(page: Page, a: Fit, b: Fit) {
  const setOf = (id: string, fs: Fit[]) => ({
    id,
    name: id,
    filaments: fs.map((f, i) => ({ slot: i + 1, name: f.name, hex: f.hex })),
  });
  const lib = (id: string, f: Fit, day: number) => {
    const fittedAt = `2026-12-0${day}T12:00:00.000Z`;
    const key = `||${f.name.toLowerCase()}|pla`;
    return {
      version: 2,
      entries: {
        [key]: {
          id: key,
          name: f.name,
          material: 'PLA',
          hex: f.hex,
          optics: { mut: [f.mut, f.mut, f.mut], alb: [f.alb, f.alb, f.alb] },
          fittedAt,
          source: 'calibration',
          setId: id,
        },
      },
      shared: { ...f.t, fittedAt },
    };
  };
  await page.addInitScript(
    (items) => {
      if (localStorage.getItem('p3c-recolor.setup.v1')) return;
      for (const [k, v] of Object.entries(items)) localStorage.setItem(k, v);
    },
    {
      'p3c-recolor.setup.v1': JSON.stringify({
        printers: [],
        sets: [setOf('a', [a]), setOf('b', [b]), setOf('both', [a, b])],
        printerId: 'bambu-p3c',
        setId: 'both',
        v: 2,
      }),
      'p3c-recolor.filament-library.v1': JSON.stringify({
        version: 2,
        entries: {},
        sets: { a: lib('a', a, 1), b: lib('b', b, 2) },
      }),
    },
  );
  await page.addInitScript(() => {
    const w = window as unknown as { __gap: number };
    w.__gap = 0;
    let last = performance.now();
    setInterval(() => {
      const now = performance.now();
      w.__gap = Math.max(w.__gap, now - last);
      last = now;
    }, 10);
  });
}
const longestGap = (page: Page) =>
  page.evaluate(() => (window as unknown as { __gap: number }).__gap);

const cyan = { name: 'Cyan', hex: '#0086d6' };
const magenta = { name: 'Magenta', hex: '#ec008c' };

test('converts fits of different terms without stopping the page', async ({ page }) => {
  await stored(
    page,
    { ...cyan, mut: 1, alb: 0.7, t: OLD },
    { ...magenta, mut: 1, alb: 0.7, t: CUR },
  );
  const start = Date.now();
  await loadCube(page);
  await setupReaches(page, 'calibrated');
  console.log(
    `shared terms: ready after ${Date.now() - start} ms, longest gap ${Math.round(await longestGap(page))} ms`,
  );
  // a conversion takes seconds; on the page it would be one gap of that length
  expect(await longestGap(page)).toBeLessThan(2000);
});

test('shows a filament that no terms fit as an estimate', async ({ page }) => {
  await stored(
    page,
    { ...cyan, mut: 3, alb: 0.99999, t: OLD },
    { ...magenta, mut: 0.3, alb: 0, t: CUR },
  );
  await loadCube(page);
  await setupReaches(page, 'partial');
  const dlg = await openSetup(page);
  await expect(dlg.getByTestId('setup-status')).toContainText(
    '1 of 2 calibrated',
  );
  await dlg.getByTestId('setup-status').click();
  await expect(dlg.getByTestId('trust-detail')).toContainText(
    'Partly calibrated: 1 filament estimated',
  );
  await dlg.getByRole('button', { name: 'Close setup' }).click();
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  await expect(page.getByRole('dialog', { name: 'Export 3MF' })).toContainText(
    'Partly calibrated',
  );
});
