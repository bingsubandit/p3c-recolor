// Rehearsal of the flat print's orientation check (READOUT-FREEZE.md, AMENDMENT1) on synthetic renders: the four start
// corners, clockwise and the other way round, under a uniform sheen, a soft sheen spot on the free cells and a 26 %
// light gradient along the plate, with 1 and 3 px click noise. The print is as drawn, half turned and a quarter turned.
// Counted: right markings refused (a retake) and wrong markings passed. No colour value is printed.
//   cd app && REPEATS=60 npx vitest run -c sims/vitest.sims.config.ts sims/s3b_flat_tops_orientation.sim.ts
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import type { RGB } from '../src/lib/color';
import {
  FLAT_LAYOUT as L,
  checkOrientation,
  narrowWindows,
  orientationCells,
} from '../src/lib/calibration/tops/flatReadout';
import {
  cornersPx,
  flatCamera,
  renderFlat,
  type FlatScene,
} from '../src/lib/calibration/tops/flatSynth';
import {
  projectCam,
  rng,
  type Cam,
} from '../src/lib/calibration/tops/topsSynth';
import type { Corners } from '../src/lib/calibration/cardMeasure';

const ROOT = resolve(__dirname, '../..');
const REPEATS = Number(process.env.REPEATS ?? 60);
const RAW_W = 0.7,
  RAW_K = 0.02,
  SIDE = 900;
const preds = JSON.parse(
  readFileSync(
    join(ROOT, 'project/test-prints/s3b-flat-tops/predictions.json'),
    'utf8',
  ),
) as {
  arms: Record<
    'estimate' | 'card',
    {
      bases: { white: RGB; black: RGB };
      tiles: { id: string; top_ad: RGB; top_app: RGB }[];
    }
  >;
};
/** raw tile colours of four planted truths: both previews of both arms */
const truths = (['card', 'estimate'] as const).flatMap((a) =>
  (['top_ad', 'top_app'] as const).map((key) => {
    const { white, black } = preds.arms[a].bases;
    return new Map(
      preds.arms[a].tiles.map((t) => [
        t.id,
        t[key].map(
          (v, c) =>
            RAW_K + ((v - black[c]) / (white[c] - black[c])) * (RAW_W - RAW_K),
        ) as RGB,
      ]),
    );
  }),
);

type Light = (cam: Cam) => Partial<FlatScene>;
/** light falling by 26 % along a plate direction, from the point `a` to the point `b` (plate mm) */
const gradient =
  (a: [number, number], b: [number, number]): Light =>
  (cam) => {
    const p = projectCam(cam, [...a, L.top]),
      q = projectCam(cam, [...b, L.top]);
    const d = { x: q.x - p.x, y: q.y - p.y };
    const n = d.x * d.x + d.y * d.y;
    return {
      light: (fx, fy) =>
        1.13 - (0.26 * ((fx * SIDE - p.x) * d.x + (fy * SIDE - p.y) * d.y)) / n,
    };
  };
/** a soft spot centred on the free cells, `peak` added at its centre, 10 mm (1 sigma) wide */
const spot =
  (peak: number): Light =>
  (cam) => {
    const cells = orientationCells(L);
    const c = projectCam(cam, [
      (cells[0].x0 + cells[2].x1) / 2,
      (cells[0].y0 + cells[0].y1) / 2,
      L.top,
    ]);
    const o = projectCam(cam, [0, 0, L.top]),
      x = projectCam(cam, [10, 0, L.top]);
    const s = Math.hypot(x.x - o.x, x.y - o.y);
    return {
      sheen: (fx, fy) =>
        peak *
        Math.exp(
          -((fx * SIDE - c.x) ** 2 + (fy * SIDE - c.y) ** 2) / (2 * s * s),
        ),
    };
  };
