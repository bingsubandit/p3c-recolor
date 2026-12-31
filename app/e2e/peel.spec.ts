import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { build } from 'vite';
import type { Box, Scenario } from './peelHarness';

// The depth-peeled view (?peel, components/viewerPeel.ts). First the renderer alone on boxes, against the same
// composition in TypeScript (lib/peelLight.ts, lib/peelTrace.ts) on the ray's own crossings.
const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
let harness: string;

test.beforeAll(async () => {
  const out = await build({
    root: APP,
    configFile: false,
    logLevel: 'error',
    define: { 'process.env.NODE_ENV': '"production"' },
    build: {
      write: false,
      minify: false,
      lib: {
        entry: join(APP, 'e2e', 'peelHarness.ts'),
        formats: ['iife'],
        name: 'peelHarness',
      },
    },
  });
  const first = (Array.isArray(out) ? out[0] : out) as {
    output: { code?: string }[];
  };
  harness = first.output[0].code!;
});

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.setContent('<!doctype html><body></body>');
  await page.addScriptTag({ content: harness });
  expect(await page.evaluate(() => window.peelHarness.supported)).toBe(true);
  return errors;
}

const box = (
  y: number,
  depth: number,
  row: number,
  more: Partial<Box> = {},
): Box => ({ at: [1.3, y, 0.7], size: [20, depth, 18], row, ...more });

const run = (page: Page, s: Scenario) =>
  page.evaluate((x) => window.peelHarness.run(x), s);

/** 8-bit levels: the half-float average and the rounding of the output */
const LEVELS = 2;

async function matches(page: Page, s: Scenario, crossings: number) {
  const r = await run(page, s);
  expect(r.error).toBe(0);
  expect(r.crossings).toBe(crossings);
  for (let c = 0; c < 3; c++)
    expect(
      Math.abs(r.got[c] - r.want[c]),
      `${JSON.stringify(r)}`,
    ).toBeLessThanOrEqual(LEVELS);
  return r.got;
}

const SCENES: Record<string, [Scenario, number]> = {
  'two overlapping cubes': [{ boxes: [box(-5, 20, 0), box(8, 20, 1)] }, 4],
  'two overlapping cubes the other way round': [
    { boxes: [box(-5, 20, 1), box(8, 20, 0)] },
    4,
  ],
  'touching cubes': [{ boxes: [box(-10, 20, 0), box(10, 20, 1)] }, 4],
  'a cube inside a cube': [{ boxes: [box(0, 30, 0), box(0, 10, 2)] }, 4],
  'a solid cube inside a walled one': [
    { boxes: [box(0, 30, 0), box(0, 10, 2, { solid: true })] },
    4,
  ],
  'three cubes inside one another, lit from the side': [
    {
      boxes: [box(0, 40, 0), box(0, 26, 1), box(0, 12, 2)],
      lit: true,
    },
    6,
  ],
  'a solid cube before a hollow one, lit from the side': [
    {
      boxes: [box(-10, 10, 0, { solid: true }), box(10, 10, 1)],
      lit: true,
    },
    4,
  ],
  'an inward wound cube, lit from the side': [
    { boxes: [box(0, 20, 0, { inward: true })], lit: true },
    2,
  ],
  'a painted cube': [{ boxes: [box(0, 20, 0, { far: 1 })] }, 2],
  'an open box': [{ boxes: [box(0, 20, 0, { open: true })] }, 1],
  'a solid cube': [{ boxes: [box(0, 20, 1, { solid: true })] }, 2],
  'an inward wound cube': [{ boxes: [box(0, 20, 0, { inward: true })] }, 2],
  'an opaque box behind': [
    {
      boxes: [box(0, 20, 0)],
      opaque: {
        at: [1.3, 30, 0.7],
        size: [20, 10, 18],
        color: [0.1, 0.6, 0.2],
      },
    },
    2,
  ],
  'an opaque box between': [
    {
      boxes: [box(-20, 10, 0), box(20, 10, 1)],
      opaque: { at: [1.3, 0, 0.7], size: [20, 6, 18], color: [0.6, 0.1, 0.2] },
    },
    2,
  ],
  'five boxes: past the eighth crossing': [
    { boxes: [0, 1, 2, 3, 4].map((i) => box(-24 + 12 * i, 6, i % 3)) },
    10,
  ],
  'while moving: four layers': [
    { boxes: [box(-24, 6, 0), box(-12, 6, 1), box(0, 6, 2)], moving: true },
    6,
  ],
  'a faded row': [{ boxes: [box(-10, 10, 0), box(10, 10, 1)], dim: [1] }, 4],
  'real tables: solid behind walled': [
    {
      boxes: [box(-10, 8, 0), box(10, 8, 1, { solid: true })],
      real: true,
    },
    4,
  ],
};

