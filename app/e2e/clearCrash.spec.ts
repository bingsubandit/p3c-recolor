import { expect, test, type Page } from '@playwright/test';
import { loadCube, newSet, openSetup, setRow, oldSpools } from './helpers';

test.beforeEach(({ context }) => oldSpools(context));
const start = async (p: Page, set: string, lock: boolean) => {
  const errs: string[] = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await loadCube(p);
  await openSetup(p);
  await newSet(p, set);
  await expect(p.getByTestId('set-name')).toHaveText(set);
  await p.getByRole('button', { name: 'Close setup' }).click();
  await expect(p.getByTestId('setup-state')).not.toHaveText(/Updating/, {
    timeout: 40000,
  });
  if (lock)
    await p
      .locator('.palette .row')
      .first()
      .getByRole('button', { name: 'Keep this mix' })
      .click({ force: true });
  await openSetup(p);
  return errs;
};
for (const set of ['RGB + White', 'CMY'])
  for (const lock of [false, true]) {
    test(`clear with a model open: ${set} lock=${lock}`, async ({ page: p }) => {
      const errs = await start(p, set, lock);
      await p.getByRole('button', { name: 'Clear…' }).click();
      await p
        .getByRole('dialog', { name: 'Clear this setup?' })
        .getByRole('button', { name: 'Clear', exact: true })
        .click();
      await p.waitForTimeout(3000);
      const alive = await p.getByTestId('setup-chip').count();
      const palette = alive
        ? await p.evaluate(() => {
            const s = JSON.parse(
              localStorage.getItem('p3c-recolor.session')!,
            ).project.palette;
            return JSON.stringify([s.recipes, s.locked]);
          })
        : '';
      await p.reload();
      await p.waitForTimeout(3000);
      const after = await p.getByTestId('setup-chip').count();
      if (after) {
        await openSetup(p);
        await p.waitForTimeout(3000);
      }
      const restore = after
        ? await p.getByRole('button', { name: /^Restore cleared/ }).count()
        : -1;
      console.log(
        `CRASH ${set} lock=${lock}: alive=${alive} errs=${JSON.stringify(errs.slice(0, 2))} afterReload=${after} restoreButton=${restore} ${palette}`,
      );
      expect(alive).toBe(1);
    });
  }
test('plain switch RGB + White -> Starter set', async ({ page: p }) => {
  const errs = await start(p, 'RGB + White', true);
  await setRow(p, 'CMYKW').click();
  await p.waitForTimeout(3000);
  console.log(
    'SWITCH alive',
    await p.getByTestId('setup-chip').count(),
    errs.slice(0, 2),
    await p.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('p3c-recolor.session')!).project
        .palette;
      return JSON.stringify([s.recipes, s.locked]);
    }),
  );
  expect(errs).toEqual([]);
});

test('after the crash and a reload, Restore gives the set back', async ({ page: p }) => {
  await start(p, 'CMY', false);
  p.on('pageerror', (e) => console.log('STACK', (e.stack ?? '').slice(0, 700)));
  await p.getByRole('button', { name: 'Clear…' }).click();
  await p
    .getByRole('dialog', { name: 'Clear this setup?' })
    .getByRole('button', { name: 'Clear', exact: true })
    .click();
  await p.waitForTimeout(3000);
  await p.reload();
  await openSetup(p);
  await p
    .getByRole('button', { name: /^Restore cleared/ })
    .click({ timeout: 15000 });
  await p.waitForTimeout(4000);
  console.log(
    'RESTORE alive',
    await p.getByTestId('setup-chip').count(),
    await p.evaluate(() =>
      JSON.parse(localStorage.getItem('p3c-recolor.setup.v1')!).sets.map(
        (s: any) => s.name,
      ),
    ),
  );
});