const [W, H] = L.size;
const lights: Record<string, Light> = {
  none: () => ({}),
  'uniform sheen +0.03': () => ({ sheen: () => 0.03 }),
  'uniform sheen +0.1': () => ({ sheen: () => 0.1 }),
  'spot on the free cells +0.01': spot(0.01),
  'spot on the free cells +0.03': spot(0.03),
  'spot on the free cells +0.08': spot(0.08),
  'gradient, brighter at the free cells': gradient([W / 2, 0], [W / 2, H]),
  'gradient, darker at the free cells': gradient([W / 2, H], [W / 2, 0]),
  'gradient, brighter at the left': gradient([0, H / 2], [W, H / 2]),
  'gradient, brighter at the right': gradient([W, H / 2], [0, H / 2]),
};

it.each(Object.keys(lights))(
  '%s',
  (name) => {
    const out: Record<string, string> = {};
    for (const sigma of [1, 3]) {
      let right = 0,
        refused = 0,
        wrong = 0,
        passed = 0;
      const which: Record<string, number> = {};
      for (let rep = 0; rep < REPEATS; rep++) {
        const rnd = rng(10_000 * (Object.keys(lights).indexOf(name) + 1) + rep);
        const tiles = truths[rep % truths.length];
        const cam = flatCamera(L, {
          turn: [0, 180, 90][rep % 3],
          shift: [(rnd() - 0.5) * 30, (rnd() - 0.5) * 30],
          width: SIDE,
          height: SIDE,
        });
        const image = renderFlat(
          cam,
          {
            tile: (id) => tiles.get(id)!,
            white: [RAW_W, RAW_W, RAW_W],
            black: [RAW_K, RAW_K, RAW_K],
            ...lights[name](cam),
          },
          rnd,
        );
        const tru = cornersPx(cam);
        const g = () =>
          sigma *
          Math.sqrt(-2 * Math.log(Math.max(1e-12, rnd()))) *
          Math.cos(2 * Math.PI * rnd());
        for (const way of [1, -1])
          for (let start = 0; start < 4; start++) {
            const round = () =>
              [0, 1, 2, 3].map((i) => {
                const p = tru[(start + way * i + 8) % 4];
                return { x: p.x + g(), y: p.y + g() };
              }) as Corners;
            const pass = checkOrientation(image, {
              first: round(),
              repeat: round(),
            }).pass;
            if (way === 1 && start === 0) {
              right++;
              if (!pass) refused++;
            } else {
              wrong++;
              if (pass) {
                passed++;
                const k = `${way === 1 ? 'clockwise' : 'anticlockwise'} from ${start + 1}`;
                which[k] = (which[k] ?? 0) + 1;
              }
            }
          }
      }
      out[
        `${sigma} px`
      ] = `right refused ${refused}/${right}, wrong passed ${passed}/${wrong}${passed ? ` ${JSON.stringify(which)}` : ''}`;
    }
    console.log(JSON.stringify({ light: name, ...out }));
    expect(Object.keys(out)).toHaveLength(2);
  },
  3_600_000,
);

// How often the marking page would say "Mark this photo again" (geometry only, no render), at the 2400 px the marking
// page and the scorer both decode to, the plate filling about three quarters of the short side; each round has its own
// click noise.
it('geometry guard', () => {
  const size = { width: 2400, height: 1800 };
  for (const sigma of [1, 3, 6, 10]) {
    const rnd = rng(2400 + sigma);
    let again = 0;
    for (let rep = 0; rep < 200; rep++) {
      const tru = cornersPx(
        flatCamera(L, {
          turn: [0, 180, 90][rep % 3],
          shift: [(rnd() - 0.5) * 30, (rnd() - 0.5) * 30],
          ...size,
        }),
      );
      const g = () =>
        sigma *
        Math.sqrt(-2 * Math.log(Math.max(1e-12, rnd()))) *
        Math.cos(2 * Math.PI * rnd());
      const round = () =>
        tru.map((p) => ({ x: p.x + g(), y: p.y + g() })) as Corners;
      if (narrowWindows({ first: round(), repeat: round() }).length) again++;
    }
    console.log(
      JSON.stringify({
        light: 'geometry',
        'click noise px': sigma,
        'asked to mark again': `${again}/200`,
      }),
    );
  }
});
