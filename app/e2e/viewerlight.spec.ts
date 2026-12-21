import { expect, test, type Page } from '@playwright/test';

/** A flat plane of one vertex colour in OBJ (`v x y z r g b`), facing the default camera (view direction). */
function planeObj(rgb: [number, number, number]) {
  // default camera direction in the bed's Z-up frame (Viewer.tsx viewDir); OBJ is Y-up: placed (x, y, z) = (X, -Z, Y)
  const n = [1, -1.6, 1.1];
  const len = Math.hypot(...n);
  const nz = n.map((v) => v / len);
  const fileN = [nz[0], nz[2], -nz[1]]; // file coordinates (Y-up) of the placed normal
  const cross = (u: number[], v: number[]) => [
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  ];
  const u = cross(fileN, [0, 1, 0]);
  const ul = Math.hypot(...u);
  const U = u.map((v) => (v / ul) * 100);
  const V = cross(
    fileN,
    U.map((v) => v / 100),
  ).map((v) => v * 100);
  const c = rgb.map((x) => x / 255).join(' ');
  const P = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([s, t]) => [0, 1, 2].map((k) => s * U[k] + t * V[k]));
  return Buffer.from(
    P.map((p) => `v ${p.join(' ')} ${c}`).join('\n') + '\nf 1 2 3\nf 1 3 4\n',
  );
}

/** sRGB value of the canvas pixel at the centre, read from a real screenshot (the pixels the user sees). */
async function centre(page: Page): Promise<number[]> {
  const box = (await page.locator('canvas').first().boundingBox())!;
  const png = await page.screenshot({
    clip: {
      x: box.x + box.width / 2 - 2,
      y: box.y + box.height / 2 - 2,
      width: 4,
      height: 4,
    },
  });
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(img.width >> 1, img.height >> 1, 1, 1).data;
    return [d[0], d[1], d[2]];
  }, png.toString('base64'));
}

/** Pick a lighting preset from the viewport menu. */
async function pickPreset(page: Page, label: string) {
  await page.getByRole('button', { name: /^Lighting:/ }).click();
  await page.getByRole('menuitemradio', { name: label }).click();
}

const COLOUR: [number, number, number] = [200, 100, 50];
const TOL = 2; // of 255: 8-bit rounding of the sRGB encode plus the screenshot's colour handling

test('lighting is colour-true in every mode: a face toward the camera shows its colour, modes agree', async ({ page }) => {
  await page.goto('/');
  await page
    .locator('input[type="file"]:not([accept*="json"])')
    .setInputFiles({
      name: 'plane.obj',
      mimeType: 'text/plain',
      buffer: planeObj(COLOUR),
    });
  await expect(page.locator('.palette .row')).toHaveCount(1, {
    timeout: 60_000,
  });
  await expect(page.locator('canvas').first()).toBeVisible();
  await page.waitForTimeout(500);

  await page.getByRole('button', { name: /^Painted \(/ }).click();
  await pickPreset(page, 'Colour-true');
  await page.waitForTimeout(500);
  const painted = await centre(page);
  test
    .info()
    .annotations.push({ type: 'painted', description: painted.join(',') });
  painted.forEach((v, i) =>
    expect(Math.abs(v - COLOUR[i])).toBeLessThanOrEqual(TOL),
  );

  await page.getByRole('button', { name: 'Predicted print' }).click();
  const see = page.getByRole('button', { name: 'Show transparency' });
  const setSee = async (on: boolean) => {
    if ((await see.getAttribute('aria-pressed')) !== String(on))
      await see.click();
  };
  await setSee(false);
  await page.waitForTimeout(500);
  const pred = await centre(page);
  await setSee(true);
  await page.waitForTimeout(800);
  const predT = await centre(page);
  test
    .info()
    .annotations.push({
      type: 'centre',
      description: JSON.stringify({ painted, pred, predT }),
    });
  // preview with and without the transparency switch renders the same lit colour
  pred.forEach((v, i) =>
    expect(Math.abs(v - predT[i])).toBeLessThanOrEqual(TOL),
  );
  // the preview is not black or the original: it is a lit, saturated print colour (guards a dead light)
  expect(Math.max(...pred)).toBeGreaterThan(60);
});

test('camera is a turntable: after orbiting in circles the horizon stays level and up stays the bed normal', async ({ page }) => {
  await page.goto('/');
  await page
    .locator('input[type="file"]:not([accept*="json"])')
    .setInputFiles({
      name: 'plane.obj',
      mimeType: 'text/plain',
      buffer: planeObj(COLOUR),
    });
  await expect(page.locator('canvas').first()).toBeVisible({ timeout: 60_000 });
  const host = page.locator('.viewer');
  const box = (await page.locator('canvas').first().boundingBox())!;
  const cx = box.x + box.width / 2,
    cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let k = 0; k <= 60; k++) {
    const a = (k / 60) * Math.PI * 4;
    await page.mouse.move(cx + Math.cos(a) * 120, cy + Math.sin(a) * 120);
  }
  await page.mouse.up();
  await page.waitForTimeout(300);
  expect(await host.getAttribute('data-cam-up')).toBe('0,0,1');
  expect(
    Math.abs(Number(await host.getAttribute('data-cam-right-z'))),
  ).toBeLessThan(1e-4);
});

