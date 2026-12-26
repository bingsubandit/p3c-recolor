import { beforeAll, describe, expect, it } from 'vitest';
// the card arms are of the old built-in spools: their shipped table
import generic from '../../../public/legacy/table.json';
import {
  CARD_STRATA,
  card,
  cardJson,
  readingsFromMeasured,
} from '../../../tests/helpers/cardScoring';
import {
  BUILTIN_SET,
  ESTIMATE_SLOPE_PHOTONS,
  buildSetTable,
  modelFromSet,
} from '../filaments';
import { bakeSnapshot } from '../lightmodel/bakeCore';
import { CONVENTIONS } from '../lightmodel/material';
import { isUnsupported, predict as predictApi } from '../lightmodel/predictApi';
import { calibrationInputs } from '../calibration/inputs';
import { PREBAKED_PHOTONS } from '../genericOptics';
import {
  defaultTable,
  getLayerHeightMm,
  getRoofWeight,
  getSublayerMixing,
  table,
  predictedLin,
  setLabDeltaHook,
  setPrintProcess,
  setRoofWeight,
  setTable,
  type Table,
} from '../optimizer';
import { CALIBRATED_REFERENCE_PHOTONS } from './photons';
import {
  LOWER_BOUND_PHOTONS,
  REFERENCE_PHOTONS,
  REFERENCE_WORKERS,
  assertSetMatchesPiece,
  calibratedStart,
  estimateArm,
  estimateTable,
  predictPiece,
  quickArm,
  resetOptimizerState,
  runArms,
  specsOf,
  strataContextFor,
  tableArm,
  type ArmRun,
} from './arms';
import { buildManifest, validateManifest } from './report';
import { sha256Hex } from './registrationCache';
import { FrozenHashError, type PredictionSet } from './score';
import { buildTargets, canonicalJson } from './targets';

// Targets and mask of the card from the committed readings (development data: the card is opened and its cells are
// fit data for the calibrated route). They stand in for the frozen step-4 files, which need photo downloads.
const built = buildTargets(
  card,
  readingsFromMeasured(cardJson('intake/measured-dll.json')),
);
const files = new Map<string, string>([
  ['frozen/targets.json', built.targetsJson],
  ['frozen/mask.json', built.maskJson],
]);
const log: string[] = [];
const io = {
  read: (p: string) => {
    log.push(`read ${p}`);
    const t = files.get(p);
    if (t === undefined) throw new Error(`no such file ${p}`);
    return t;
  },
  write: (p: string, t: string) => {
    log.push(`write ${p}`);
    files.set(p, t);
  },
};
const frozen = {
  targets: { path: 'frozen/targets.json', sha256: built.targetsSha256 },
  mask: { path: 'frozen/mask.json', sha256: built.maskSha256 },
};
const run = (arms: Parameters<typeof runArms>[0]['arms']) =>
  runArms({
    piece: card,
    arms,
    frozen,
    strata: CARD_STRATA,
    outDir: 'out',
    io,
  });

const lookup = (c: number[], r: number[]) => {
  const e = generic.recipes.find(
    (x) =>
      x.c.join() === c.join() &&
      x.r.map((v) => v.toFixed(4)).join() === r.map((v) => v.toFixed(4)).join(),
  );
  if (!e) throw new Error(`generic_table.json has no ${c}@${r}`);
  expect(generic.angles_deg[0]).toBe(90);
  return e.lin[0];
};

describe('the D2 photon reference', () => {
  // S1 (L8): the estimate arm's reference is the shipped slope photons; the calibrated route keeps defaultPhotons(3)
  it('the estimate reference is the shipped slope photons (4000); the calibrated reference is the fixed CALIBRATED_PHOTONS (3700, S8); the lower bound is 2000', () => {
    expect(REFERENCE_WORKERS).toBe(3);
    expect(REFERENCE_PHOTONS).toBe(ESTIMATE_SLOPE_PHOTONS);
    expect(REFERENCE_PHOTONS).toBe(4000);
    expect(CALIBRATED_REFERENCE_PHOTONS).toBe(3700);
    expect(LOWER_BOUND_PHOTONS).toBe(2000);
  });
});

