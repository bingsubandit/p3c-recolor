// Models of several files: a ZIP, a dropped folder, and files asked for afterwards.
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import JSZip from 'jszip';
import {
  layoutColor,
  makeCubeObj,
  makePng,
} from '../src/lib/textured/testAssets';

const files = makeCubeObj(makePng(32, 32, (x, y) => layoutColor(x, y, 32))).map(
  (f) => ({
    name: f.name,
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(f.data),
  }),
);
const [obj, mtl, tex] = files;

const rows = (page: Page) => page.locator('.palette .row');
const undo = (page: Page) => page.getByRole('button', { name: 'Undo' });
const warning = (page: Page, name: string) =>
  page.getByRole('button', { name: `Warning: ${name}` });
const warnings = (page: Page) =>
  page.getByRole('button', { name: /^Warning:/ });

/** The colours on screen, to see that a reload brings the same ones back. */
const colours = (page: Page) =>
  rows(page)
    .locator('[role="img"]')
    .evaluateAll((e) => e.map((x) => x.getAttribute('aria-label')));

async function reloaded(page: Page) {
  const before = await colours(page);
  const count = await rows(page).count();
  await page.reload();
  await expect(rows(page)).toHaveCount(count);
  await expect.poll(() => colours(page)).toEqual(before);
}

async function choose(page: Page, warned: string, file: typeof obj) {
  await warning(page, warned).click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: warned, exact: true }).click(),
  ]);
  await chooser.setFiles(file);
}

test('a ZIP opens with its textures, also after a reload', async ({ page }) => {
  const zip = new JSZip();
  zip.file('cube/cube.obj', obj.buffer);
  zip.file('cube/cube.mtl', 'newmtl tex\nKd 1 1 1\nmap_Kd maps/tex.png\n');
  zip.file('cube/maps/tex.png', tex.buffer);
  zip.file('__MACOSX/cube/cube.obj', 'junk');
  await page.goto('/?calphotons=100');
  await page.locator('.stage input[type=file]').setInputFiles({
    name: 'cube.zip',
    mimeType: 'application/zip',
    buffer: await zip.generateAsync({ type: 'nodebuffer' }),
  });
  await expect(rows(page)).not.toHaveCount(1);
  await expect(rows(page).first()).toBeVisible();
  await expect(warnings(page)).toHaveCount(0);
  await reloaded(page);
  await expect(warnings(page)).toHaveCount(0);
});

test('a dropped folder is read through its folders', async ({ page }) => {
  await page.goto('/?calphotons=100');
  const given = files.map((f) => [f.name, f.buffer.toString('base64')]);
  await page.locator('.ui-empty .zone.drop').evaluate((zone, given) => {
    const entry = ([name, data]: string[]) => ({
      name,
      isDirectory: false,
      file: (done: (f: File) => void) =>
        done(
          new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name),
        ),
    });
    const dir = (name: string, children: unknown[]) => ({
      name,
      isDirectory: true,
      createReader: () => {
        let at = 0;
        return {
          readEntries: (done: (b: unknown[]) => void) =>
            done(children.slice(at, (at += 1))),
        };
      },
    });
    const root = dir('cube', [
      entry(given[0]),
      dir('parts', [entry(given[1]), entry(given[2])]),
    ]);
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', {
      value: {
        types: ['Files'],
        files: [],
        items: [{ kind: 'file', webkitGetAsEntry: () => root }],
      },
    });
    zone.dispatchEvent(drop);
  }, given);
  await expect(rows(page).first()).toBeVisible();
  await expect(rows(page)).not.toHaveCount(1);
  await expect(warnings(page)).toHaveCount(0);
  await reloaded(page);
  await expect(warnings(page)).toHaveCount(0);
});

