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

test('the normal page does not show the dev list', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dev-tasks')).toHaveCount(0);
});