describe('the set is the card set', () => {
  it('the built-in set carries the hexes of the card materials; another set is refused', () => {
    assertSetMatchesPiece(BUILTIN_SET, card);
    const other = structuredClone(BUILTIN_SET);
    other.filaments[0].hex = '#123456';
    expect(() => assertSetMatchesPiece(other, card)).toThrow(/slot 1/);
  });
  it('strata metadata come from the set: slot 4 dark, all PLA, 0.12 minimum fraction at 0.2 mm', () => {
    expect(strataContextFor(BUILTIN_SET, 0.2)).toEqual(CARD_STRATA);
  });
  it('the card recipes are 16 cells plus the K and W strips: 18 distinct bake specs', () => {
    // cells 1 and 9 are single filaments (M, C) and the strips repeat K and W
    expect(specsOf(card)).toHaveLength(16 + 2);
  });
});

describe('optimizer global state is reset between arms (R3)', () => {
  const dirty = () => {
    setTable({
      ...defaultTable,
      version: 'dirty',
      roles: { dark: [2], white: 1 },
    });
    setPrintProcess(0.12, false);
    setRoofWeight(1);
    setLabDeltaHook(() => [10, 0, 0]);
  };
  const cellOf = (set: PredictionSet, id: string) =>
    set.regions.find((r) => r.regionId === id)!.cell;
  beforeAll(() => resetOptimizerState());
  it('the pollution changes predictions, so the reset test has teeth', () => {
    resetOptimizerState();
    const clean = predictedLin({ slots: [2], ratios: [1] }, 90);
    dirty();
    expect(predictedLin({ slots: [2], ratios: [1] }, 90)).not.toEqual(clean);
    resetOptimizerState();
    expect(predictedLin({ slots: [2], ratios: [1] }, 90)).toEqual(clean);
  });
  it('resetOptimizerState restores table, process, roof weight and hook', () => {
    dirty();
    resetOptimizerState();
    expect(table).toBe(generic);
    expect(getLayerHeightMm()).toBe(0.2);
    expect(getSublayerMixing()).toBe(true);
    expect(getRoofWeight()).toBe(0);
    expect(predictedLin({ slots: [2], ratios: [1] }, 90)).toEqual(
      lookup([2], [1]),
    );
  });
  it('arms run after a polluted state or after each other give the same predictions as a clean run alone', async () => {
    const other: Table = {
      ...defaultTable,
      version: 'other',
      recipes: defaultTable.recipes.map((r) => ({
        ...r,
        lin: r.lin.map((l) => l.map((v) => v * 0.5)),
      })),
    };
    resetOptimizerState();
    const alone = await run([quickArm(BUILTIN_SET)]);
    dirty();
    const seq = await run([
      tableArm('other', 'half brightness', other),
      quickArm(BUILTIN_SET),
    ]);
    const get = (r: ArmRun) =>
      JSON.parse(files.get(r.predictionsPath)!) as PredictionSet;
    expect(get(seq[1])).toEqual(get(alone[0]));
    expect(seq[1].predictionsSha256).toBe(alone[0].predictionsSha256);
    // the first arm used its own table (half brightness), not the polluted one
    expect(cellOf(get(seq[0]), 'cell1')![0]).toBeCloseTo(
      predictedLinOf(other, [2]),
      12,
    );
    // the state is the app default after the run, not the polluted one
    expect(table).toBe(generic);
    expect(getLayerHeightMm()).toBe(0.2);
    expect(getRoofWeight()).toBe(0);
  });
});

function predictedLinOf(t: Table, c: number[]): number {
  return t.recipes.find((r) => r.c.join() === c.join() && r.r[0] === 1)!
    .lin[0][0];
}

