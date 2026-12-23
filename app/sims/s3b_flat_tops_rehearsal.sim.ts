// Rehearsal of the flat top print's readout and runner on synthetic renders (flatSynth.ts), before any photo exists.
// Planted worlds: every outcome of F2 and F3, a plate marked from a wrong start corner (all three), sheens, and a light
// gradient over photos that include the half turn. Per repeat: three photos (the print as drawn, turned half way, turned
// a quarter) with their own camera offset and light gain, pixel noise and two rounds of clicks with Gaussian noise.
// One world also runs end to end through the runner in scratch mode. No real photo or click file is involved.
// Outcomes are counted over REPEATS; no colour value is printed.
//   cd app && REPEATS=40 npx vitest run -c sims/vitest.sims.config.ts sims/s3b_flat_tops_rehearsal.sim.ts
// ONLY=0,3 runs some worlds (by position); CLICK_SIGMA sets the click noise (px); PHOTO_PX the photo's side.
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import type { RGB } from '../src/lib/color';
import {
  ARMS,
  FLAT_LAYOUT as L,
  FLAT_PLATE_NAME,
  FLAT_SLOT,
  combineFlat,
  flatClickWorlds,
  flatUnder,
  normaliseFlat,
  readFlatWindows,
  scoreFlat,
  type ArmName,
  type FlatReading,
  type FlatScores,
} from '../src/lib/calibration/tops/flatReadout';
import { topColour } from '../src/lib/calibration/tops/flatOptics';
import {
  FLAT_MANIFEST_SCHEMA,
  armModel,
  runFlatScore,
  type FlatPredictionFile,
} from '../src/lib/calibration/tops/flatScore';
import {
  clickFlat,
  flatCamera,
  renderFlat,
  type FlatScene,
} from '../src/lib/calibration/tops/flatSynth';
import { encodeLinF32, sha256 } from '../src/lib/calibration/tops/topsScore';
import { rng } from '../src/lib/calibration/tops/topsSynth';
import { cloneModelV2 } from '../src/lib/lightmodel/v2/model';
import { buildClicksFile } from '../src/lib/calibration/v3/clicks';

const ROOT = resolve(__dirname, '../..');
const REPEATS = Number(process.env.REPEATS ?? 40);
const CLICK_SIGMA = Number(process.env.CLICK_SIGMA ?? 1);
/** side of the square synthetic photo; the plate is 0.82 of it */
const PHOTO_PX = Number(process.env.PHOTO_PX ?? 900);
/** raw linear levels of the white strips and the black in the synthetic photos */
const RAW_W = 0.7,
  RAW_K = 0.02;
/** turns of photos 1 to 3 (pre-registration section 4) */
const TURNS = [0, 180, 90];

const preds = JSON.parse(
  readFileSync(
    join(ROOT, 'project/test-prints/s3b-flat-tops/predictions.json'),
    'utf8',
  ),
) as FlatPredictionFile;
const cardModel = armModel(preds.arms.card);
const tileOf = (a: ArmName, id: string) =>
  preds.arms[a].tiles.find((t) => t.id === id)!;
const raw = (a: ArmName, t: RGB): RGB => {
  const { white, black } = preds.arms[a].bases;
  return t.map(
    (v, c) =>
      RAW_K + ((v - black[c]) / (white[c] - black[c])) * (RAW_W - RAW_K),
  ) as RGB;
};

interface World {
  /** which arm's model scale the truth is given on */
  arm: ArmName;
  truth: (id: string) => RGB;
  /** added to the scene of photo `k` */
  scene?: (k: number) => Partial<FlatScene>;
  /** the click order starts at this corner of the print (0 = corner 1) */
  start?: number;
}
const ad =
  (a: ArmName) =>
  (id: string) =>
    tileOf(a, id).top_ad;
const app =
  (a: ArmName) =>
  (id: string) =>
    tileOf(a, id).top_app;
const tile = (id: string) => L.tiles.find((t) => t.id === id)!;

// F3, curable: the card model with the albedo of C, M and Y lowered by one factor: what the single-filament tiles solve
const off = cloneModelV2(cardModel);
for (const f of [0, 1, 2])
  off.filaments[f].alb = off.filaments[f].alb.map((a) => a * 0.85) as RGB;
const curable = (id: string) =>
  topColour(
    off,
    {
      comps: tile(id).recipe.map(([s]) => s - 1),
      ratios: tile(id).recipe.map(([, r]) => r),
    },
    L.thickness,
    flatUnder(),
  );
