import { expect, test } from '@playwright/test';

test('?dev lists the marking tasks and opens a review task with its photo and clicks', async ({ page }) => {
  await page.goto('/?dev');
  const list = page.getByTestId('dev-tasks');
  await expect(list).toContainText('V1 F review (APC_0037)');
  await expect(list).toContainText('V2 front re-click (APC_0042)');
  // T1: one task, on the DNG of APC_0048
  await expect(list).toContainText(
    'T1, from above, portrait (APC_0048, from the DNG; the primary photo)',
  );
  await expect(list).toContainText(
    'T1, from above, near overhead (APC_0051, from the DNG',
  );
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
  // the instructions are a step panel with the goal and a diagram, and the whole photo fits the window
  const steps = page.getByTestId('steps');
  await expect(steps).toContainText('Review the committed corner clicks');
  await expect(steps).toContainText(/Step 1 of 8/);
  await expect(
    steps.getByRole('img', { name: /Example drawing of the whole piece/ }),
  ).toBeVisible();
  const box = (await canvas.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(box.width).toBeLessThanOrEqual(vp.width);
  expect(box.height).toBeLessThanOrEqual(vp.height);
  // zoom in and back to fit
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect(page.getByTestId('zoom-level')).toHaveText('150%');
  expect((await canvas.boundingBox())!.width).toBeGreaterThan(box.width * 1.4);
  await page.getByRole('button', { name: 'Fit the whole photo' }).click();
  await expect(page.getByTestId('zoom-level')).toHaveText('100%');
  // pressing the photo shows the magnifier; Escape cancels
  await canvas.hover({ position: { x: 10, y: 10 } });
  await page.mouse.down();
  await expect(
    page.getByLabel('Magnified view of the click point'),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(
    page.getByLabel('Magnified view of the click point'),
  ).toHaveCount(0);
});

test('?dev: every task opens with the goal, a step and its diagram', async ({ page }) => {
  await page.goto('/?dev');
  const buttons = page
    .getByTestId('dev-tasks')
    .getByRole('button', { name: 'Open' });
  await expect(buttons).toHaveCount(29);
  const n = await buttons.count();
  for (let i = 0; i < n; i++) {
    await page.goto('/?dev');
    await page
      .getByTestId('dev-tasks')
      .getByRole('button', { name: 'Open' })
      .nth(i)
      .click();
    const steps = page.getByTestId('steps');
    await expect(steps.locator('.goal')).not.toBeEmpty();
    await expect(steps.getByTestId('step')).toContainText(/Step \d+ of \d+/);
    await expect(
      steps.getByRole('img', { name: /Example drawing of the whole piece/ }),
    ).toBeVisible();
    await expect(steps.locator('svg [data-corner]').first()).toBeVisible();
  }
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

test('?dev lists the T1 tasks and opens the overhead photo on the T1 plate with the shadow step last', async ({ page }) => {
  await page.goto('/?dev');
  await expect(
    page.getByRole('heading', { name: /T1 test print, as printed/ }),
  ).toBeVisible();
  await page
    .getByTestId('dev-tasks')
    .getByRole('listitem')
    .filter({ hasText: 'APC_0048' })
    .getByRole('button', { name: 'Open' })
    .click();
  const canvas = page.getByLabel('Photo T1_T');
  await expect(canvas).toBeVisible();
  await expect
    .poll(() => canvas.evaluate((c: HTMLCanvasElement) => [c.width, c.height]))
    .toEqual([1512, 2016]);
  const steps = page.getByTestId('steps');
  await expect(steps.getByTestId('step')).toContainText('Step 1 of 11');
  await expect(steps.getByTestId('step')).toContainText(
    'Black base plate: the rounded corner',
  );
  // the diagram draws the print (base and units), not only dots
  await expect(steps.locator('svg [data-part="base"]').first()).toBeVisible();
  // the overview svg numbers all 11 points (the close-up shows only the near ones)
  await expect(
    steps
      .getByTestId('step-example')
      .locator('svg')
      .first()
      .locator('[data-corner]'),
  ).toHaveCount(11);
});

test('the normal page does not show the dev list', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dev-tasks')).toHaveCount(0);
});

test('?dev: the list is ordered T1 primary first and set N priority tasks are labelled', async ({ page }) => {
  await page.goto('/?dev');
  const items = page.getByTestId('dev-tasks').getByRole('listitem');
  await expect(items).toHaveCount(29);
  // the tops print task (stage 3B) is listed first, then T1
  await expect(items.first()).toContainText('Tops print');
  await expect(items.nth(1)).toContainText('APC_0048');
  await expect(items.nth(1)).toContainText('primary');
  await expect(items.nth(7)).toContainText('[priority]');
  await expect(
    page.getByTestId('task-label').filter({ hasText: /^\[priority\]$/ }),
  ).toHaveCount(7);
  await expect(items.last()).toContainText(
    'optional, not needed for the release',
  );
});

test('?dev tops task: every step names its face and corner with a generated example, clicks advance, the second round follows', async ({ page }) => {
  await page.goto('/?dev');
  await expect(
    page.getByRole('heading', { name: 'Tops print (stage 3B)' }),
  ).toBeVisible();
  await page
    .getByTestId('dev-tasks')
    .getByRole('listitem')
    .filter({ hasText: 'Tops print, piece 1 from above' })
    .getByRole('button', { name: 'Open' })
    .click();
  const canvas = page.getByLabel('Photo P1_overhead');
  await expect(canvas).toBeVisible();
  await expect
    .poll(() => canvas.evaluate((c: HTMLCanvasElement) => [c.width, c.height]))
    .toEqual([2016, 1512]);
  const steps = page.getByTestId('steps');
  // piece 1: 9 elements, flat top and 20 degree roof, 4 corners, 2 rounds
  await expect(steps.getByTestId('step')).toContainText('Step 1 of 144');
  await expect(steps.getByTestId('step')).toContainText('Round 1 of 2');
  await expect(steps.getByTestId('step')).toContainText(
    'Flat top (the level face behind the 20 degree roof) of narrow black reference pin P1K0 (number 1 from the left of 9)',
  );
  await expect(steps.getByTestId('step')).toContainText(
    'corner 1 of 4, the front-left',
  );
  await expect(
    steps.getByRole('img', { name: /Example drawing of the whole piece/ }),
  ).toBeVisible();
  // the example numbers the four corners of the face in both drawings
  await expect(steps.locator('svg [data-corner]')).toHaveCount(8);
  const box = (await canvas.boundingBox())!;
  for (let i = 0; i < 4; i++) {
    await page.mouse.move(
      box.x + box.width * (0.1 + 0.05 * i),
      box.y + box.height * 0.5,
    );
    await page.mouse.down();
    await page.mouse.up();
  }
  await expect(steps.getByTestId('step')).toContainText('Step 5 of 144');
  await expect(steps.getByTestId('step')).toContainText(
    'unit C40M25K35 (number 2 from the left of 9): corner 1 of 4',
  );
});
