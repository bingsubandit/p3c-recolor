import { expect, test } from '@playwright/test';

test('?dev lists the marking tasks and opens a review task with its photo and clicks', async ({ page }) => {
  await page.goto('/?dev');
  const list = page.getByTestId('dev-tasks');
  await expect(list).toContainText('V1 F review (APC_0037)');
  await expect(list).toContainText('V2 front re-click (APC_0042)');
  await expect(
    list
      .getByRole('listitem')
      .filter({ hasText: 'V2 front re-click (APC_0042)' })
      .getByRole('button', { name: 'Open' }),
  ).toBeEnabled();
  await list
    .getByRole('listitem')
    .filter({ hasText: 'V1 F review (APC_0037)' })
    .getByRole('button', { name: 'Open' })
    .click();
  const canvas = page.getByLabel('Photo V1_F');
  await expect(canvas).toBeVisible();
  // the marker works on the pipeline grid, not a scaled copy
  await expect
    .poll(() => canvas.evaluate((c: HTMLCanvasElement) => [c.width, c.height]))
    .toEqual([2016, 1512]);
  await expect(page.getByText(/All corners placed/)).toBeVisible();
  await expect(page.getByTestId('scheme-V1_F')).toBeHidden();
});

test("?dev lists the set N tasks under their heading and opens one on plate A'", async ({ page }) => {
  await page.goto('/?dev');
  await expect(
    page.getByRole('heading', { name: "Set N (robustness set, plate A')" }),
  ).toBeVisible();
  const list = page.getByTestId('dev-tasks');
  await expect(list).toContainText(
    'Set N, A front, about 40 degrees (APC_0025)',
  );
  await expect(list).toContainText('Set N, C wedge, K half down (APC_0020)');
  await list
    .getByRole('listitem')
    .filter({ hasText: 'APC_0025' })
    .getByRole('button', { name: 'Open' })
    .click();
  const canvas = page.getByLabel('Photo A_F');
  await expect(canvas).toBeVisible();
  await expect
    .poll(() => canvas.evaluate((c: HTMLCanvasElement) => [c.width, c.height]))
    .toEqual([2016, 1512]);
  await expect(page.getByText(/Corner 1 of 6/)).toBeVisible();
});

test('the normal page does not show the dev list', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dev-tasks')).toHaveCount(0);
});
