// A reload with a stored model goes to the editor: the landing page is never in the page, not for one frame. The page
// is watched from before its first script, so nothing between navigation and the drawn model is missed.
import { expect, test, type Page } from '@playwright/test';
import { pickMenu, sphereObj } from './helpers';

const CUBE = 'tests/fixtures/files/painted_cube.3mf';
const input = (page: Page) =>
  page.locator('input[type="file"]:not([accept*="json"])').first();
const rows = (page: Page) => page.locator('.palette .row');
const landing = (page: Page) =>
  page.getByRole('heading', { name: /Drop a model|Open a model/ });

interface Seen {
  landing: boolean;
  editor: boolean;
  /** each place and size the viewer's column had, in order */
  stages: string[];
}

const watch = (page: Page) =>
  page.addInitScript(() => {
    const seen: Seen = { landing: false, editor: false, stages: [] };
    Object.assign(window, { seen });
    new MutationObserver(() => {
      if (document.querySelector('.ui-empty')) seen.landing = true;
      const frame = document.querySelector('main.has-model');
      if (!frame) return;
      seen.editor = true;
      const r = frame.querySelector('.stage')!.getBoundingClientRect();
      const box = [r.x, r.y, r.width, r.height].join();
      if (seen.stages.at(-1) !== box) seen.stages.push(box);
    }).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
    });
  });
const seen = (page: Page) =>
  page.evaluate(() => (window as unknown as { seen: Seen }).seen);

/** Open the cube and wait until its files and its session are stored. */
async function openCube(page: Page) {
  await page.goto('/?calphotons=100');
  await input(page).setInputFiles(CUBE);
  await expect(rows(page)).toHaveCount(3);
  await page.waitForFunction(async () => {
    if (!/"project":\{/.test(localStorage.getItem('p3c-recolor.session') ?? ''))
      return false;
    return (await indexedDB.databases()).some((d) => d.name === 'p3c-recolor');
  });
  await expect.poll(() => storedFile(page)).toBe(true);
}

/** Whether the model's files are stored; `change` also removes them or makes them unreadable. */
const storedFile = (page: Page, change?: 'remove' | 'break') =>
  page.evaluate(
    (change) =>
      new Promise<boolean>((resolve, reject) => {
        const open = indexedDB.open('p3c-recolor');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('blobs', 'readwrite');
          const blobs = tx.objectStore('blobs');
          const get = blobs.get('project-files');
          get.onsuccess = () => {
            if (change === 'remove') blobs.delete('project-files');
            if (change === 'break')
              blobs.put(
                [{ name: 'painted_cube.3mf', data: new ArrayBuffer(8) }],
                'project-files',
              );
          };
          tx.oncomplete = () => {
            open.result.close();
            resolve(!!get.result);
          };
        };
      }),
    change,
  );

for (const [where, size] of [
  ['a desktop', { width: 1440, height: 900 }],
  ['a phone', { width: 390, height: 844 }],
] as const)
  test(`a reload with a stored model never shows the start page, on ${where}`, async ({ page }) => {
    await page.setViewportSize(size);
    await openCube(page);
    await watch(page);
    await page.reload();
    await expect(rows(page)).toHaveCount(3);
    const s = await seen(page);
    expect(s.landing).toBe(false);
    // the frame the model appears in does not move
    expect(s.stages).toHaveLength(1);
  });

test('a selected colour keeps its column while the model is read back', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openCube(page);
  await rows(page).first().click();
  await expect(
    page.getByRole('complementary', { name: 'Inspector' }),
  ).toBeVisible();
  await page.waitForFunction(() =>
    /"active":\d/.test(localStorage.getItem('p3c-recolor.session') ?? ''),
  );
  await watch(page);
  await page.reload();
  await expect(rows(page)).toHaveCount(3);
  const s = await seen(page);
  expect(s.landing).toBe(false);
  expect(s.stages).toHaveLength(1);
});

test('without a stored model the start page is there at once, also after closing one', async ({ page }) => {
  await watch(page);
  await page.goto('/?calphotons=100');
  await expect(landing(page)).toBeVisible();
  expect((await seen(page)).editor).toBe(false);

  await input(page).setInputFiles(CUBE);
  await expect(rows(page)).toHaveCount(3);
  await pickMenu(page, 'File', /^Close model/);
  await expect(landing(page)).toBeVisible();
  await page.waitForFunction(() =>
    /"project":null/.test(localStorage.getItem('p3c-recolor.session') ?? ''),
  );
  await page.reload();
  await expect(landing(page)).toBeVisible();
  expect((await seen(page)).editor).toBe(false);
});

