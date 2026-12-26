import { existsSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  importOwnerCalibration,
  loadCube,
  newSet,
  openSetup,
  setRow,
  oldSpools,
} from './helpers';

test.beforeEach(({ context }) => oldSpools(context));
const OLD = '/home/user/work/clearreview/old/app/dist';
const state = (p: Page) => p.getByTestId('setup-state');
const dump = (p: Page) =>
  p.evaluate(() =>
    Object.fromEntries(
      Object.entries(localStorage).map(([k, v]) => [k, v.length]),
    ),
  );
const lib = (p: Page) =>
  p.evaluate(
    () => localStorage.getItem('p3c-recolor.filament-library.v1') ?? '',
  );
const sets = (p: Page) =>
  p.evaluate(() =>
    (
      JSON.parse(localStorage.getItem('p3c-recolor.setup.v1') ?? '{}').sets ??
      []
    ).map((s: any) => s.name),
  );
const ask = async (p: Page) => {
  await openSetup(p);
  await p.getByRole('button', { name: 'Clear…' }).click();
  return p.getByRole('dialog', { name: 'Clear this setup?' });
};
const clear = async (p: Page, b = 'Clear') => {
  const d = await ask(p);
  await d.getByRole('button', { name: b, exact: true }).click();
  await expect(d).toBeHidden();
};

