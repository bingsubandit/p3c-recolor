import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { deltaE00, linToLab, type RGB } from '../../src/lib/color';
import {
  ARMS,
  FLAT_LAYOUT as L,
  cellPatches,
  checkOrientation,
  flatPatches,
  narrowWindows,
  oppositePatches,
  normaliseFlat,
  patchFit,
  plateFit,
  readFlatWindows,
  scoreFlat,
  toPlate,
  type ArmName,
  type FlatPredictions,
} from '../../src/lib/calibration/tops/flatReadout';
import {
  armModel,
  type FlatPredictionFile,
} from '../../src/lib/calibration/tops/flatScore';
import {
  clickFlat,
  cornersPx,
  flatCamera,
  renderFlat,
  type FlatScene,
} from '../../src/lib/calibration/tops/flatSynth';
import { projectCam, rng } from '../../src/lib/calibration/tops/topsSynth';
import { project } from '../../src/lib/calibration/cardMeasure';
import { topColour } from '../../src/lib/calibration/tops/flatOptics';
import { flatUnder } from '../../src/lib/calibration/tops/flatReadout';
import type { WindowMeasure } from '../../src/lib/calibration/tops/topsReadout';
import { K_TRANSPORT_MM } from '../../src/lib/calibration/tops/topsGeometry';
import { cloneModelV2 } from '../../src/lib/lightmodel/v2/model';

import { drawingTurn, flatNumbering } from '../../src/lib/devFlat';

const ROOT = resolve(__dirname, '../../..');
const DIR = 'project/test-prints/s3b-flat-tops';
const file = JSON.parse(
  readFileSync(resolve(ROOT, DIR, 'predictions.json'), 'utf8'),
) as FlatPredictionFile;
const preds: FlatPredictions = file.arms;
const card = armModel(file.arms.card);
const tiles = (half: string) => L.tiles.filter((t) => t.half === half);
const mixed = [...tiles('R'), ...tiles('S')];

describe('flat print geometry', () => {
  it('the layout is a byte copy of the research layout', () => {
    const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
    expect(read('app/src/lib/calibration/tops/flatLayout.json')).toBe(
      read('project/research/s3b-flat-tops/layout.json'),
    );
  });
  it('windows: tile 3 mm from every edge, white 4 mm wide in the strip, black inset as the K pin', () => {
    const p = flatPatches();
    const count = (k: string) => p.filter((x) => x.kind === k).length;
    // 21 tiles and black lines; a row's strip window is shared by the two tiles beside it
    expect([count('tile'), count('black'), count('white')]).toEqual([
      21, 21, 16,
    ]);
    const size = (w: { u0: number; u1: number; v0: number; v1: number }) => [
      +(w.u1 - w.u0).toFixed(4),
      +(w.v1 - w.v0).toFixed(4),
    ];
    for (const x of p) {
      expect(size(x.window)).toEqual(
        x.kind === 'black' ? [+(2 - 2 * K_TRANSPORT_MM).toFixed(4), 4] : [4, 4],
      );
      expect(x.window.v0).toBeGreaterThanOrEqual(3 - 1e-9);
    }
    const t = p.find((x) => x.id === 'r1c1')!;
    expect([t.window.u0, t.window.v0]).toEqual([3, 3]);
    expect([t.face.u0, t.face.v0]).toEqual(toPlate(L, 15, 73));
    expect(p.find((x) => x.id === 'W1:r1')!.window.u0).toBe(3);
  });
  it('the orientation cells are the three free black cells', () => {
    expect(cellPatches().map((x) => x.id)).toEqual([
      'cell:r6c2',
      'cell:r6c3',
      'cell:r6c4',
    ]);
  });
  it('every patch corner is a projection of the plate', () => {
    const cam = flatCamera(L, { turn: 90 });
    const plate = plateFit(L, clickFlat(cam, rng(1), 0))!;
    for (const p of flatPatches()) {
      const f = patchFit(plate, p);
      const x = L.clicks[0][0] + p.face.u0,
        y = L.clicks[0][1] - p.face.v0;
      const want = projectCam(cam, [x, y, L.top]);
      for (const got of [f.mean[0], project(f.H, 0, 0)]) {
        expect(got.x).toBeCloseTo(want.x, 5);
        expect(got.y).toBeCloseTo(want.y, 5);
      }
    }
  });
});

const BASES = preds.card.bases;
const RAW_W = 0.7,
  RAW_K = 0.02;
const toRaw = (t: RGB): RGB =>
  t.map(
    (v, c) =>
      RAW_K +
      ((v - BASES.black[c]) / (BASES.white[c] - BASES.black[c])) *
        (RAW_W - RAW_K),
  ) as RGB;
