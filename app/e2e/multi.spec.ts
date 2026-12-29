import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { expect, test, type Page } from '@playwright/test';
import {
  exportOk,
  loadCube,
  openRotate,
  pickMenu,
  turnByKeys,
} from './helpers';

const here = dirname(fileURLToPath(import.meta.url));
const example = (name: string) => join(here, '..', 'public', 'examples', name);
const CUBE = join(here, '..', 'tests', 'fixtures', 'files', 'painted_cube.3mf');

const rows = (page: Page) => page.locator('.palette .row');
const list = (page: Page) => page.getByRole('list', { name: 'Objects' });
const objects = (page: Page) => list(page).getByRole('listitem');
const entry = (page: Page, name: string) =>
  objects(page).filter({ hasText: name }).first();
const undo = (page: Page) => page.getByRole('button', { name: 'Undo' });

/** File > Add model…, the real way in. */
async function add(
  page: Page,
  ...files: string[] | { name: string; mimeType: string; buffer: Buffer }[]
) {
  const chooser = page.waitForEvent('filechooser');
  await pickMenu(page, 'File', 'Add model…');
  await (await chooser).setFiles(files as string[]);
}

/** Drop files on a drop zone, the zones opened by dragging over the page. */
async function drop(page: Page, zone: 'add' | 'open', path: string) {
  const data = readFileSync(path).toString('base64');
  const name = path.split('/').pop()!;
  const transfer = await page.evaluateHandle(
    ({ data, name }) => {
      const d = new DataTransfer();
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      d.items.add(new File([bytes], name));
      return d;
    },
    { data, name },
  );
  const target = page.locator(`[data-target="${zone}"]`);
  // the zones leave when dragover stops coming for a moment, which a loaded machine can take between two calls
  await expect(async () => {
    await page.dispatchEvent('.stage', 'dragover', { dataTransfer: transfer });
    await expect(target).toBeVisible({ timeout: 1000 });
    const soon = { timeout: 1000 };
    await target.dispatchEvent('dragover', { dataTransfer: transfer }, soon);
    await target.dispatchEvent('drop', { dataTransfer: transfer }, soon);
  }).toPass();
}

const platesIn = async (path: string) => {
  const zip = await JSZip.loadAsync(readFileSync(path));
  const ms = await zip.file('Metadata/model_settings.config')!.async('string');
  return (ms.match(/<plate>/g) ?? []).length;
};

test('one object shows no list; dropping on it offers Add to plate and Open', async ({ page }) => {
  await loadCube(page);
  await expect(list(page)).toHaveCount(0);
  await drop(page, 'add', CUBE);
  await expect(objects(page)).toHaveCount(2);
  await expect(page.getByTestId('model-name')).toHaveText('painted_cube + 1');
  // equal colours share a row: the model's picture once, the other object counted
  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).first().locator('.rowusers img')).toHaveCount(1);
  await expect(rows(page).first().locator('.rowusers')).toHaveText('+1');
  await expect(rows(page).first().locator('.rowusers')).toHaveAccessibleName(
    'painted_cube, painted_cube',
  );
  await drop(page, 'open', CUBE);
  await expect(list(page)).toHaveCount(0);
});

test('add, select, unmerge, remove and undo', async ({ page }) => {
  await loadCube(page);
  await add(page, example('lighthouse.3mf'), CUBE);
  await expect(objects(page)).toHaveCount(3);
  const all = await rows(page).count();
  // the added object is marked, the palette not filtered
  await expect(page.getByRole('button', { name: 'Remove' })).toHaveCount(1);
  await expect(
    page.getByRole('button', { name: 'Show all colours' }),
  ).toHaveCount(0);
  await entry(page, 'painted_cube').click();
  await expect(rows(page)).toHaveCount(3);
  await expect(page.locator('.palcount')).toHaveText(`3 of ${all}`);
  await page.getByRole('button', { name: 'Show all colours' }).click();
  await expect(rows(page)).toHaveCount(all);
  // Unmerge separates the shared colour
  await rows(page).first().locator('.rowhead').click();
  await page.getByRole('button', { name: /^Unmerge/ }).click();
  await expect(rows(page)).toHaveCount(all + 1);
  await undo(page).click();
  await expect(rows(page)).toHaveCount(all);
  await entry(page, 'lighthouse').click();
  await page.getByRole('button', { name: 'Remove' }).click();
  await expect(objects(page)).toHaveCount(2);
  await expect(rows(page)).toHaveCount(3);
  await expect(undo(page)).toHaveAttribute('data-step', /^Remove model/);
  await undo(page).click();
  await expect(objects(page)).toHaveCount(3);
  await expect(rows(page)).toHaveCount(all);
  await undo(page).click();
  await expect(list(page)).toHaveCount(0);
  await expect(page.getByTestId('model-name')).toHaveText('painted_cube');
});