describe('estimate arm and comparators on the Dec 13 card (development data)', () => {
  let runs: ArmRun[] = [];
  beforeAll(async () => {
    log.length = 0;
    resetOptimizerState();
    runs = await run([
      estimateArm(BUILTIN_SET, card, {
        id: 'estimate-4000',
        photons: PREBAKED_PHOTONS,
      }),
      estimateArm(BUILTIN_SET, card),
      estimateArm(BUILTIN_SET, card, {
        id: 'estimate-2000',
        photons: LOWER_BOUND_PHOTONS,
      }),
      quickArm(BUILTIN_SET),
    ]);
  }, 600_000);
  const pred = (id: string) =>
    JSON.parse(
      files.get(runs.find((r) => r.def.id === id)!.predictionsPath)!,
    ) as PredictionSet;

  it('at the shipped budget the estimate equals the generic_table.json lookups of the 16 recipes and the K and W strips', () => {
    const p = pred('estimate-4000');
    expect(p.regions).toHaveLength(16);
    let n = 0;
    for (const r of card.regions!.filter((x) => x.kind === 'cell')) {
      const e = p.regions.find((x) => x.regionId === r.regionId)!;
      expect(e.cell).toEqual(
        lookup(r.recipeIntended.comps, r.recipeIntended.ratios),
      );
      expect(e.refK).toEqual(lookup([4], [1]));
      expect(e.refW).toEqual(lookup([5], [1]));
      n++;
    }
    expect(n).toBe(16);
    expect(runs.find((r) => r.def.id === 'estimate-4000')!.def.seed).toBe(7);
  });
  it('the reference budget and the lower bound give the same 90 degree numbers as the shipped one (S1, L8: the budget moves only the v1 slope columns)', () => {
    const a = pred('estimate-4000').regions[3].cell;
    expect(pred('estimate').regions[3].cell).toEqual(a);
    expect(pred('estimate-2000').regions[3].cell).toEqual(a);
  });
  it('each prediction set was written and hashed before the scorer read it', () => {
    for (const r of runs) {
      expect(sha256Hex(files.get(r.predictionsPath)!)).toBe(
        r.predictionsSha256,
      );
      expect(r.score.hashes.predictions).toBe(r.predictionsSha256);
      const w = log.indexOf(`write ${r.predictionsPath}`);
      const rd = log.indexOf(`read ${r.predictionsPath}`);
      expect(w).toBeGreaterThanOrEqual(0);
      expect(rd).toBeGreaterThan(w);
    }
  });
  it('a prediction file changed after it was hashed is refused by the scorer', async () => {
    const tampered = {
      ...io,
      read: (p: string) =>
        p.startsWith('out/') ? io.read(p).replace('0.', '0.1') : io.read(p),
    };
    await expect(
      runArms({
        piece: card,
        arms: [quickArm(BUILTIN_SET)],
        frozen,
        strata: CARD_STRATA,
        outDir: 'out',
        io: tampered,
      }),
    ).rejects.toThrow(FrozenHashError);
  });
  it('the manifest lists prediction hash, route, photons and workers and validates against the schema', () => {
    const m = buildManifest({
      mode: 'test',
      commit: null,
      pieces: [
        {
          piece: card,
          targets: built.targets,
          targetsSha256: built.targetsSha256,
          maskSha256: built.maskSha256,
        },
      ],
      arms: runs.map((r) => ({
        score: r.score,
        predictionsPath: r.predictionsPath,
        predictionsSha256: r.predictionsSha256,
        buildMs: r.buildMs,
        predict: r.predict,
      })),
    });
    expect(validateManifest(m)).toEqual([]);
    const a = (id: string) => m.arms.find((x) => x.arm === id)!;
    expect(a('estimate')).toMatchObject({
      photons: 4000,
      workers: 3,
      seed: 7,
      referencePhotons: true,
      predictionsSha256: runs.find((r) => r.def.id === 'estimate')!
        .predictionsSha256,
      honesty: 'development (opened data, never validation)',
    });
    expect(a('estimate').route).toMatch(/buildSetTable/);
    // 1A M5: the manifest records the predict route, the snapshot hash and the photon knob each arm used
    const snapId = bakeSnapshot(modelFromSet(BUILTIN_SET, { seed: 7 })).id;
    expect(a('estimate').predict).toMatchObject({
      api: 'predict-v1',
      snapshotId: snapId,
      correctionVersion: 'none',
      routes: [
        { angles: [60, 30, 10], route: 'v1-mc', photons: 4000 },
        {
          angles: [90],
          route: 'engine-kernel',
          photons: null,
          targetSdDE00: 1.1,
        },
      ],
    });
    // the inversion is planned to the noise target, not to the budget: the snapshot does not depend on it (S1, L8)
    expect(a('estimate-2000').predict.snapshotId).toBe(snapId);
    expect(a('estimate-2000').predict.routes[0].photons).toBe(2000);
    expect(a('E0').predict).toMatchObject({ api: null, snapshotId: null });
    expect(a('estimate-2000')).toMatchObject({
      photons: 2000,
      referencePhotons: false,
    });
    expect(a('E0')).toMatchObject({
      photons: null,
      workers: null,
      referencePhotons: null,
    });
    expect(m.photons).toEqual({
      workers: 3,
      reference: 4000,
      lowerBound: 2000,
    });
    // development figures of the estimate arm, for the step report (not validation)
    for (const id of ['estimate', 'estimate-2000', 'estimate-4000', 'E0']) {
      const all = a(id).conventions.primary.strata.find(
        (s) => s.stratum === 'all',
      )!;
      const dark = a(id).conventions.primary.strata.find(
        (s) => s.stratum === 'dark',
      )!;
      console.log(
        `DEV ${id}: all n=${all.n} median ${all.median!.toFixed(2)} p90 ${all.p90!.toFixed(2)} worst ${all.worst!.dE00.toFixed(2)}; dark n=${dark.n} median ${dark.median!.toFixed(2)}; sensitivity all median ${a(id).conventions.sensitivity.strata.find((s) => s.stratum === 'all')!.median!.toFixed(2)}`,
      );
    }
  });
});