for (const [name, [scene, crossings]] of Object.entries(SCENES))
  test(`peel: ${name}`, async ({ page }) => {
    const errors = await open(page);
    await matches(page, scene, crossings);
    expect(errors).toEqual([]);
  });

// every 25th pixel of a picture with edges, corners and bent ways in it
const turned: [number, number] = [0.5, 0.6];
const cube = (more: Partial<Box> = {}): Box => ({
  at: [0, 0, 0],
  size: [20, 20, 20],
  row: 0,
  turn: turned,
  ...more,
});
const GRIDS: Record<string, Scenario> = {
  'a solid cube, turned': { boxes: [cube({ solid: true })] },
  'a walled cube, turned': { boxes: [cube()] },
  'two overlapping cubes, turned': {
    boxes: [cube({ solid: true }), cube({ at: [7, 6, 3], row: 1 })],
  },
  'a painted cube, turned': { boxes: [cube({ solid: true, far: 1 })] },
  'a fine mesh': { boxes: [cube({ solid: true, cut: 8 })] },
  'a fine walled mesh': { boxes: [cube({ cut: 8 })] },
  'a cylinder': {
    boxes: [cube({ solid: true, round: true, turn: [0.6, 0] })],
  },
  'a solid cube, wide angle': {
    boxes: [cube({ solid: true })],
    near: true,
    lit: true,
  },
  'a walled cube, wide angle': { boxes: [cube()], near: true },
  'an opaque core': {
    boxes: [
      cube({ solid: true }),
      cube({ size: [8, 8, 8], row: 1, paint: [0.6, 0.1, 0.1] }),
    ],
  },
  'on a printed base': {
    boxes: [cube({ solid: true, turn: [0, 0.6] })],
    opaque: {
      at: [0, 0, -12],
      size: [30, 30, 4],
      color: [0.1, 0.5, 0.2],
      printed: true,
    },
    near: true,
  },
  'a solid cube, turned, 24 samples': {
    boxes: [cube({ solid: true })],
    per: 24,
  },
  'a walled cube, turned, 12 samples': { boxes: [cube()], per: 12 },
  'while moving, traced': {
    boxes: [cube({ solid: true })],
    moving: true,
    trace: true,
  },
  'while moving, straight': {
    boxes: [cube({ solid: true })],
    moving: true,
  },
};

for (const [name, scene] of Object.entries(GRIDS))
  test(`peel per pixel: ${name}`, async ({ page }) => {
    const errors = await open(page);
    const r = await run(page, { ...scene, grid: true });
    expect(r.error).toBe(0);
    const covered = r.pixels.filter((q) => q.crossings);
    const off = covered.filter((q) =>
      q.got.some((v, c) => Math.abs(v - q.want[c]) > LEVELS),
    );
    const worst = Math.max(
      ...covered.map((q) =>
        Math.max(...q.got.map((v, c) => Math.abs(v - q.want[c]))),
      ),
    );
    console.log(
      `GRID ${name}: ${covered.length} covered, ${covered.filter((q) => q.bent).length} bent, ${off.length} off, worst ${worst}`,
    );
    // a lookup is one pixel of the peeled layers: where a way meets an edge or grazes a face, the last bits of
    // depth and normal decide which face it takes
    // a moving picture's pixel mixes four of a grid twice as coarse: any of the four can be such a one
    expect(off.length, JSON.stringify(off.slice(0, 4))).toBeLessThanOrEqual(
      Math.ceil(covered.length / (scene.moving ? 6 : 50)),
    );
    expect(errors).toEqual([]);
  });

test('peel: order, winding', async ({ page }) => {
  await open(page);
  const of = async (name: string) => (await run(page, SCENES[name][0])).got;
  expect(await of('two overlapping cubes')).not.toEqual(
    await of('two overlapping cubes the other way round'),
  );
  expect(await of('an inward wound cube')).toEqual(
    (await run(page, { boxes: [box(0, 20, 0)] })).got,
  );
});