const truth = (id: string) => preds.card.tiles.find((t) => t.id === id)!.top_ad;
const scene = (extra: Partial<FlatScene> = {}): FlatScene => {
  const m = new Map(L.tiles.map((t) => [t.id, toRaw(truth(t.id))]));
  return {
    tile: (id) => m.get(id)!,
    white: [RAW_W, RAW_W, RAW_W],
    black: [RAW_K, RAW_K, RAW_K],
    ...extra,
  };
};
const SIDE = 700;
function shoot(extra: Partial<FlatScene> = {}, turn = 0, start = 0) {
  const rnd = rng(3);
  const cam = flatCamera(L, { turn, width: SIDE, height: SIDE });
  const image = renderFlat(cam, scene(extra), rnd);
  return { cam, image, clicks: clickFlat(cam, rnd, 1, start) };
}
const read = (s: ReturnType<typeof shoot>) =>
  normaliseFlat(
    readFlatWindows({ id: 'p', image: s.image, clicks: s.clicks }),
    BASES,
  );

describe('flat print readout of synthetic plates', () => {
  it('reads every window and gives back the planted colour, also turned and under a light gradient', () => {
    for (const [turn, light] of [
      [0, undefined],
      [180, (fx: number) => 1.13 - 0.26 * fx],
      [90, undefined],
    ] as const) {
      const r = read(shoot({ light }, turn));
      expect(r.orientation.pass).toBe(true);
      expect(r.reshoot).toEqual({});
      expect(r.windows).toHaveLength(58);
      for (const t of L.tiles) {
        const lin = r.windows.find((w) => w.id === t.id)!.lin!;
        expect(deltaE00(linToLab(lin), linToLab(truth(t.id)))).toBeLessThan(
          light ? 1.5 : 0.5,
        );
      }
    }
  });
  it('a sheen spot on a tile fails its window (G4), and a bright black line fails only its own tile', () => {
    const s = shoot();
    const t = L.tiles[0];
    const centre = projectCam(s.cam, [t.x0 + 4, t.y0 + 4, L.top]);
    const spot = read({
      ...s,
      image: shoot({
        sheen: (fx, fy) =>
          Math.hypot(fx * SIDE - centre.x, fy * SIDE - centre.y) < 8 ? 0.2 : 0,
      }).image,
    });
    expect(spot.reshoot[t.id]).toMatch(/G4/);
    const b = t.black;
    const c = [
      projectCam(s.cam, [b.x0, b.y1, L.top]),
      projectCam(s.cam, [b.x1, b.y0, L.top]),
    ];
    const bright = read({
      ...s,
      image: shoot({
        sheen: (fx, fy) =>
          fx * SIDE >= c[0].x &&
          fx * SIDE <= c[1].x &&
          fy * SIDE >= c[0].y &&
          fy * SIDE <= c[1].y
            ? 0.2
            : 0,
      }).image,
    });
    expect(Object.keys(bright.reshoot)).toEqual([t.id]);
    expect(bright.reshoot[t.id]).toMatch(/references: black band/);
  });
  it('a clipped white strip fails the tiles beside it', () => {
    const r = read(shoot({ white: [1.05, 1.05, 1.05] }));
    for (const t of L.tiles) expect(r.reshoot[t.id]).toMatch(/white strip/);
  });
  it('a free cell that is not black fails the orientation check, and the photo gives no window', () => {
    const s = shoot({ black: [0.3, 0.3, 0.3] });
    const r = read(s);
    expect(r.orientation.pass).toBe(false);
    expect(r.windows.every((w) => !w.ok)).toBe(true);
    expect(r.reshoot.r1c1).toMatch(/wrong way round/);
  });
  it('accepts the print corner 1 as start and refuses the other three, in every pose', () => {
    for (const turn of [0, 180, 90])
      for (const start of [0, 1, 2, 3]) {
        const s = shoot({}, turn, start);
        expect([turn, start, checkOrientation(s.image, s.clicks).pass]).toEqual(
          [turn, start, start === 0],
        );
      }
  });
  it('a half turn is refused by the comparison, although every swapped cell passes the black test', () => {
    const s = shoot({}, 0, 2);
    const o = checkOrientation(s.image, s.clicks);
    expect(o.cells.every((c) => c.ok)).toBe(true);
    expect(o.darker).toBe(false);
    expect(o.pass).toBe(false);
  });
  it('the opposite places of the free cells are the half-turned ones', () => {
    const at = oppositePatches().map((p) => [p.face.u0, p.face.v0]);
    const tile = (id: string) => {
      const t = L.tiles.find((x) => x.id === id)!;
      return toPlate(L, t.x0, t.y1);
    };
    expect(at).toEqual(['r1c3', 'r1c2', 'r1c1'].map(tile));
  });
  it('a uniform sheen changes nothing: both groups get the same light', () => {
    const lit = shoot({ sheen: () => 0.03 });
    expect(checkOrientation(lit.image, lit.clicks).pass).toBe(true);
  });
  it('the first round gives the numbering from any corner going clockwise, none going the other way', () => {
    const s = shoot({}, 90);
    const tru = cornersPx(s.cam);
    for (const start of [0, 1, 2, 3]) {
      const four = [0, 1, 2, 3].map((i) => tru[(i + start) % 4]);
      expect(flatNumbering(s.image, four)).toBe((4 - start) % 4);
      expect(
        flatNumbering(
          s.image,
          [0, 1, 2, 3].map((i) => tru[(start + 4 - i) % 4]),
        ),
      ).toBeNull();
    }
    expect(drawingTurn(tru[0], tru[1])).toBe(
      drawingTurn(
        { x: 0, y: 0 },
        { x: tru[1].x - tru[0].x, y: tru[1].y - tru[0].y },
      ),
    );
    expect(
      [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
      ].map(([x, y]) => drawingTurn({ x: 0, y: 0 }, { x, y })),
    ).toEqual([0, 1, 2, 3]);
  });
  it('the geometry guard of a marking names no window when the rounds agree, and the narrow ones when not', () => {
    const s = shoot();
    expect(narrowWindows(s.clicks)).toEqual([]);
    const off = {
      first: s.clicks.first,
      repeat: s.clicks.repeat.map((p, i) =>
        i ? p : { x: p.x + 25, y: p.y },
      ) as typeof s.clicks.repeat,
    };
    expect(narrowWindows(off)).toContain('K:r1c1');
  });
});