test('an OBJ alone asks for its MTL, then its images, each one undo step', async ({ page }) => {
  await page.goto('/?calphotons=100');
  await page.locator('.stage input[type=file]').setInputFiles(obj);
  await expect(warning(page, 'Add MTL')).toBeVisible();
  await expect(rows(page)).toHaveCount(1);
  await reloaded(page);
  await expect(warning(page, 'Add MTL')).toBeVisible();

  await choose(page, 'Add MTL', mtl);
  await expect(warning(page, 'Add images')).toBeVisible();
  await expect(undo(page)).toHaveAttribute('data-step', /^Add files/);
  await reloaded(page);
  await expect(warning(page, 'Add images')).toBeVisible();

  await choose(page, 'Add images', tex);
  await expect(warnings(page)).toHaveCount(0);
  await expect(rows(page)).not.toHaveCount(1);
  await undo(page).click();
  await expect(warning(page, 'Add images')).toBeVisible();
  await expect(rows(page)).toHaveCount(1);
  await reloaded(page);
  await expect(warning(page, 'Add images')).toBeVisible();

  await choose(page, 'Add images', tex);
  await expect(warnings(page)).toHaveCount(0);
  await reloaded(page);
  await expect(warnings(page)).toHaveCount(0);
});

/** Drop files on the open editor's "Add to plate" area. */
async function dropOnModel(page: Page, ...given: (typeof obj)[]) {
  const data = await page.evaluateHandle(
    (given) => {
      const d = new DataTransfer();
      for (const [name, b64] of given)
        d.items.add(
          new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name),
        );
      return d;
    },
    given.map((f) => [f.name, f.buffer.toString('base64')]),
  );
  const zone = page.locator('[data-target="add"]');
  // the zones leave when dragover stops coming for a moment: ask for them again if so
  await expect(async () => {
    await page.dispatchEvent('body', 'dragover', { dataTransfer: data });
    await zone.dispatchEvent('drop', { dataTransfer: data }, { timeout: 1000 });
  }).toPass();
}

test('dropping the lacking files onto the model does what the button does', async ({ page }) => {
  await page.goto('/?calphotons=100');
  await page.locator('.stage input[type=file]').setInputFiles(obj);
  await expect(warning(page, 'Add MTL')).toBeVisible();

  // not of a kind that is asked for
  await dropOnModel(page, tex);
  await expect(page.getByText('tex.png is not a model')).toBeVisible();

  await dropOnModel(page, mtl);
  await expect(warning(page, 'Add images')).toBeVisible();
  await expect(undo(page)).toHaveAttribute('data-step', /^Add files/);
  await dropOnModel(page, tex);
  await expect(warnings(page)).toHaveCount(0);
  await expect(rows(page)).not.toHaveCount(1);
  await undo(page).click();
  await expect(warning(page, 'Add images')).toBeVisible();
});

/** An OBJ cube of one colour with its MTL and texture, under the same names whatever the colour. */
const cubeOf = (rgb: [number, number, number]) =>
  makeCubeObj(makePng(8, 8, () => rgb));
const red = cubeOf([255, 0, 0]);
const blue = cubeOf([0, 0, 255]);
const objects = (page: Page) =>
  page.getByRole('list', { name: 'Objects' }).getByRole('listitem');

async function bothOpen(page: Page) {
  await expect(objects(page)).toHaveCount(2);
  await expect(warnings(page)).toHaveCount(0);
  await expect
    .poll(async () => (await colours(page)).join())
    .toMatch(/#ff0000/i);
  expect((await colours(page)).join()).toMatch(/#0000ff/i);
}

test('a ZIP of two models opens both, each with its own textures, and undoes in one step', async ({ page }) => {
  const zip = new JSZip();
  for (const f of red) zip.file(`red/${f.name}`, f.data);
  for (const f of blue) zip.file(`blue/${f.name}`, f.data);
  await page.goto('/?calphotons=100');
  await page.locator('.stage input[type=file]').setInputFiles({
    name: 'two.zip',
    mimeType: 'application/zip',
    buffer: await zip.generateAsync({ type: 'nodebuffer' }),
  });
  await bothOpen(page);
  await undo(page).click();
  await expect(rows(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo' }).click();
  await bothOpen(page);
  await reloaded(page);
  await bothOpen(page);
});

test('two models chosen at once both open', async ({ page }) => {
  await page.goto('/?calphotons=100');
  const ball = fileURLToPath(
    new URL('../public/examples/beach-ball.glb', import.meta.url),
  );
  const cube = fileURLToPath(
    new URL('../tests/fixtures/files/painted_cube.3mf', import.meta.url),
  );
  await page.locator('.stage input[type=file]').setInputFiles([ball, cube]);
  await expect(objects(page)).toHaveCount(2);
  await expect(undo(page)).toHaveAttribute('data-step', /^Open model/);
  await undo(page).click();
  await expect(rows(page)).toHaveCount(0);
});