test('peel: the picture survives a lost context', async ({ page }) => {
  await open(page);
  const r = await page.evaluate(
    (s) => window.peelHarness.lost(s),
    SCENES['two overlapping cubes'][0],
  );
  expect(r.after).toEqual(r.before);
});

test('peel: dispose frees what it made', async ({ page }) => {
  await open(page);
  const r = await page.evaluate(
    (s) => window.peelHarness.disposal(s),
    SCENES['two overlapping cubes'][0],
  );
  expect(r.during.textures).toBeGreaterThan(r.before.textures);
  expect(r.after).toEqual(r.before);
});

// ---- in the app ----
const FIX = join(APP, 'tests', 'fixtures', 'files');
/** CMY, white and a clear filament */
const SETUP = JSON.stringify({
  version: 1,
  sets: [
    {
      id: 'e2e-clear',
      name: 'CMYW + Clear',
      filaments: [
        ['Cyan', '#0086D6', 7.5],
        ['Magenta', '#EC008C', 4.3],
        ['Yellow', '#FFD100', 4.6],
        ['Bambu White', '#FFFFFF', 3],
        ['Clear', '#F2F2F2', 12],
      ].map(([name, hex, td], i) => ({
        slot: i + 1,
        name,
        hex,
        td,
        ...(i === 4
          ? { transparency: { kind: 'clear', attenuationMm: 20 } }
          : {}),
      })),
    },
  ],
  printerId: 'bambu-p3c',
  setId: 'e2e-clear',
  v: 2,
});

/** `setup`: the stored printer and filament setup; without one, the app's own default set */
async function app(
  page: Page,
  query: string,
  file = 'unpainted_cube.3mf',
  setup: string | null = SETUP,
  size = { width: 1280, height: 800 },
) {
  await page.addInitScript((value) => {
    if (value && !localStorage.getItem('seeded')) {
      localStorage.setItem('seeded', '1');
      localStorage.setItem('p3c-recolor.setup.v1', value);
    }
  }, setup);
  await page.setViewportSize(size);
  await page.goto(`/?calphotons=100${query}`);
  await page.locator('.stage input[type=file]').setInputFiles(join(FIX, file));
  await expect(page.locator('.palette .row').first()).toBeVisible();
}

const view = (page: Page) => page.locator('.viewer');
const atRest = (page: Page) =>
  expect(view(page)).toHaveAttribute('data-peel', 'rest', { timeout: 40_000 });

/** The canvas alone: the readout and, in a small window, the colour's panel lie over it. */
async function picture(page: Page) {
  await page.waitForTimeout(500);
  // the canvas alone: a control drawn over it is not part of the picture
  return page.locator('.viewer canvas').screenshot({
    style:
      'body * { visibility: hidden !important } .viewer canvas { visibility: visible !important }',
  });
}

/** How two pictures differ, so that a failure on a machine we cannot look at says where. */
function difference(page: Page, a: Buffer, b: Buffer) {
  return page.evaluate(
    async (sources) => {
      const [p, q] = await Promise.all(
        sources.map(async (source) => {
          const blob = await (await fetch(source)).blob();
          const bitmap = await createImageBitmap(blob);
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
          const ctx = canvas.getContext('2d')!;
          ctx.drawImage(bitmap, 0, 0);
          return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
        }),
      );
      const out = { pixels: 0, worst: 0, box: [] as number[] };
      if (p.width !== q.width || p.height !== q.height) {
        return { pixels: -1, worst: 0, box: [p.width, p.height, q.width] };
      }
      for (let i = 0; i < p.data.length; i += 4) {
        const d = Math.max(
          ...[0, 1, 2].map((c) => Math.abs(p.data[i + c] - q.data[i + c])),
        );
        if (!d) continue;
        const x = (i / 4) % p.width;
        const y = Math.floor(i / 4 / p.width);
        const [x0, y0, x1, y1] = out.box.length ? out.box : [x, y, x, y];
        out.box = [
          Math.min(x0, x),
          Math.min(y0, y),
          Math.max(x1, x),
          Math.max(y1, y),
        ];
        out.pixels += 1;
        out.worst = Math.max(out.worst, d);
      }
      return out;
    },
    [a, b].map((png) => `data:image/png;base64,${png.toString('base64')}`),
  );
}

