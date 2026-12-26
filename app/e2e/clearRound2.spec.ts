import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import {
  importOwnerCalibration,
  loadCube,
  newSet,
  openSetup,
  removeSpool,
  setRow,
  oldSpools,
} from './helpers';

test.beforeEach(({ context }) => oldSpools(context));
const LIVE = '/home/user/work/clearreview/app/old/index.html';
const ask = async (p: Page) => {
  await openSetup(p);
  await p.getByRole('button', { name: 'Clear…' }).click();
  const d = p.getByRole('dialog', { name: 'Clear this setup?' });
  await expect(d).toContainText(/Removed|nothing to clear/);
  return d;
};
const text = async (d: any) => (await d.innerText()).replace(/\n+/g, ' | ');
const clear = async (p: Page) => {
  const d = await ask(p);
  await d.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(d).toBeHidden();
};
const setsOf = (p: Page) =>
  p.evaluate(() =>
    (
      JSON.parse(localStorage.getItem('p3c-recolor.setup.v1') ?? '{}').sets ??
      []
    ).map((s: any) => s.name),
  );
const libLen = (p: Page) =>
  p.evaluate(
    () =>
      (localStorage.getItem('p3c-recolor.filament-library.v1') ?? '').length,
  );
const pal = (p: Page) =>
  p.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('p3c-recolor.session')!).project
      .palette;
    return JSON.stringify([s.recipes, s.locked]);
  });
const msgs = async (p: Page) =>
  (await p.locator('.messages').innerText()).replace(/\n+/g, ' | ');
const idb = (p: Page, f: string) =>
  p.evaluate(async (src) => {
    const db: IDBDatabase = await new Promise((r) => {
      const q = indexedDB.open('p3c-recolor');
      q.onsuccess = () => r(q.result);
    });
    const tx = db.transaction('kv', 'readwrite');
    // a page closed before the commit loses the write (seen in WebKit): wait for it
    const committed = new Promise((r, j) => {
      tx.oncomplete = r;
      tx.onabort = j;
    });
    const s = tx.objectStore('kv');
    const get = (k: string) =>
      new Promise((r) => {
        const q = s.get(k);
        q.onsuccess = () => r(q.result);
      });
    const out = await new Function('s', 'get', `return (async()=>{${src}})()`)(
      s,
      get,
    );
    await committed;
    db.close();
    return out;
  }, f);
const live = async (ctx: BrowserContext) => {
  const b = await ctx.newPage();
  await b.route('**/*', (r) =>
    new URL(r.request().url()).pathname === '/'
      ? r.fulfill({ path: LIVE, contentType: 'text/html' })
      : r.continue(),
  );
  await b.goto('/?calphotons=100');
  await openSetup(b);
  expect(await b.getByRole('button', { name: 'Clear…' }).count()).toBe(0);
  return b;
};