test('E1 no room for a copy: only Save file is offered', async ({ browser }) => {
  const ctx = await browser.newContext();
  await oldSpools(ctx);
  await ctx.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (v: any, k: any) {
      if (String(k).includes('cleared-setup'))
        throw new DOMException('full', 'QuotaExceededError');
      return put.call(this, v, k);
    };
  });
  const p = await ctx.newPage();
  await p.goto('/?calphotons=100');
  await importOwnerCalibration(p);
  const d = await ask(p);
  await expect(d).toContainText('This browser cannot keep a copy');
  await expect(
    d.getByRole('button', { name: 'Clear', exact: true }),
  ).toHaveCount(0);
  await expect(
    d.getByRole('button', { name: 'Save file and clear' }),
  ).toHaveCount(0);
  const dl = p.waitForEvent('download');
  await d.getByRole('button', { name: 'Save file', exact: true }).click();
  await dl;
});
test('E2 a tab with the deployed version', async ({ context, page: a }) => {
  test.skip(!existsSync(OLD));
  await a.goto('/?calphotons=100');
  await importOwnerCalibration(a);
  await openSetup(a);
  await newSet(a, 'CMY');
  const b = await context.newPage();
  await b.route('**/*', (r) => {
    const u = new URL(r.request().url());
    const f = OLD + (u.pathname === '/' ? '/index.html' : u.pathname);
    return existsSync(f) ? r.fulfill({ path: f }) : r.continue();
  });
  await b.goto('/?calphotons=100');
  await openSetup(b);
  expect(await b.getByRole('button', { name: 'Clear…' }).count()).toBe(0); // really the old one
  await b.getByRole('button', { name: 'Close setup' }).click();
  const L = await lib(a);
  await clear(a);
  await b.waitForTimeout(3000);
  console.log(
    'E2 after clear, old tab:',
    await state(b).innerText(),
    await dump(a),
  );
  await openSetup(b);
  await newSet(b, 'RGB + White');
  await b.waitForTimeout(4000);
  console.log(
    'E2 old tab made a set:',
    await sets(a),
    'lib',
    (await lib(a)).length,
  );
  await a.getByRole('button', { name: /^Restore cleared/ }).click();
  const q = a.getByRole('dialog', { name: 'Restore the cleared setup?' });
  if (
    (await q.isVisible().catch(() => false)) ||
    (await q.waitFor({ timeout: 3000 }).then(
      () => true,
      () => false,
    ))
  )
    await q.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(a.getByText('Setup restored')).toBeVisible();
  await b.waitForTimeout(4000);
  console.log('E2 restored:', await sets(a), 'lib same', (await lib(a)) === L);
  await b.getByRole('button', { name: 'Close setup' }).click();
  await b.keyboard.press('Control+z');
  await b.waitForTimeout(3000);
  console.log(
    'E2 old tab undoes:',
    await sets(a),
    'lib same',
    (await lib(a)) === L,
  );
  expect(await lib(a)).toBe(L);
  expect(await sets(a)).toContain('CMY');
});
test('E3 clear twice, sizes, reload', async ({ page: p }) => {
  await p.goto('/?calphotons=100');
  await importOwnerCalibration(p);
  console.log('E3 sizes', await dump(p));
  await clear(p);
  await p.waitForTimeout(4000);
  console.log('E3 after clear', await dump(p));
  let d = await ask(p);
  await p.waitForTimeout(800);
  console.log(
    'E3 second dialog:',
    (await d.innerText()).replace(/\n+/g, ' | '),
  );
  await d.getByRole('button', { name: 'Cancel' }).click();
  await newSet(p, 'CMY');
  await p.waitForTimeout(500);
  d = await ask(p);
  await expect(d).toContainText('replaces the copy');
  console.log('E3 third dialog:', (await d.innerText()).replace(/\n+/g, ' | '));
});
test('E4 a locked mix across a clear', async ({ page: p }) => {
  p.on('console', (m) => {
    if (m.type() === 'error') console.log('E4 page error', m.text());
  });
  p.on('pageerror', (e) => console.log('E4 pageerror', e.message));
  const rec = () =>
    p.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('p3c-recolor.session')!);
      return JSON.stringify([
        s.project?.palette.recipes,
        s.project?.palette.locked,
      ]);
    });
  const log = async (w: string) => {
    await p.waitForTimeout(2500);
    console.log(
      'E4',
      w,
      await sets(p),
      await p
        .getByTestId('setup-chip')
        .innerText()
        .then((t) => t.replace(/\n/g, ' ')),
      await rec(),
      '| messages:',
      (await p.locator('.messages').innerText()).replace(/\n+/g, ' | '),
    );
  };
  await loadCube(p);
  await openSetup(p);
  await newSet(p, 'RGB + White');
  await expect(p.getByTestId('set-name')).toHaveText('RGB + White');
  await p.getByRole('button', { name: 'Close setup' }).click();
  await expect(state(p)).not.toHaveText(/Updating/, { timeout: 40000 });
  await p
    .locator('.palette .row')
    .first()
    .getByRole('button', { name: 'Keep this mix' })
    .click({ force: true, timeout: 8000 });
  await log('locked');
  const d = await ask(p);
  await expect(d).toContainText('Removed');
  console.log('E4 dialog:', (await d.innerText()).replace(/\n+/g, ' | '));
  await d.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(d).toBeHidden();
  await log('cleared');
  console.log(
    'E4 palette:',
    (await p.locator('.palette').innerText()).replace(/\n+/g, ' | '),
  );
  await p.screenshot({
    path: '/tmp/claude-0/s/258095967343/scratchpad/clearreview/e4-cleared.png',
  });
  await p
    .getByTestId('setup-cleared')
    .getByRole('button', { name: 'Undo' })
    .click({ timeout: 5000 });
  await log('undone');
  await openSetup(p);
  await setRow(p, 'CMYKW').click();
  await log('plain set switch');
});
test('E5 undo and redo around a clear', async ({ page: p }) => {
  await loadCube(p);
  await importOwnerCalibration(p);
  const L = await lib(p);
  await openSetup(p);
  await newSet(p, 'CMY');
  await expect(p.getByTestId('set-name')).toHaveText('CMY');
  await clear(p);
  await p
    .getByTestId('setup-cleared')
    .getByRole('button', { name: 'Undo' })
    .click();
  await expect(p.getByText('Setup restored')).toBeVisible();
  await p.getByRole('button', { name: 'Close setup' }).click();
  const log = async (w: string) => {
    await p.waitForTimeout(1500);
    console.log(
      'E5',
      w,
      await sets(p),
      'lib same',
      (await lib(p)) === L,
      await state(p).innerText(),
      await p.getByTestId('setup-chip').innerText(),
    );
  };
  await log('restored');
  await p.keyboard.press('Control+z');
  await log('undo');
  await p.keyboard.press('Control+y');
  await log('redo');
  await clear(p);
  await p.keyboard.press('Escape');
  await p.keyboard.press('Control+z');
  await log('clear+ctrlZ');
  await clear(p);
  await p.keyboard.press('Escape');
  await openSetup(p);
  await newSet(p, 'CMY');
  await p.getByRole('button', { name: 'Close setup' }).click();
  await log('clear, new set');
  await p.keyboard.press('Control+z');
  await log('undo new set');
  await p.keyboard.press('Control+z');
  await log('undo again');
  // once something else has been done, Ctrl+Z is the history's again: the clear is taken back from Setup
  await openSetup(p);
  await p.getByRole('button', { name: /^Restore cleared/ }).click();
  const q = p.getByRole('dialog', { name: 'Restore the cleared setup?' });
  if (
    await q.waitFor({ timeout: 3000 }).then(
      () => true,
      () => false,
    )
  )
    await q.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(p.getByText('Setup restored')).toBeVisible();
  expect(await lib(p)).toBe(L);
});