/** The traced picture is drawn pixel by pixel in software here: a small window keeps one picture within seconds. */
const SMALL = { width: 1100, height: 600 };

async function seeThroughCube(page: Page, query: string) {
  // half the pixels each way: these tests are about behaviour, and a traced pixel is costly in software
  await page.addInitScript(() => {
    Object.defineProperty(window, 'devicePixelRatio', { get: () => 0.5 });
  });
  await app(page, query, 'unpainted_cube.3mf', SETUP, SMALL);
  await page.locator('.palette .row .rowhead').first().click();
  // a pale part asked to be fully transparent takes the clear filament, whatever the estimate says by then
  await page
    .getByLabel('Colour to match', { exact: true })
    .first()
    .fill('#f4f4f4');
  const field = page.getByLabel('Transparency in percent');
  await field.fill('100');
  await field.blur();
  await expect(page.getByTestId('see-estimate')).toBeVisible({
    timeout: 60_000,
  });
}

test('peel app: an opaque model is drawn pixel for pixel as without peeling', async ({ browser }) => {
  const shot = async (query: string) => {
    const page = await browser.newPage();
    await app(page, query, 'painted_cube.3mf', null);
    await page.waitForTimeout(1500);
    const png = await picture(page);
    await expect(view(page)).not.toHaveAttribute('data-peel');
    await page.close();
    return png;
  };
  const before = await shot('&peel=0');
  expect((await shot('')).equals(before)).toBe(true);
  expect((await shot('&peel')).equals(before)).toBe(true);
});

test('peel app: a saved project is reopened with its part still see-through', async ({ page }) => {
  // made without peeling, so that the shaders are compiled once, by the reopened page
  await seeThroughCube(page, '&peel=0');
  await page.waitForTimeout(1500); // the session is written after a pause
  await page.goto('/?calphotons=100&peel');
  // peeled pictures are drawn only of parts that show what is behind them
  await atRest(page);
  await expect(page.getByLabel('Transparency in percent')).toHaveValue('100');
  await expect(page.getByTestId('see-estimate')).toBeVisible();
});

/** The see-through cube, peeled and at rest; the page's errors are collected. */
async function peeledCube(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await seeThroughCube(page, '&peel');
  // the set's estimate would change the colours (and its notice the picture) while pictures are compared
  await page.getByRole('button', { name: 'Stop' }).click();
  await atRest(page);
  return errors;
}

