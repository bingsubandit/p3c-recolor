import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { build } from 'vite';

const CUBE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
  'painted_cube.3mf',
);

test('build plate: on by default, off is remembered and is no undo step, a click on it is a click beside the model', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  await expect(page.locator('.palette .row')).toHaveCount(3);
  const viewer = page.locator('.viewer');
  await expect(viewer).toHaveAttribute('data-plate', 'shown');
  const box = (await page.locator('.stage canvas').boundingBox())!;
  const mid = [box.x + box.width / 2, box.y + box.height / 2] as const;
  const active = page.locator('.palette .row.active');
  await page.mouse.click(...mid);
  await expect(active).toHaveCount(1);
  // low on the stage, beside the cube: the plate is there
  await page.mouse.click(mid[0], box.y + box.height * 0.86);
  await expect(active).toHaveCount(0);

  // orbit until the camera is under the bed
  await page.mouse.move(mid[0], box.y + 60);
  await page.mouse.down();
  await page.mouse.move(mid[0], box.y + 60 - 600, { steps: 12 });
  await page.mouse.up();
  await expect(viewer).toHaveAttribute('data-plate', 'below');

  const undo = page.getByRole('button', { name: 'Undo' });
  const tip = await undo.getAttribute('data-tip');
  const toggle = page.getByRole('button', { name: 'Build plate' });
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(viewer).not.toHaveAttribute('data-plate', /.*/);
  expect(await undo.getAttribute('data-tip')).toBe(tip);
  await page.waitForFunction(() =>
    (localStorage.getItem('p3c-recolor.session') ?? '').includes(
      '"plate":false',
    ),
  );
  await page.reload();
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(viewer).not.toHaveAttribute('data-plate', /.*/);
});

test('build plate pixels: every grid line in view is drawn and nothing else, with the plate running on behind the camera', async ({ page }) => {
  const app = join(dirname(fileURLToPath(import.meta.url)), '..');
  const out = await build({
    root: app,
    configFile: false,
    logLevel: 'error',
    build: {
      write: false,
      minify: false,
      lib: {
        entry: join(app, 'e2e', 'plateHarness.ts'),
        formats: ['iife'],
        name: 'plateHarness',
      },
    },
  });
  const first = (Array.isArray(out) ? out[0] : out) as {
    output: { code?: string }[];
  };
  await page.setContent('<!doctype html><body></body>');
  await page.addScriptTag({ content: first.output[0].code! });
  const found = await page.evaluate(() =>
    (
      window as unknown as {
        plateHarness: { run(): Record<string, number> };
      }
    ).plateHarness.run(),
  );
  console.log('PLATE', JSON.stringify(found));
  expect(found.lines).toBeGreaterThan(40);
  expect(found.between).toBeGreaterThan(5);
  expect(found.missing).toBe(0);
  expect(found.stray).toBe(0);
});