describe('the estimate table is the predict route its record names', () => {
  it('a baked entry equals predict() with the recorded route, snapshot and photons', async () => {
    const spec = { comps: [0, 3], ratios: [0.6, 0.4] };
    const t = await estimateTable(BUILTIN_SET, { photons: 600, specs: [spec] });
    const rec = t.prediction!.predict!;
    const snap = bakeSnapshot(modelFromSet(BUILTIN_SET, { seed: 7 }));
    expect(rec.snapshotId).toBe(snap.id);
    const r5 = (v: number) => Math.round(v * 1e5) / 1e5;
    t.angles_deg.forEach((angle, i) => {
      const route = rec.routes.find((x) => x.angles.includes(angle))!;
      const out = predictApi({
        materials: snap,
        recipe: { ...spec, order: 'slot-ascending-bottom' },
        geometry: {
          surface: 'wall',
          angleDeg: angle,
          process: {
            version: snap.process.version,
            layerMm: snap.process.layerMm,
            depthMm: snap.process.depthMm,
          },
        },
        boundary: { backing: 'hollow', interfaces: CONVENTIONS.interface },
        observable: { kind: 'linear-rgb-reflectance' },
        budget:
          route.photons !== null
            ? { photons: route.photons }
            : {
                targetSdDE00: route.targetSdDE00,
                maxPhotons: route.maxPhotons,
              },
        seed: 7,
        route: route.route,
      });
      if (isUnsupported(out)) throw new Error(out.reason);
      expect(t.recipes[0].lin[i]).toEqual(Array.from(out.value).map(r5));
    });
  }, 120_000);
});

describe('the estimate arm is the shipped buildSetTable path', () => {
  it('an entry of the arm equals the same entry of buildSetTable (same constants: slopes at ESTIMATE_SLOPE_PHOTONS, engine 90 to the target)', async () => {
    const spec = { comps: [0, 3], ratios: [0.6, 0.4] };
    const arm = await estimateTable(BUILTIN_SET, {
      photons: ESTIMATE_SLOPE_PHOTONS,
      specs: [spec],
    });
    const shipped = await buildSetTable(BUILTIN_SET, {
      specs: [spec],
      workers: 0,
    });
    expect(arm.recipes).toEqual(shipped.table.recipes);
    expect(arm.prediction).toMatchObject({ photons: 4000, mcTargetDE00: 1.1 });
  }, 120_000);
});

describe('predictPiece', () => {
  it('a top, slope or transparent region is unsupported, never a wall substitute', () => {
    const piece = structuredClone(card);
    piece.regions![0].surface = 'top';
    piece.regions![0].angleDeg = 10;
    resetOptimizerState();
    const p = predictPiece(piece, {
      arm: 'x',
      label: 'x',
      family: 'comparator',
      pieceId: piece.pieceId,
      route: 'x',
      photons: null,
      workers: null,
      seed: null,
      tableVersion: null,
      executedOn: 'test',
      notes: [],
    });
    expect(p.regions[0].unsupported).toMatch(/top/);
    expect(p.regions[0].cell).toBeUndefined();
    expect(p.regions[1].cell).toBeDefined();
    expect(canonicalJson(p).endsWith('\n')).toBe(true);
  });
});

describe('the calibrated arm starts from the dialog inputs on the clean estimate', () => {
  it('calibratedStart returns calibrationInputs of the clean model, not of the current calibration', () => {
    const s = calibratedStart(BUILTIN_SET);
    expect(s.bases).toEqual(calibrationInputs(s.model, BUILTIN_SET).bases);
    expect(s.bases.whiteBase).toEqual([0.85, 0.85, 0.85]);
    expect(s.bases.blackBase).toEqual([0.02, 0.02, 0.02]);
    expect(s.fitOptions([1], null)).toEqual({ rounds: 2, free: [1] });
  });
});