test('peel app: a see-through part is peeled, picked and turned', async ({ page }) => {
  const errors = await peeledCube(page);
  const readout = page.locator('.peelreadout');
  // one line of times; a tap opens the rest
  await expect(readout).toContainText(/rest \d+ ms/);
  await expect(readout).not.toContainText('layers');
  await readout.getByRole('button').click();
  await expect(readout).toContainText('8 layers · 12 triangles');
  await expect(readout.getByRole('button', { name: 'Copy' })).toBeVisible();
  await readout.getByRole('button', { name: /^moving/ }).click();
  const peeled = await picture(page);

  // picking: a click beside lets the row go, a click on the part takes it again
  const rows = page.locator('.palette .row');
  const box = (await page.locator('.viewer canvas').boundingBox())!;
  await page.mouse.click(box.x + 20, box.y + box.height / 2);
  await expect(rows.first()).not.toHaveClass(/active/);
  // in a small window the colour's panel took room: the view is wider without it
  const canvasBox = async () =>
    (await page.locator('.viewer canvas').boundingBox())!;
  await expect
    .poll(async () => (await canvasBox()).width)
    .toBeGreaterThan(box.width);
  const wide = await canvasBox();
  await page.mouse.click(wide.x + wide.width / 2, wide.y + wide.height / 2);
  await expect(rows.first()).toHaveClass(/active/);

  // a turn of the camera: drawn light, then refined (twice: the first picture drawn light is not timed)
  for (const x of [160, 60]) {
    await page.mouse.move(box.x + 220 - x, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + x, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await atRest(page);
  }
  await expect(readout).toContainText(/moving \d+ ms/);
  await atRest(page);

  // the rotate rings lie over the peeled picture
  await page.getByRole('button', { name: 'Rotate', exact: true }).click();
  await expect(view(page)).toHaveAttribute('data-rings', /\d/);
  await atRest(page);
  await page.getByRole('button', { name: 'Rotate', exact: true }).click();
  await atRest(page);

  // and it is not the picture without peeling
  await page.goto('/?calphotons=100&peel=0');
  await expect(page.locator('.palette .row').first()).toBeVisible();
  await page.waitForTimeout(1500);
  expect((await picture(page)).equals(peeled)).toBe(false);
  expect(errors).toEqual([]);
});

test('peel app: the light while moving can be switched, and both are timed', async ({ page }) => {
  const errors = await peeledCube(page);
  const readout = page.locator('.peelreadout');
  const box = (await page.locator('.viewer canvas').boundingBox())!;
  // the first picture of a kind is not timed, and a slow device draws one picture for a whole short drag: drag
  // until the time is there
  let x = 160;
  const timed = (of: RegExp) =>
    expect(async () => {
      x = 220 - x;
      // high up: the opened readout covers the lower half
      const y = box.y + box.height / 5;
      await page.mouse.move(box.x + 220 - x, y);
      await page.mouse.down();
      await page.mouse.move(box.x + x, y, { steps: 3 });
      await page.mouse.up();
      await expect(readout).toContainText(of, { timeout: 3000 });
    }).toPass();
  await readout.getByRole('button').click();
  await timed(/moving traced \d+ ms/);
  await readout.getByRole('button', { name: 'Straight' }).click();
  await timed(/moving straight \d+ ms/);
  // the sample count of the search, for timing on a device: shown with the times it was taken with
  await expect(readout).toContainText('24 samples per chord at rest');
  await readout.getByRole('button', { name: '12 samples' }).click();
  await expect(readout).toContainText('12 samples per chord at rest');
  await atRest(page);
  expect(errors).toEqual([]);
});

test('peel app: a peeled part survives a lost context and can be hidden', async ({ page }) => {
  const errors = await peeledCube(page);
  const rows = page.locator('.palette .row');
  const before = await picture(page);
  await page.locator('.viewer canvas').evaluate(async (canvas) => {
    const gl = (canvas as HTMLCanvasElement).getContext('webgl2')!;
    const lose = gl.getExtension('WEBGL_lose_context')!;
    const event = (name: string) =>
      new Promise((done) =>
        canvas.addEventListener(name, done, { once: true }),
      );
    const gone = event('webglcontextlost');
    lose.loseContext();
    await gone;
    await new Promise((done) => setTimeout(done, 50));
    const back = event('webglcontextrestored');
    lose.restoreContext();
    await back;
  });
  await atRest(page);
  expect(await difference(page, before, await picture(page))).toEqual({
    pixels: 0,
    worst: 0,
    box: [],
  });

  // hidden: nothing left to peel; shown again: peeled as before
  await rows.first().hover();
  await page.getByRole('button', { name: 'Hide colour' }).first().click();
  await expect(view(page)).not.toHaveAttribute('data-peel');
  await page.getByRole('button', { name: 'Show colour' }).first().click();
  await atRest(page);

  expect(errors).toEqual([]);
});

test('peel app: the page draws on while the shaders compile, then peels', async ({ page }) => {
  // a driver that takes as long as the test wants: KHR_parallel_shader_compile's answer is held back
  await page.addInitScript(() => {
    const held = window as unknown as { linked: boolean; asked: number };
    held.linked = false;
    held.asked = 0;
    const status = 0x91b1; // COMPLETION_STATUS_KHR
    const gl = WebGL2RenderingContext.prototype;
    const { getExtension, getProgramParameter } = gl;
    gl.getExtension = function (this: WebGL2RenderingContext, name: string) {
      return name === 'KHR_parallel_shader_compile'
        ? { COMPLETION_STATUS_KHR: status }
        : (getExtension as (n: string) => unknown).call(this, name);
    } as unknown as typeof getExtension;
    gl.getProgramParameter = function (
      this: WebGL2RenderingContext,
      program: WebGLProgram,
      name: number,
    ) {
      if (name !== status) return getProgramParameter.call(this, program, name);
      held.asked += 1;
      return held.linked;
    };
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await seeThroughCube(page, '&peel');
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { asked: number }).asked),
    )
    .toBeGreaterThan(0);
  await expect(view(page)).not.toHaveAttribute('data-peel');
  const waiting = await picture(page);

  // the see-through part is in that picture: without it the picture is another
  const hide = async (name: 'Hide colour' | 'Show colour') => {
    await page.locator('.palette .row').first().hover();
    await page.getByRole('button', { name }).first().click();
  };
  await hide('Hide colour');
  expect((await picture(page)).equals(waiting)).toBe(false);
  await hide('Show colour');
  await expect(view(page)).not.toHaveAttribute('data-peel');

  await page.evaluate(() => {
    (window as unknown as { linked: boolean }).linked = true;
  });
  await atRest(page);
  expect((await picture(page)).equals(waiting)).toBe(false);
  expect(errors).toEqual([]);
});