for (const [what, change, message] of [
  ['gone', 'remove', null],
  ['unreadable', 'break', 'painted_cube.3mf could not be read'],
] as const)
  test(`a stored model that is ${what} ends on the start page, once`, async ({ page }) => {
    await openCube(page);
    await storedFile(page, change);
    await page.reload();
    await expect(landing(page)).toBeVisible();
    await expect(page.locator('main.has-model')).toHaveCount(0);
    if (message) await expect(page.getByText(message)).toBeVisible();
    await page.waitForFunction(() =>
      /"project":null/.test(localStorage.getItem('p3c-recolor.session') ?? ''),
    );
    await watch(page);
    await page.reload();
    await expect(landing(page)).toBeVisible();
    expect((await seen(page)).editor).toBe(false);
  });

// the message is raised while the first file is read: the read is not to take it away again
for (const [kind, model] of [
  [
    'textured',
    { name: 'sphere.obj', mimeType: 'text/plain', buffer: sphereObj() },
  ],
  ['3MF', CUBE],
] as const)
  test(`a file that is no model leaves a ${kind} read that is under way alone`, async ({ page }) => {
    await page.goto('/?calphotons=100');
    await input(page).setInputFiles(model);
    await input(page).setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('x'),
    });
    await expect(page.getByText('notes.txt is not a model')).toBeVisible();
    await expect(rows(page).first()).toBeVisible();
    await expect(page.getByText('Processing…')).toHaveCount(0);
    await expect(page.getByText('notes.txt is not a model')).toBeVisible();
  });

/**
 * Reads of chosen files that go wrong, by name: `offline.*` fails, `stalled.*` never ends; with `hold`, the cube's
 * bytes wait for `release`, which keeps a restore under way.
 */
const fileReads = (page: Page, hold = false) =>
  page.addInitScript((hold) => {
    const real = Blob.prototype.arrayBuffer;
    const held: (() => void)[] = [];
    let holding = hold;
    Object.assign(window, {
      release: () => {
        holding = false;
        for (const go of held.splice(0)) go();
      },
    });
    File.prototype.arrayBuffer = async function () {
      if (this.name.startsWith('offline.'))
        throw new DOMException('Gone', 'NotReadableError');
      if (this.name.startsWith('stalled.')) await new Promise(() => {});
      if (holding && this.name === 'painted_cube.3mf')
        await new Promise<void>((go) => held.push(go));
      return real.call(this);
    };
  }, hold);
const release = (page: Page) =>
  page.evaluate(() => (window as unknown as { release(): void }).release());
const named = (name: string) => ({
  name,
  mimeType: 'application/octet-stream',
  buffer: Buffer.from('x'),
});
const stored = (page: Page) =>
  page.evaluate(() =>
    /"project":\{/.test(localStorage.getItem('p3c-recolor.session') ?? ''),
  );

test('undo and redo do nothing while the stored model is read back', async ({ page }) => {
  await openCube(page);
  await fileReads(page, true);
  await page.reload();
  await expect(page.getByText('Processing…').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+y');
  await release(page);
  await expect(rows(page)).toHaveCount(3);
  expect(await stored(page)).toBe(true);
  await page.reload();
  await release(page);
  await expect(rows(page)).toHaveCount(3);
});

for (const name of ['offline.3mf', 'offline.zip']) {
  test(`a ${name} that cannot be read is named`, async ({ page }) => {
    await fileReads(page);
    await page.goto('/?calphotons=100');
    await input(page).setInputFiles(named(name));
    await expect(page.getByText(`${name} could not be read`)).toBeVisible();
    await expect(page.getByText('Processing…')).toHaveCount(0);
  });

  test(`a ${name} that cannot be read, opened during a restore, leaves the stored model to come back`, async ({ page }) => {
    await openCube(page);
    await fileReads(page, true);
    await page.reload();
    await expect(page.getByText('Processing…').first()).toBeVisible();
    await input(page).setInputFiles(named(name));
    await expect(page.getByText(`${name} could not be read`)).toBeVisible();
    await release(page);
    await expect(rows(page)).toHaveCount(3);
    await expect(page.getByText(`${name} could not be read`)).toBeVisible();
    expect(await stored(page)).toBe(true);
  });
}

for (const how of ['added', 'opened'] as const)
  test(`Cancel frees a file that is ${how} and never arrives`, async ({ page }) => {
    await fileReads(page);
    await page.goto('/?calphotons=100');
    await input(page).setInputFiles(CUBE);
    await expect(rows(page)).toHaveCount(3);
    const add = async (file: string | ReturnType<typeof named>) => {
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        pickMenu(page, 'File', /^Add model/),
      ]);
      await chooser.setFiles(file);
    };
    if (how === 'added') await add(named('stalled.3mf'));
    else await input(page).setInputFiles(named('stalled.3mf'));
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
    await add(CUBE);
    await expect(
      page.getByRole('list', { name: 'Objects' }).getByRole('listitem'),
    ).toHaveCount(2);
    await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
  });
