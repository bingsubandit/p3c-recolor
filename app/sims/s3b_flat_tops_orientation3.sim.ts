// Rehearsal of the orientation check of AMENDMENT3 against the old one (READOUT-FREEZE.md), on synthetic renders.
// Every tile with black is painted at black level (the case the old check fails on), the pure tiles and the mixes
// without black from the filaments' published colours; a sheen of +0.01 to +0.08 on the free cells, on row 1, on the
// pure tiles or on the places opposite to them; light gradients; weak pure tiles. Each render is marked from all four
// corners clockwise (the first is right) and anticlockwise.
//   cd app && REPEATS=12 npx vitest run -c sims/vitest.sims.config.ts sims/s3b_flat_tops_orientation3.sim.ts
import { expect, it } from 'vitest';
import { hexToLin, type RGB } from '../src/lib/color';
import { BUILTIN_SET } from '../src/lib/filaments';
import { checkFlatOrientation } from '../src/lib/calibration/tops/flatOrientation';
import {
  FLAT_LAYOUT as L,
  checkOrientation,
  orientationCells,
  type Rect,
} from '../src/lib/calibration/tops/flatReadout';
import {
  clickFlat,
  cornersPx,
  flatCamera,
  renderFlat,
} from '../src/lib/calibration/tops/flatSynth';
import { projectCam, rng } from '../src/lib/calibration/tops/topsSynth';
import type { Corners } from '../src/lib/calibration/cardMeasure';

const REPEATS = Number(process.env.REPEATS ?? 12);
const WHITE = 0.7,
  BLACK = 0.02;

/** painted colour of a tile; `strength` scales the colour above black */
const paint = (id: string, strength: number): RGB => {
  const t = L.tiles.find((x) => x.id === id)!;
  if (t.recipe.some(([s]) => s === 4)) return [BLACK, BLACK, BLACK];
  const sum = t.recipe.reduce(
    (acc, [s, r]) => {
      const c = hexToLin(BUILTIN_SET.filaments[s - 1].hex);
      return acc.map((v, i) => v + r * c[i]);
    },
    [0, 0, 0],
  );
  return sum.map((v) => BLACK + strength * v * (WHITE - BLACK)) as RGB;
};

type Quad = { x: number; y: number }[];
const inQuad = (q: Quad, x: number, y: number) =>
  q.every((a, i) => {
    const b = q[(i + 1) % q.length];
    return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= 0;
  });

const tile = (id: string) => L.tiles.find((t) => t.id === id)!;
const free = orientationCells(L);
const REGIONS: Record<string, Rect[]> = {
  'free cells': free,
  'row 1': L.tiles.filter((t) => t.row === 1),
  'pure tiles': L.tiles.filter((t) => t.half === 'solo'),
  'opposite places': ['r1c4', 'r2c2', 'r2c1'].map(tile),
};

interface Cond {
  name: string;
  region?: string;
  sheen?: number;
  gradient?: [number, number];
}
const conditions: Cond[] = [
  { name: 'even' },
  ...Object.keys(REGIONS).flatMap((region) =>
    [0.01, 0.02, 0.04, 0.08].map((sheen) => ({
      name: `sheen ${region} +${sheen}`,
      region,
      sheen,
    })),
  ),
  ...(
    [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as [number, number][]
  ).map((g) => ({ name: `26 % gradient ${g}`, gradient: g })),
];

it('orientation check, old against new', () => {
  const total = { right: 0, wrong: 0, old: [0, 0], new: [0, 0] };
  for (const strength of [1, 0.5, 0.25]) {
    console.log(`pure and mixed tiles at ${strength} of the published colour`);
    console.log(
      `condition | right refused of ${REPEATS}: old, new | wrong passed of ${7 * REPEATS}: old, new`,
    );
    for (const [n, c] of conditions.entries()) {
      const count = { old: [0, 0], new: [0, 0] };
      for (let rep = 0; rep < REPEATS; rep++) {
        const rnd = rng(7000 + 1000 * n + rep);
        const cam = flatCamera(L, {
          turn: 360 * rnd(),
          shift: [30 * (rnd() - 0.5), 30 * (rnd() - 0.5)],
          width: 900,
          height: 900,
        });
        // the whole plate stays in a square photo at any turn
        cam.f *= 0.75;
        const quads = (c.region ? REGIONS[c.region] : []).map((r) => {
          const q = [
            [r.x0, r.y0],
            [r.x1, r.y0],
            [r.x1, r.y1],
            [r.x0, r.y1],
          ].map(([x, y]) => projectCam(cam, [x, y, L.top]));
          // y down on screen: turned the other way round
          return q.reverse();
        });
        const image = renderFlat(
          cam,
          {
            tile: (id) => paint(id, strength),
            white: [WHITE, WHITE, WHITE],
            black: [BLACK, BLACK, BLACK],
            sheen: (fx, fy) =>
              quads.some(
                (q) =>
                  inQuad(q, fx * 900, fy * 900) ||
                  inQuad([...q].reverse(), fx * 900, fy * 900),
              )
                ? c.sheen!
                : 0,
            light: c.gradient
              ? (fx, fy) =>
                  1 +
                  0.26 *
                    ((fx - 0.5) * c.gradient![0] + (fy - 0.5) * c.gradient![1])
              : undefined,
          },
          rnd,
        );
        expect(cornersPx(cam).every((p) => p.x > 0 && p.y > 0)).toBe(true);
        const clicks = clickFlat(cam, rnd, 1);
        for (const mirrored of [false, true])
          for (let k = 0; k < 4; k++) {
            const order = (r: Corners) =>
              [0, 1, 2, 3].map(
                (i) => r[(k + (mirrored ? 4 - i : i)) % 4],
              ) as Corners;
            const marked = {
              first: order(clicks.first),
              repeat: order(clicks.repeat),
            };
            const right = !mirrored && k === 0;
            const results = {
              old: checkOrientation(image, marked).pass,
              new: checkFlatOrientation(image, marked).pass,
            };
            for (const key of ['old', 'new'] as const)
              if (results[key] !== right) count[key][right ? 0 : 1]++;
          }
      }
      total.right += REPEATS;
      total.wrong += 7 * REPEATS;
      for (const key of ['old', 'new'] as const)
        for (const i of [0, 1]) total[key][i] += count[key][i];
      console.log(
        `${c.name} | ${count.old[0]}, ${count.new[0]} | ${count.old[1]}, ${count.new[1]}`,
      );
    }
  }
  console.log(
    `all | right refused of ${total.right}: ${total.old[0]}, ${total.new[0]} | wrong passed of ${total.wrong}: ${total.old[1]}, ${total.new[1]}`,
  );
}, 3_600_000);