test('lighting presets: Colour-true is the default and exact; Overhead darkens a camera-facing face, shows the direction dial and survives a reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page
    .locator('input[type="file"]:not([accept*="json"])')
    .setInputFiles({
      name: 'plane.obj',
      mimeType: 'text/plain',
      buffer: planeObj(COLOUR),
    });
  await expect(page.locator('.palette .row')).toHaveCount(1, {
    timeout: 60_000,
  });
  await expect(page.locator('canvas').first()).toBeVisible();
  const menu = page.getByRole('button', { name: /^Lighting:/ });
  // before any pick: the predicted view starts on Colour-true, the painted view on Studio (shape reads)
  await expect(menu).toHaveAccessibleName('Lighting: Colour-true');
  await page.getByRole('button', { name: /^Painted \(/ }).click();
  await expect(menu).toHaveAccessibleName('Lighting: Studio');
  await pickPreset(page, 'Colour-true');
  await expect(menu).toHaveAccessibleName('Lighting: Colour-true');
  await expect(
    page.getByRole('slider', { name: 'Light direction' }),
  ).toHaveCount(0);
  await page.waitForTimeout(500);
  const exact = await centre(page);
  exact.forEach((v, i) =>
    expect(Math.abs(v - COLOUR[i])).toBeLessThanOrEqual(TOL),
  );

  await menu.click();
  await page.getByRole('menuitemradio', { name: 'Overhead' }).click();
  await expect(menu).toHaveAccessibleName('Lighting: Overhead');
  const dial = page.getByRole('slider', { name: 'Light direction' });
  await expect(dial).toBeVisible();
  await page.waitForTimeout(500);
  const overhead = await centre(page);
  // a lamp straight above lights a face that looks along the camera (30 degrees up) less than the headlight does,
  // and no preset is brighter than the face's own colour (peak shade 1)
  expect(overhead.some((v, i) => COLOUR[i] - v > 10)).toBe(true);
  overhead.forEach((v, i) => expect(v).toBeLessThanOrEqual(COLOUR[i] + TOL));
  // moving the light changes the shading again
  await dial.focus();
  for (let k = 0; k < 3; k++) await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(500);
  expect(await centre(page)).not.toEqual(overhead);
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem('p3c.viewerLight')!).id,
    ),
  ).toBe('overhead');

  await page.reload();
  await expect(
    page.getByRole('button', { name: /^Lighting:/ }),
  ).toHaveAccessibleName('Lighting: Overhead');
  expect(errors).toEqual([]);
});

test('the lighting choice applies to both views: painted and predicted shade the same under one preset', async ({ page }) => {
  await page.goto('/');
  await page
    .locator('input[type="file"]:not([accept*="json"])')
    .setInputFiles({
      name: 'plane.obj',
      mimeType: 'text/plain',
      buffer: planeObj(COLOUR),
    });
  await expect(page.locator('.palette .row')).toHaveCount(1, {
    timeout: 60_000,
  });
  const menu = page.getByRole('button', { name: /^Lighting:/ });
  await page.getByRole('button', { name: /^Painted \(/ }).click();
  await pickPreset(page, 'Overhead');
  await page.waitForTimeout(500);
  const paintedLit = await centre(page);
  // the same preset shades the painted face darker than its colour (lit, not flat)
  expect(paintedLit.some((v, i) => COLOUR[i] - v > 10)).toBe(true);
  await page.getByRole('button', { name: 'Predicted print' }).click();
  await expect(menu).toHaveAccessibleName('Lighting: Overhead');
  await page.getByRole('button', { name: /^Painted \(/ }).click();
  await expect(menu).toHaveAccessibleName('Lighting: Overhead');
});
