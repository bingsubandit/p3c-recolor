import { expect, test, type Page } from '@playwright/test';
import { exportOk, loadCube } from '../e2e/helpers';

type Manifest = {
  sourceSha: string;
  buildId: string;
  routes: string[];
  assetsDigest: string;
  assets: Record<string, string>;
};

/** Errors the page reports (console errors, uncaught exceptions, failed same-origin requests). */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) =>
    errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`),
  );
  return errors;
}

/** The build id is under More, Credits and version. */
async function expectBuild(page: Page, id: string) {
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Credits and version' }).click();
  await expect(page.getByTestId('build-id')).toHaveText(`Build ${id}`);
  await page.keyboard.press('Escape');
}

test('built artifact: loads, matches its manifest, estimates and exports, reloads from cache', async ({ page, request }) => {
  const errors = watchErrors(page);

  const res = await request.get('/manifest.json');
  expect(res.ok()).toBe(true);
  const manifest = (await res.json()) as Manifest;
  expect(manifest.routes).toContain('estimate');
  expect(Object.keys(manifest.assets)).toContain('index.html');

  // the page loads and shows the manifest's build id
  await page.goto('/');
  await expect(page.locator('.stage input[type=file]')).toBeAttached();
  await expectBuild(page, manifest.buildId);

  // estimate workflow (no calibration): load the model, export, the 3MF passes the checker
  await loadCube(page);
  await exportOk(page);

  // cached reload: the same build id after a reload and after a second visit
  const again = await page.reload();
  expect([200, 304]).toContain(again!.status());
  await expectBuild(page, manifest.buildId);
  await page.goto('/?again=1');
  await expectBuild(page, manifest.buildId);

  expect(errors).toEqual([]);
});
