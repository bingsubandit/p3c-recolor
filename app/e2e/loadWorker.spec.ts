// A model is read in a worker: the page runs on while it loads, Cancel and a second open end the read, and a broken
// file says so.
import { expect, test, type Page } from '@playwright/test';
import { sphereObj } from './helpers';

const input = (page: Page) =>
  page.locator('input[type="file"]:not([accept*="json"])').first();
const sphere = () => ({
  name: 'sphere.obj',
  mimeType: 'text/plain',
  buffer: sphereObj(),
});
const rows = (page: Page) => page.locator('.palette .row');

test('a read can be cancelled, a second open wins, a broken file says so', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?calphotons=100');

  await input(page).setInputFiles(sphere());
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(
    page.getByRole('heading', { name: /Drop a model/ }),
  ).toBeVisible();

  await input(page).setInputFiles(sphere());
  await input(page).setInputFiles('tests/fixtures/files/painted_cube.3mf');
  await expect(rows(page)).toHaveCount(3);
  await expect(page.getByText('Processing…')).toHaveCount(0);
  await expect(rows(page)).toHaveCount(3);

  await input(page).setInputFiles({
    name: 'broken.glb',
    mimeType: 'model/gltf-binary',
    buffer: Buffer.from('nonsense'),
  });
  await expect(page.getByText('broken.glb could not be read')).toBeVisible();
  await expect(rows(page)).toHaveCount(3);
  expect(errors).toEqual([]);
});

// every format goes through a worker in the built page (FBXLoader is loaded on first use)
for (const [name, files] of [
  ['FBX', ['textured_cube_fbx/cube.fbx']],
  [
    'glTF',
    [
      'textured_cube_gltf/cube.gltf',
      'textured_cube_gltf/cube.bin',
      'textured_cube_gltf/tex one.png',
    ],
  ],
  [
    'OBJ',
    [
      'textured_cube_obj/cube.obj',
      'textured_cube_obj/cube.mtl',
      'textured_cube_obj/tex.png',
    ],
  ],
] as const)
  test(`${name} with its textures opens without a warning`, async ({ page }) => {
    await page.goto('/?calphotons=100');
    await input(page).setInputFiles(
      files.map((f) => `tests/fixtures/files/${f}`),
    );
    await expect(rows(page).first()).toBeVisible();
    await expect(page.getByText(/could not be|was not provided/)).toHaveCount(
      0,
    );
  });