test('peel app: on a phone the readout is a small button clear of the model controls', async ({ page }) => {
  await peeledCube(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await atRest(page);
  const box = async (selector: string) =>
    (await page.locator(selector).boundingBox())!;
  const line = await box('.peelreadout > .ui-btn');
  // collapsed: a button no wider than two
  expect(line.height).toBeLessThanOrEqual(48);
  expect(line.width).toBeLessThanOrEqual(96);
  for (const other of [
    '.ui-sheet',
    '.stagetools',
    '.viewswitch',
    '.stagesteps',
  ]) {
    const o = await box(other);
    const apart =
      line.x + line.width <= o.x ||
      o.x + o.width <= line.x ||
      line.y + line.height <= o.y ||
      o.y + o.height <= line.y;
    expect(apart, `${other} ${JSON.stringify({ line, o })}`).toBe(true);
  }
});

test('peel app: without float textures the view without peeling draws', async ({ page }) => {
  await page.addInitScript(() => {
    const proto = WebGL2RenderingContext.prototype;
    const real = Reflect.get(proto, 'getExtension') as (
      name: string,
    ) => unknown;
    Reflect.set(proto, 'getExtension', function (this: unknown, name: string) {
      return name === 'EXT_color_buffer_float' ? null : real.call(this, name);
    });
  });
  await seeThroughCube(page, '&peel');
  await page.waitForTimeout(3000);
  await expect(view(page)).not.toHaveAttribute('data-peel');
  await page.locator('.peelreadout button').click();
  await expect(page.locator('.peelreadout')).toContainText('no layers');
});

/**
 * The pictures' times decide, and this machine's are not a device's: a clock a thousand times slow. It still runs, so
 * that the page's own waits end.
 */
function fastClock() {
  const real = performance.now.bind(performance);
  performance.now = () => real() / 1000;
}

/** A renderer with a graphics card's name: this machine's rasterises in software, where peeling is not tried. */
function graphicsCard() {
  const gl = WebGL2RenderingContext.prototype;
  const real = gl.getParameter;
  gl.getParameter = function (this: WebGL2RenderingContext, p: number) {
    // UNMASKED_RENDERER_WEBGL
    return p === 0x9246 ? 'a graphics card' : real.call(this, p);
  };
}

/** The see-through cube as `?peel=0` draws it. */
async function unpeeled(browser: Browser) {
  const page = await browser.newPage();
  await seeThroughCube(page, '&peel=0');
  await page.waitForTimeout(1500);
  const png = await picture(page);
  await page.close();
  return png;
}

test('peel app: by default it peels without a readout, and follows Show transparency', async ({ page }) => {
  await page.addInitScript(graphicsCard);
  await page.addInitScript(fastClock);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await seeThroughCube(page, '');
  await atRest(page);
  await expect(page.locator('.peelreadout')).toHaveCount(0);
  const show = page.getByRole('button', {
    name: 'Show transparency',
    exact: true,
  });
  await show.click();
  await expect(view(page)).not.toHaveAttribute('data-peel');
  await show.click();
  await atRest(page);
  expect(errors).toEqual([]);
});

test('peel app: a lost context ends the peeling for good', async ({ browser, page }) => {
  await page.addInitScript(graphicsCard);
  await page.addInitScript(fastClock);
  await seeThroughCube(page, '');
  await atRest(page);
  await page.locator('.viewer canvas').evaluate(async (canvas) => {
    const lose = (canvas as HTMLCanvasElement)
      .getContext('webgl2')!
      .getExtension('WEBGL_lose_context')!;
    const event = (name: string) =>
      new Promise((done) =>
        canvas.addEventListener(name, done, { once: true }),
      );
    const gone = event('webglcontextlost');
    lose.loseContext();
    await gone;
    await new Promise((done) => setTimeout(done, 50));
    const back = event('webglcontextrestored');
    lose.restoreContext();
    await back;
  });
  await expect(view(page)).toHaveAttribute('data-peel-off', 'lost');
  await expect(view(page)).not.toHaveAttribute('data-peel');
  expect(
    await difference(page, await unpeeled(browser), await picture(page)),
  ).toEqual({ pixels: 0, worst: 0, box: [] });
});

test('peel app: a device whose pictures stay too slow draws without peeling', async ({ page }) => {
  await page.addInitScript(graphicsCard);
  // each read back of the timed picture takes 150 ms more
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    const real = gl.readPixels as (...a: unknown[]) => void;
    Reflect.set(gl, 'readPixels', function (this: unknown, ...a: unknown[]) {
      const end = Date.now() + 150;
      while (Date.now() < end);
      real.apply(this, a);
    });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await seeThroughCube(page, '');
  // the samples at rest are given up first, then the peeling: turning the view draws the pictures that show it
  const canvas = page.locator('.viewer canvas');
  await expect(async () => {
    await canvas.hover();
    await page.mouse.wheel(0, 1);
    await expect(view(page)).toHaveAttribute('data-peel-off', 'slow', {
      timeout: 3000,
    });
  }).toPass({ timeout: 90_000 });
  await expect(view(page)).not.toHaveAttribute('data-peel');
  await page.waitForTimeout(1000);
  await expect(view(page)).not.toHaveAttribute('data-peel');
  expect(errors).toEqual([]);
});

test('peel app: the samples given up stay given up while the page renders again', async ({ page }) => {
  await page.addInitScript(graphicsCard);
  // every timed picture reads one pixel back: count them, and take 150 ms more over each
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    const real = gl.readPixels as (...a: unknown[]) => void;
    Reflect.set(gl, 'readPixels', function (this: unknown, ...a: unknown[]) {
      if (a[2] === 1 && a[3] === 1) {
        document.body.dataset.timed = String(
          Number(document.body.dataset.timed ?? 0) + 1,
        );
        const end = Date.now() + 150;
        while (Date.now() < end);
      }
      real.apply(this, a);
    });
  });
  await seeThroughCube(page, '');
  // choosing the row and letting it go renders the view anew, between the slow pictures
  const row = page.locator('.palette .row .rowhead').first();
  await expect(async () => {
    await row.click();
    await expect(view(page)).toHaveAttribute('data-peel-off', 'slow', {
      timeout: 200,
    });
  }).toPass({ timeout: 40_000 });
  // of one kind (at rest, or moving as the panel comes and goes): one not counted, three to give up samples,
  // three to give up peeling; of the other at most its first and two more, short of deciding
  expect(
    Number(await page.locator('body').getAttribute('data-timed')),
  ).toBeLessThanOrEqual(10);
});