// F3, not curable: the single filaments are as predicted, every mixed tile is darker
const incurable = (id: string) =>
  tile(id).half === 'solo'
    ? tileOf('card', id).top_ad
    : (tileOf('card', id).top_ad.map((v) => v * 0.6) as RGB);

// light falls by 26 % from left to right of the photo (the largest gradient seen along a row, standing-rules.md)
const gradient = (): Partial<FlatScene> => ({
  light: (fx) => 1.13 - 0.26 * fx,
});

const worlds: Record<string, World> = {
  'card: AD is true': { arm: 'card', truth: ad('card') },
  'card: 10 degree entry is true': { arm: 'card', truth: app('card') },
  'estimate: AD is true': { arm: 'estimate', truth: ad('estimate') },
  'estimate: 10 degree entry is true': {
    arm: 'estimate',
    truth: app('estimate'),
  },
  'card: between the two previews': {
    arm: 'card',
    truth: (id) =>
      ad('card')(id).map((v, c) => (v + app('card')(id)[c]) / 2) as RGB,
  },
  'F3 CMY tiles cure': { arm: 'card', truth: curable },
  'F3 not cured': { arm: 'card', truth: incurable },
  'wrong start corner, next (90)': { arm: 'card', truth: ad('card'), start: 1 },
  'wrong start corner, opposite (180)': {
    arm: 'card',
    truth: ad('card'),
    start: 2,
  },
  'wrong start corner, previous (270)': {
    arm: 'card',
    truth: ad('card'),
    start: 3,
  },
  'sheen: photo 2 uniformly +0.03': {
    arm: 'card',
    truth: ad('card'),
    scene: (k) => (k === 1 ? { sheen: () => 0.03 } : {}),
  },
  'sheen: soft spot on photo 2': {
    arm: 'card',
    truth: ad('card'),
    scene: (k) =>
      k === 1
        ? {
            sheen: (fx, fy) =>
              0.08 * Math.exp(-((fx - 0.4) ** 2 + (fy - 0.4) ** 2) / 0.02),
          }
        : {},
  },
  'gradient 26 %, half turn': {
    arm: 'card',
    truth: ad('card'),
    scene: gradient,
  },
};

const painted = new Map<World, Map<string, RGB>>();
/** the raw colours of a world's tiles, computed once (the renderer asks per pixel) */
function tilesOf(w: World) {
  let m = painted.get(w);
  if (!m) {
    m = new Map(L.tiles.map((t) => [t.id, raw(w.arm, w.truth(t.id))]));
    painted.set(w, m);
  }
  return m;
}
const sceneOf = (w: World, k: number): FlatScene => ({
  tile: (id) => tilesOf(w).get(id)!,
  white: [RAW_W, RAW_W, RAW_W],
  black: [RAW_K, RAW_K, RAW_K],
  ...w.scene?.(k),
});

function photos(w: World, seed: number) {
  const rnd = rng(seed);
  return TURNS.map((turn, k) => {
    const cam = flatCamera(L, {
      width: PHOTO_PX,
      height: PHOTO_PX,
      turn,
      shift: [(rnd() - 0.5) * 30, (rnd() - 0.5) * 30],
    });
    const scene = sceneOf(w, k);
    const gain = 0.9 + 0.1 * k;
    const image = renderFlat(
      cam,
      { ...scene, light: (x, y) => gain * (scene.light?.(x, y) ?? 1) },
      rnd,
    );
    return {
      cam,
      image,
      clicks: clickFlat(cam, rnd, CLICK_SIGMA, w.start),
    };
  });
}

const count = (into: Record<string, number>, key: string) =>
  (into[key] = (into[key] ?? 0) + 1);
const median = (x: number[]) => {
  const s = [...x].sort((a, b) => a - b);
  return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN;
};

const only = process.env.ONLY?.split(',').map(Number);
const names = Object.keys(worlds).filter((_, i) => !only || only.includes(i));