// ---- scores ------------------------------------------------------------------------------------------------------

type Measures = Record<ArmName, Record<string, WindowMeasure>>;
function measured(lin: (a: ArmName, id: string) => RGB | undefined): Measures {
  return Object.fromEntries(
    ARMS.map((a) => [
      a,
      Object.fromEntries(
        L.tiles.map((t) => {
          const v = lin(a, t.id);
          return [
            t.id,
            {
              id: t.id,
              used: [],
              setAside: [],
              ok: !!v,
              ...(v ? { lin: v, lab: linToLab(v) } : {}),
            },
          ];
        }),
      ),
    ]),
  ) as unknown as Measures;
}
const pred = (a: ArmName, id: string) =>
  preds[a].tiles.find((t) => t.id === id)!;
const halfOf = (id: string) => L.tiles.find((t) => t.id === id)!.half;

describe('F1 to F3', () => {
  it('F1: the median error of the nine S tiles against the gate of 5, per arm', () => {
    const s = scoreFlat(
      measured((a, id) => pred(a, id).top_ad),
      preds,
      card,
    );
    expect(s.complete).toBe(true);
    for (const a of ARMS)
      expect(s.arms![a].f1).toEqual({ medianError: 0, pass: true });
    const far = scoreFlat(
      measured((a, id) =>
        halfOf(id) === 'S'
          ? (pred(a, id).top_ad.map((v) => v * 0.5) as RGB)
          : pred(a, id).top_ad,
      ),
      preds,
      card,
    );
    for (const a of ARMS) expect(far.arms![a].f1!.pass).toBe(false);
  });
  it('F2: AD only when the 10 degree entry is worse by the pooled detectable difference (1.90)', () => {
    const at = (w: number) =>
      scoreFlat(
        measured(
          (a, id) =>
            pred(a, id).top_ad.map(
              (v, c) => v * (1 - w) + pred(a, id).top_app[c] * w,
            ) as RGB,
        ),
        preds,
        card,
      );
    expect(at(0).pooledMDE).toBeCloseTo(1.904, 3);
    for (const a of ARMS) {
      expect(at(0).arms![a].f2!.winner).toBe('ad');
      expect(at(1).arms![a].f2!.winner).toBe('tenDeg');
      const half = at(0.5).arms![a].f2!;
      expect(half.winner).toBe(
        half.tenDeg - half.ad >= at(0).pooledMDE! ? 'ad' : 'tenDeg',
      );
      expect(half.tiedWithinMDE).toBe(
        Math.abs(half.tenDeg - half.ad) < at(0).pooledMDE!,
      );
    }
  });
  it('F2 is not scored where the two previews are closer than the detectable difference (stop rule)', () => {
    const close: FlatPredictions = {
      ...preds,
      card: {
        ...preds.card,
        tiles: preds.card.tiles.map((t) => ({ ...t, top_app: t.top_ad })),
      },
    };
    const s = scoreFlat(
      measured((a, id) => pred(a, id).top_ad),
      close,
      card,
    );
    expect(s.arms!.card.f2).toBeUndefined();
    expect(s.notScored).toEqual({ 'card/f2': ['stop rule'] });
  });
  it('F3 "no top print": median error of the 18 mixed tiles within the gate; the single filaments never count', () => {
    const s = scoreFlat(
      measured((a, id) =>
        halfOf(id) === 'solo' ? [0.5, 0.5, 0.5] : pred(a, id).top_ad,
      ),
      preds,
      card,
    );
    expect(s.f3!.verdict).toBe('no-top-print');
    expect(Object.keys(s.f3!.errors)).toHaveLength(18);
    expect(s.f3!.solved).toBeUndefined();
  });
  const under = flatUnder();
  const lower = cloneModelV2(card);
  for (const f of [0, 1, 2])
    lower.filaments[f].alb = lower.filaments[f].alb.map((v) => v * 0.85) as RGB;
  const shifted = (id: string) => {
    const r = L.tiles.find((t) => t.id === id)!.recipe;
    return topColour(
      lower,
      { comps: r.map(([s]) => s - 1), ratios: r.map(([, x]) => x) },
      L.thickness,
      under,
    );
  };
  it('F3 "C, M and Y tiles": they give back the albedo and the error on the other tiles goes away', () => {
    const s = scoreFlat(
      measured((_, id) => shifted(id)),
      preds,
      card,
    );
    expect(s.f3!.medianError).toBeGreaterThan(5);
    expect(s.f3!.solved!.medianError).toBeLessThan(0.1);
    expect(s.f3!.solved!.p).toBeLessThanOrEqual(0.05);
    expect(s.f3!.verdict).toBe('cmy-tiles');
  });
  it('F3 "not cured": the single filaments are right and the mixes are not', () => {
    const s = scoreFlat(
      measured((a, id) =>
        halfOf(id) === 'solo'
          ? pred(a, id).top_ad
          : (pred(a, id).top_ad.map((v) => v * 0.6) as RGB),
      ),
      preds,
      card,
    );
    expect(s.f3!.medianError).toBeGreaterThan(5);
    expect(s.f3!.verdict).toBe('not-cured');
  });
  it('with a tile missing nothing is computed until the reshoots are stopped', () => {
    const m = measured((a, id) =>
      id === 'r1c2' ? undefined : pred(a, id).top_ad,
    );
    expect(scoreFlat(m, preds, card)).toEqual({
      complete: false,
      missing: ['estimate/r1c2', 'card/r1c2'],
    });
  });
  it('after the stop each decision needs its own tiles, never fewer than all targets', () => {
    const lost = (
      ids: string[],
      lin = (a: ArmName, id: string) => pred(a, id).top_ad,
    ) =>
      scoreFlat(
        measured((a, id) => (ids.includes(id) ? undefined : lin(a, id))),
        preds,
        card,
        3,
        true,
      );
    // an S tile: F1 and F3 go, F2 stays
    const s = lost([tiles('S')[0].id]);
    expect(Object.keys(s.notScored!).sort()).toEqual([
      'card/f1',
      'card/f3',
      'estimate/f1',
    ]);
    expect(s.arms!.card.f2).toBeDefined();
    expect(s.f3).toBeUndefined();
    // an R tile: F1 stays
    const r = lost([tiles('R')[0].id]);
    expect(r.arms!.card.f1).toBeDefined();
    expect(r.arms!.card.f2).toBeUndefined();
    // a single filament: F3 is still decided while the error is within the gate
    const solo = tiles('solo')[0].id;
    expect(lost([solo]).f3!.verdict).toBe('no-top-print');
    const far = lost([solo], (_, id) => shifted(id));
    expect(far.f3).toBeUndefined();
    expect(far.notScored!['card/f3']).toEqual([solo]);
    expect(mixed).toHaveLength(18);
  });
  it('the substitute of section 1 is the R error minus the S error against the predicted wall', () => {
    const s = scoreFlat(
      measured((a, id) => pred(a, id).wall_of_R),
      preds,
      card,
    );
    for (const v of Object.values(s.arms!.card.wallSubstitute))
      expect(v).toBeCloseTo(0, 9);
    expect(Object.keys(s.arms!.card.wallSubstitute)).toHaveLength(9);
  });
});