test('peel app: software rendering draws without peeling from the start', async ({ page }) => {
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    const real = gl.getParameter;
    gl.getParameter = function (this: WebGL2RenderingContext, p: number) {
      return p === 0x9246 ? 'llvmpipe' : real.call(this, p);
    };
  });
  await seeThroughCube(page, '');
  await expect(view(page)).toHaveAttribute('data-peel-off', 'software');
  await page.waitForTimeout(1500);
  await expect(view(page)).not.toHaveAttribute('data-peel');
});

// Faces that lie on each other, as in a multi-part model. Every pixel is compared: a contact decided by the last bits
// of depth shows as speckles over a whole face, far more than the pixels on edges.
const shell = (more: Partial<Box> = {}): Box => ({
  at: [0, 0, 0],
  size: [8, 8, 8],
  hole: [4.8, 4.8, 4.8],
  row: 0,
  solid: true,
  ...more,
});
const core = (more: Partial<Box> = {}): Box => ({
  at: [0, 0, 0],
  size: [4.8, 4.8, 4.8],
  row: 1,
  paint: [0.3, 0.05, 0.05],
  ...more,
});
/** Pixels of 0.05 mm, as on a screen, so that a face's depth changes by more than a contact across one. */
const fine = (boxes: Box[], more: Partial<Scenario> = {}): Scenario => ({
  boxes,
  from: [-0.45, -0.8, 0.4],
  zoom: 3.2,
  size: 201,
  real: true,
  ...more,
});
const TOUCHING: Record<string, Scenario> = {
  'a core in its cavity': fine([shell(), core()]),
  'a core in its cavity, other triangles': fine([shell(), core({ cut: 5 })]),
  'a round core in its cavity': fine([
    shell({ round: true }),
    core({ round: true }),
  ]),
  'a core that touches one side': fine([
    shell(),
    core({ at: [0, -0.8, 0], size: [3.2, 3.2, 3.2], cut: 3 }),
  ]),
  'clear against clear of another colour': fine([
    { at: [0, -2, 0], size: [4.8, 4, 4.8], row: 0, solid: true, cut: 3 },
    { at: [0, 2, 0], size: [4.8, 4, 4.8], row: 1, solid: true, cut: 5 },
  ]),
  'clear against clear, the later one in front': fine([
    { at: [0, 2, 0], size: [4.8, 4, 4.8], row: 0, solid: true, cut: 3 },
    { at: [0, -2, 0], size: [4.8, 4, 4.8], row: 1, solid: true, cut: 5 },
  ]),
  'two clear parts that touch in part': fine([
    { at: [0, -2, 0], size: [4.8, 4, 4.8], row: 0, solid: true },
    { at: [0.4, 2, 0.28], size: [3.2, 4, 3.2], row: 1, solid: true, cut: 4 },
  ]),
};