test('L live version tab', async ({ context, page: a }) => {
  test.skip(
    !existsSync(LIVE),
    'needs a build of the version before the tab lock',
  );
  await a.goto('/?calphotons=100');
  await importOwnerCalibration(a);
  await openSetup(a);
  await newSet(a, 'CMY');
  const L = await libLen(a);
  const b = await live(context);
  let d = await ask(a);
  console.log('L dialog with live tab open:', await text(d));
  await expect(d).toContainText('Close the other tabs');
  await d.getByRole('button', { name: 'Cancel' }).click();
  await b.close();
  await clear(a);
  await expect(a.getByTestId('setup-cleared')).toBeVisible();
  const c = await live(context);
  await newSet(c, 'RGB + White');
  await c.waitForTimeout(3000);
  console.log('L live tab after clear made', await setsOf(c), await libLen(c));
  await a.getByRole('button', { name: /^Restore cleared/ }).click();
  const q = a.getByRole('dialog', { name: 'Restore the cleared setup?' });
  await q.getByRole('button', { name: 'Restore', exact: true }).click();
  await a.waitForTimeout(1500);
  console.log('L restore with live tab open:', await msgs(a), await setsOf(a));
  expect(await setsOf(a)).toEqual(['RGB + White']);
  await c.close();
  await a.getByRole('button', { name: /^Restore cleared/ }).click();
  await q.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(a.getByText('Setup restored')).toBeVisible();
  console.log('L restored', await setsOf(a), await libLen(a));
  expect(await libLen(a)).toBe(L);
});
test('C crashed tab', async ({ context, page: a, browserName }) => {
  await a.goto('/?calphotons=100');
  await openSetup(a);
  await newSet(a, 'CMY');
  const b = await context.newPage();
  await b.goto('/');
  await openSetup(b);
  let d = await ask(a);
  await expect(d).toContainText('Close the other tabs');
  await d.getByRole('button', { name: 'Cancel' }).click();
  if (browserName === 'chromium') {
    const cdp = await context.newCDPSession(b);
    void cdp.send('Page.crash').catch(() => {});
  } else {
    // only Chromium can be told to crash a tab; elsewhere the tab goes away without running any of its own
    // code, so here too nothing in it lets go of its lock
    await b.close({ runBeforeUnload: false });
  }
  // the browser lets go of a dead tab's lock in its own time, and the dialog asks once, when it opens: ask
  // again until it has
  await expect(async () => {
    d = await ask(a);
    const said = await d.innerText();
    await d.getByRole('button', { name: 'Cancel' }).click();
    expect(said).not.toContain('Close the other tabs');
  }).toPass({ timeout: 30_000 });
});
const halfDone = async (ctx: BrowserContext, spoil: boolean) => {
  const a = await ctx.newPage();
  await a.goto('/?calphotons=100');
  await importOwnerCalibration(a);
  await openSetup(a);
  await newSet(a, 'CMY');
  await clear(a);
  await expect(a.getByTestId('setup-cleared')).toBeVisible();
  console.log(
    'meta',
    await idb(
      a,
      `const k='p3c-recolor.cleared-setup.v1'; const m=JSON.parse(await get(k)); s.put(JSON.stringify({pending:{was:m.slot}}),k); ${spoil ? "s.delete(k+'.'+m.slot);" : ''} return m;`,
    ),
  );
  await a.close();
};
test('P1 half-done clear, one tab', async ({ context }) => {
  await halfDone(context, false);
  const p = await context.newPage();
  await p.goto('/');
  await p.waitForTimeout(3000);
  console.log(
    'P1',
    await setsOf(p),
    await libLen(p),
    '| messages:',
    await msgs(p),
  );
  expect(await libLen(p)).toBeGreaterThan(0);
});
test('P2 half-done clear, two tabs that see each other', async ({ context }) => {
  await halfDone(context, false);
  // a third tab that stays open: neither of the two can be the only one, whatever their timing
  const other = await context.newPage();
  await other.goto('/favicon.svg');
  await other.evaluate(
    () =>
      void navigator.locks.request(
        'p3c-recolor.tab',
        { mode: 'shared' },
        () => new Promise(() => {}),
      ),
  );
  const [p, q] = [await context.newPage(), await context.newPage()];
  await Promise.all([p.goto('/'), q.goto('/')]);
  // the app does not start in either tab, so neither can write over what is left
  for (const t of [p, q])
    await expect(t.getByRole('alert')).toContainText('Your setup is not lost');
  await other.close();
  await q.close();
  await p.reload();
  await expect(p.getByRole('menuitem', { name: 'File' })).toBeVisible();
  expect(await setsOf(p)).toEqual(['CMYKW', 'CMY']);
  expect(await libLen(p)).toBeGreaterThan(0);
});
test('P2b half-done clear, two tabs reopened together', async ({ context }) => {
  await halfDone(context, false);
  const [p, q] = [await context.newPage(), await context.newPage()];
  await Promise.all([p.goto('/'), q.goto('/')]);
  // Either tab may for an instant be the only one (the other has let go of its own lock to try) and put the
  // setup back, or both see each other and neither starts. What never happens: the app on a half-done clear.
  const started = [];
  for (const t of [p, q]) {
    const app = t.getByRole('menuitem', { name: 'File' });
    await expect(app.or(t.getByRole('alert'))).toBeVisible();
    if (await app.isVisible()) started.push(t);
    else
      await expect(t.getByRole('alert')).toContainText(
        'Your setup is not lost',
      );
  }
  for (const t of started) {
    expect(await setsOf(t)).toEqual(['CMYKW', 'CMY']);
    expect(await libLen(t)).toBeGreaterThan(0);
  }
  await q.close();
  await p.reload();
  await expect(p.getByRole('menuitem', { name: 'File' })).toBeVisible();
  expect(await setsOf(p)).toEqual(['CMYKW', 'CMY']);
  expect(await libLen(p)).toBeGreaterThan(0);
});
test('P3 half-done clear whose copy is unreadable', async ({ context }) => {
  await halfDone(context, true);
  const p = await context.newPage();
  await p.goto('/');
  await p.waitForTimeout(3000);
  console.log('P3 messages:', await msgs(p));
  await openSetup(p);
  await newSet(p, 'CMY');
  await p.waitForTimeout(1000);
  console.log('P3 dialog:', await text(await ask(p)));
});
test('H a tab stuck while alone: a new tab', async ({ context, page: a }) => {
  await a.goto('/favicon.svg');
  await a.evaluate(
    () =>
      void navigator.locks.request(
        'p3c-recolor.tab',
        () => new Promise(() => {}),
      ),
  );
  const b = await context.newPage();
  await b.goto('/');
  await expect(b.getByRole('alert')).toContainText('Waiting for another tab');
});
const locked = async (p: Page) => {
  await loadCube(p);
  await openSetup(p);
  await newSet(p, 'RGB + White');
  await p.getByRole('button', { name: 'Close setup' }).click();
  await expect(p.getByTestId('setup-state')).not.toHaveText(/Updating/, {
    timeout: 40000,
  });
  await p
    .locator('.palette .row')
    .first()
    .getByRole('button', { name: 'Keep this mix' })
    .click({ force: true });
  await p.waitForTimeout(1500);
};
test('K1 kept mix, the set changed in another tab', async ({ context, page: p }) => {
  await locked(p);
  console.log('K1 before', await pal(p));
  const q = await context.newPage();
  await q.goto('/?calphotons=100');
  await openSetup(q);
  await removeSpool(q, 1);
  await q.waitForTimeout(500);
  await q.close();
  await p.waitForTimeout(4000);
  await p
    .locator('.palette .row')
    .first()
    .getByRole('button', { name: 'Keep this mix' })
    .scrollIntoViewIfNeeded();
  await openSetup(p);
  console.log(
    'K1 spools',
    await p.getByTestId('spool').allInnerTexts(),
    'locked pressed',
    await p
      .locator('.palette .row')
      .first()
      .getByRole('button', { name: 'Keep this mix' })
      .getAttribute('aria-pressed'),
    await p.locator('.palette .row').first().innerText(),
    await msgs(p),
    await pal(p),
  );
});
test('K2 kept mix: clear, one edit, undo twice', async ({ page: p }) => {
  await locked(p);
  await p
    .getByRole('radio', { name: 'Closest colour' })
    .check({ force: true })
    .catch(async () => p.getByText('Closest colour', { exact: true }).click());
  await p.waitForTimeout(1500);
  console.log('K2 before', await pal(p));
  const d = await ask(p);
  console.log('K2 dialog', await text(d));
  await d.getByRole('button', { name: 'Clear', exact: true }).click();
  await p.waitForTimeout(2500);
  console.log('K2 cleared', await pal(p), await msgs(p));
  await p.getByRole('button', { name: 'Close setup' }).click();
  await p
    .locator('.palette .row')
    .nth(1)
    .getByRole('button', { name: 'Keep this mix' })
    .click({ force: true });
  await p.waitForTimeout(1200);
  for (const i of [1, 2, 3]) {
    await p.keyboard.press('Control+z');
    await p.waitForTimeout(2500);
    console.log(
      'K2 undo',
      i,
      await setsOf(p),
      await p
        .getByTestId('set-name')
        .innerText({ timeout: 500 })
        .catch(async () =>
          (await p.getByTestId('setup-chip').innerText()).replace(/\n/g, ' '),
        ),
      await pal(p),
      await msgs(p),
    );
  }
});
test('K3 plain switch: is the release said', async ({ page: p }) => {
  await locked(p);
  await openSetup(p);
  await setRow(p, 'CMYKW').click();
  await p.waitForTimeout(3000);
  console.log('K3', await pal(p), '| messages:', await msgs(p));
});
test('P4 half-done clear, another tab already open', async ({ context }) => {
  await halfDone(context, false);
  const h = await context.newPage();
  await h.goto('/favicon.svg');
  await h.evaluate(
    () =>
      void navigator.locks.request(
        'p3c-recolor.tab',
        { mode: 'shared' },
        () => new Promise(() => {}),
      ),
  );
  const p = await context.newPage();
  await p.goto('/');
  await expect(p.getByRole('alert')).toContainText('Your setup is not lost');
  await h.close();
  await p.reload();
  await openSetup(p);
  console.log('P4 sets', await setsOf(p), 'lib', await libLen(p));
  expect(await libLen(p)).toBeGreaterThan(0);
});