test('rotate acts on the selected object; export passes the checker; a reload restores all', async ({ page }) => {
  test.slow();
  await loadCube(page);
  await add(page, example('lighthouse.3mf'), example('beach-ball.glb'));
  await expect(objects(page)).toHaveCount(3);
  await entry(page, 'painted_cube').click();
  await turnByKeys(page, 'X', 'ArrowUp');
  await expect(undo(page)).toHaveAttribute('data-step', /^Rotate model/);
  await undo(page).click();
  await expect(undo(page)).toHaveAttribute('data-step', /^Add model/);
  await page.getByRole('button', { name: 'Redo' }).click();
  await page.getByRole('button', { name: 'Show all colours' }).click();
  const before = await rows(page).count();
  const { path } = await exportOk(page);
  expect(await platesIn(path)).toBeGreaterThan(0);
  await page.reload();
  await expect(objects(page)).toHaveCount(3);
  await expect(rows(page)).toHaveCount(before);
  await pickMenu(page, 'File', 'Close model');
  await expect(list(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: /model/ })).toBeVisible();
  await expect(list(page)).toHaveCount(0);
});

test('objects that do not fit go to a second plate', async ({ page }) => {
  await loadCube(page);
  await add(page, ...Array<string>(6).fill(example('lighthouse.3mf')));
  await expect(objects(page)).toHaveCount(7);
  const viewer = page.locator('.viewer');
  await expect(viewer).toHaveAttribute('data-plates', /^[2-9]$/);
  // the dialog and the file are named as the top bar names the print
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Export 3MF' });
  await expect(dialog.getByRole('heading', { level: 2 })).toHaveText(
    'Export painted_cube + 6',
  );
  await expect(
    dialog.getByRole('button', { name: /^Download 3MF/ }),
  ).toHaveAccessibleName('Download 3MF: painted_cube+6_P3C.3mf', {
    timeout: 120_000,
  });
  await page.keyboard.press('Escape');
  const { path, out } = await exportOk(page);
  expect(await platesIn(path)).toBe(
    Number(await viewer.getAttribute('data-plates')),
  );
  expect(out).not.toContain('ERROR');
});

test('a file with several plates is refused', async ({ page }) => {
  await loadCube(page);
  await add(page, CUBE);
  await expect(objects(page)).toHaveCount(2);
  const zip = await JSZip.loadAsync(readFileSync(CUBE));
  const ms = await zip.file('Metadata/model_settings.config')!.async('string');
  const plate = '<plate><model_instance></model_instance></plate>';
  zip.file(
    'Metadata/model_settings.config',
    ms.replace('</config>', `${plate}${plate}${plate}</config>`),
  );
  await add(page, {
    name: 'vase.3mf',
    mimeType: 'model/3mf',
    buffer: await zip.generateAsync({ type: 'nodebuffer' }),
  });
  await expect(page.getByText('vase.3mf has 3 plates')).toBeVisible();
  await expect(objects(page)).toHaveCount(2);
});