for (const [name, scene] of Object.entries(TOUCHING))
  test(`peel touching: ${name}`, async ({ page }) => {
    const errors = await open(page);
    const r = await run(page, { ...scene, every: true });
    expect(r.error).toBe(0);
    const covered = r.pixels.filter((q) => q.crossings);
    const off = covered.filter((q) =>
      q.got.some((v, c) => Math.abs(v - q.want[c]) > LEVELS),
    );
    console.log(
      `TOUCHING ${name}: ${covered.length} covered, ${off.length} off`,
    );
    expect(off.length).toBeLessThanOrEqual(covered.length / 80);
    expect(errors).toEqual([]);
  });

/** Pixels of the accent the outline is drawn in, and of the window frame's brown. */
function colours(page: Page, png: Buffer) {
  return page.evaluate(
    async (source) => {
      const bitmap = await createImageBitmap(
        await (await fetch(source)).blob(),
      );
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      const found = { accent: 0, brown: 0 };
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
        if (r > 140 && g < 110 && b > 110 && r - g > 80) found.accent++;
        else if (r - g > 25 && b - g < 15) found.brown++;
      }
      return found;
    },
    `data:image/png;base64,${png.toString('base64')}`,
  );
}

test('peel app: a selected see-through part is outlined and nothing else fades', async ({ page }) => {
  // half the pixels each way, as the other app tests
  await page.addInitScript(() => {
    Object.defineProperty(window, 'devicePixelRatio', { get: () => 0.5 });
  });
  const file = join('..', '..', '..', 'public', 'examples', 'window.3mf');
  await app(page, '&peel', file, SETUP, SMALL);
  const glass = page.locator('.palette .row .rowhead').nth(1);
  await glass.click();
  // a colourless pane: blue glass beside the red frame would give pixels of the accent's violet
  await page
    .getByLabel('Colour to match', { exact: true })
    .first()
    .fill('#f4f4f4');
  const field = page.getByLabel('Transparency in percent');
  await field.fill('100');
  await field.blur();
  await expect(page.getByTestId('see-estimate')).toBeVisible();
  await page.getByRole('button', { name: 'Stop' }).click();
  // the plate's front bar is in the accent colour too
  await page.getByRole('button', { name: 'Build plate' }).click();
  await atRest(page);
  const selected = await colours(page, await picture(page));
  await page.getByRole('button', { name: 'Close inspector' }).click();
  await page.mouse.move(1, 1);
  await expect(page.locator('.palette .row.active')).toHaveCount(0);
  await atRest(page);
  const plain = await colours(page, await picture(page));
  expect(plain.accent).toBe(0);
  expect(selected.accent).toBeGreaterThan(100);
  // a faded frame is pale grey: no brown is left of it
  expect(plain.brown).toBeGreaterThan(500);
  expect(selected.brown).toBeGreaterThan(plain.brown / 2);
  // and the same in the Model view
  await glass.click();
  await page.getByRole('button', { name: 'Model', exact: true }).click();
  await page.mouse.move(1, 1);
  await atRest(page);
  const ideal = await colours(page, await picture(page));
  expect(ideal.accent).toBeGreaterThan(100);
  expect(ideal.brown).toBeGreaterThan(plain.brown / 2);
});