it.each(names)(
  '%s',
  (name) => {
    const w = worlds[name];
    const orientation: Record<string, number> = {};
    const outcome: Record<string, number> = {};
    const refused: Record<string, number> = {};
    const errors: Record<string, number[]> = {};
    for (let rep = 0; rep < REPEATS; rep++) {
      const shots = photos(
        w,
        1000 * (Object.keys(worlds).indexOf(name) + 1) + rep,
      );
      const readings = {} as Record<ArmName, FlatReading[]>;
      const reads = shots.map((s, k) =>
        readFlatWindows({ id: `p${k}`, image: s.image, clicks: s.clicks }),
      );
      for (const a of ARMS)
        readings[a] = reads.map((r) => normaliseFlat(r, preds.arms[a].bases));
      for (const r of readings.card) {
        count(orientation, r.orientation.pass ? 'pass' : 'fail');
        for (const x of r.windows)
          if (!x.ok) count(refused, x.reasons[0].split(' (')[0]);
      }
      const measures = {
        estimate: combineFlat(readings.estimate),
        card: combineFlat(readings.card),
      };
      let s: FlatScores = scoreFlat(measures, preds.arms, cardModel);
      count(outcome, s.complete ? 'complete' : 'incomplete (reshoot)');
      if (!s.complete) {
        s = scoreFlat(measures, preds.arms, cardModel, 3, true);
        count(
          outcome,
          `if stopped: not scored ${Object.keys(s.notScored ?? {}).join(' ')}`,
        );
      }
      for (const a of ARMS) {
        const r = s.arms?.[a];
        if (r?.f1) {
          count(outcome, `${a} F1 ${r.f1.pass ? 'pass' : 'fail'}`);
          (errors[`${a} F1 median error`] ??= []).push(r.f1.medianError);
        }
        if (r?.f2) count(outcome, `${a} F2 ${r.f2.winner}`);
      }
      if (s.f3) {
        count(outcome, `F3 ${s.f3.verdict}`);
        (errors['F3 median error'] ??= []).push(s.f3.medianError);
        if (s.f3.solved)
          (errors['F3 median error after the solve'] ??= []).push(
            s.f3.solved.medianError,
          );
      }
    }
    console.log(
      JSON.stringify({
        world: name,
        repeats: REPEATS,
        clickSigma: CLICK_SIGMA,
        photoPx: PHOTO_PX,
        orientationPerPhoto: orientation,
        refusedWindows: refused,
        outcome: Object.fromEntries(Object.entries(outcome).sort()),
        medianOfRepeats: Object.fromEntries(
          Object.entries(errors).map(([k, v]) => [k, +median(v).toFixed(2)]),
        ),
      }),
    );
    expect(orientation.pass ?? orientation.fail).toBeGreaterThan(0);
  },
  3_600_000,
);

it.skipIf(!!only)(
  'the runner, scratch mode: files in, scores out, real mode refused',
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'flat-rehearsal-'));
    const shots = photos(worlds['card: AD is true'], 7);
    mkdirSync(dir, { recursive: true });
    const captures = shots.map((s, k) => {
      const bytes = encodeLinF32(s.image);
      const photo = `p${k}.linf32`;
      writeFileSync(join(dir, photo), bytes);
      const pts = [...s.clicks.first, ...s.clicks.repeat].map((p) => ({
        raw: p,
        pt: p,
        status: 'manual' as const,
      }));
      const file = buildClicksFile({
        appVersion: 'rehearsal',
        plate: FLAT_PLATE_NAME,
        slot: {
          key: FLAT_SLOT,
          pieceId: FLAT_SLOT,
          piece: 1,
          view: 'T',
        },
        image: {
          name: photo,
          sha256: sha256(bytes),
          width: s.image.width,
          height: s.image.height,
        },
        targets: flatClickWorlds(),
        points: pts,
        checkWorlds: [],
        checks: [],
        camera: null,
        exclusions: [],
        overlayConfirmed: true,
      });
      writeFileSync(join(dir, `p${k}.clicks.json`), JSON.stringify(file));
      return { photo, clicks: `p${k}.clicks.json` };
    });
    const manifestFile = join(dir, 'manifest.json');
    writeFileSync(
      manifestFile,
      JSON.stringify({
        schema: FLAT_MANIFEST_SCHEMA,
        rehearsal: true,
        captures,
      }),
    );
    const scratchOut = join(dir, 'out');
    const r = runFlatScore({ repoRoot: ROOT, manifestFile, scratchOut });
    const text = readFileSync(r.resultFile, 'utf8');
    expect(text).not.toMatch(/"(lab|lin|rgb|raw)"/i);
    expect(r.complete).toBe(true);
    console.log(
      JSON.stringify({
        runner: 'scratch',
        complete: r.complete,
        f2: ARMS.map((a) => r.scores.arms![a].f2!.winner),
        f3: r.scores.f3!.verdict,
      }),
    );
    expect(() =>
      runFlatScore({ repoRoot: ROOT, manifestFile, scratchOut }),
    ).toThrow(/done once/);
    expect(() => runFlatScore({ repoRoot: ROOT, manifestFile })).toThrow(
      /REHEARSAL/,
    );
    rmSync(dir, { recursive: true, force: true });
  },
  3_600_000,
);