test('a file’s own layer heights are named in the export dialog', async ({ page }) => {
  await loadCube(page);
  const zip = await JSZip.loadAsync(readFileSync(CUBE));
  zip.file(
    'Metadata/layer_config_ranges.xml',
    '<objects><object id="1"><range min_z="0" max_z="5"><option opt_key="layer_height">0.1</option></range></object></objects>',
  );
  await add(page, {
    name: 'fine.3mf',
    mimeType: 'model/3mf',
    buffer: await zip.generateAsync({ type: 'nodebuffer' }),
  });
  await expect(objects(page)).toHaveCount(2);
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  await expect(page.getByTestId('cl-layers')).toContainText(
    'Layer height 0.2 mm',
  );
});

test('rotate: a click on another object selects it', async ({ page }) => {
  await loadCube(page);
  await add(page, CUBE, CUBE);
  await expect(objects(page)).toHaveCount(3);
  const viewer = page.locator('.viewer');
  await expect(viewer).toHaveAttribute('data-objects', /./);
  await openRotate(page);
  const at = async () => {
    const box = (await viewer.boundingBox())!;
    const seen = JSON.parse((await viewer.getAttribute('data-objects'))!) as [
      number,
      number,
      number,
    ][];
    // the first object (lowest id), which is not the selected one
    const first = seen.sort((a, b) => a[0] - b[0])[0];
    return [box.x + first[1], box.y + first[2]] as const;
  };
  const [x, y] = await at();
  await page.mouse.click(x, y);
  await expect(list(page).locator('li.on')).toHaveText('painted_cube');
  await expect(list(page).locator('li').first()).toHaveClass('on');
});

test('phone: tabs, add from the menu, remove', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loadCube(page);
  await expect(page.getByRole('group', { name: 'Sheet' })).toHaveCount(0);
  await add(page, CUBE);
  const tabs = page.getByRole('group', { name: 'Sheet' });
  await tabs.getByRole('button', { name: 'Objects 2' }).click();
  await expect(objects(page)).toHaveCount(2);
  await expect(rows(page).first()).toBeHidden();
  await entry(page, 'painted_cube').click();
  await page.getByRole('button', { name: 'Remove' }).click();
  await expect(tabs).toHaveCount(0);
  await expect(rows(page).first()).toBeVisible();
});

// the print summary and the tool rail share the space above the phone's sheet
test('phone: the print summary never runs under the tool rail', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await loadCube(page);
  const pill = page.getByRole('button', { name: /^Print summary/ });
  const rail = page.getByRole('group', { name: 'View tools' });
  const apart = async () => {
    for (const [width, height] of [
      [390, 800],
      [390, 667],
      [360, 740],
      [320, 568],
    ]) {
      await page.setViewportSize({ width, height });
      await expect(async () => {
        const a = (await pill.boundingBox())!,
          b = (await rail.boundingBox())!;
        const clear =
          a.x + a.width <= b.x ||
          a.y >= b.y + b.height ||
          a.y + a.height <= b.y;
        expect(clear, JSON.stringify({ width, height, a, b })).toBe(true);
        expect(a.x).toBeGreaterThanOrEqual(0);
      }).toPass();
    }
  };
  await apart();
  await page.setViewportSize({ width: 390, height: 800 });
  await add(page, CUBE);
  const tab = page.getByRole('button', { name: 'Objects 2' });
  await expect(tab).toBeVisible();
  await apart(); // the palette tab
  await tab.click();
  await apart();
});

test('pauses and brim ears a joined file does without are named too', async ({ page }) => {
  await loadCube(page);
  const zip = await JSZip.loadAsync(readFileSync(CUBE));
  zip.file(
    'Metadata/custom_gcode_per_layer.xml',
    '<custom_gcodes_per_layer><plate><plate_info id="1"/><layer top_z="4" type="1" extruder="1" color="" extra="" gcode=""/></plate></custom_gcodes_per_layer>',
  );
  zip.file('Metadata/brim_ear_points.txt', 'object_id=1|0 0 0 8\n');
  await add(page, {
    name: 'ears.3mf',
    mimeType: 'model/3mf',
    buffer: await zip.generateAsync({ type: 'nodebuffer' }),
  });
  await expect(objects(page)).toHaveCount(2);
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  await expect(
    page.getByRole('list', { name: 'Left out' }).getByRole('listitem'),
  ).toHaveText(['No pauses', 'No brim ears']);
});
