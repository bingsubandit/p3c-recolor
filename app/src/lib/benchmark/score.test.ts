import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { RGB } from '../color';
import {
  CARD_DIR,
  CARD_STRATA,
  card,
  cardJson,
  readingsFromMeasured,
  registeredE2c,
} from '../../../tests/helpers/cardScoring';
import type { Piece } from './registry';
import { sha256Hex } from './registrationCache';
import {
  CONVENTION_PRIMARY,
  CONVENTION_SENSITIVITY,
  FrozenHashError,
  PREDICTIONS_SCHEMA,
  StratumAmbiguousError,
  captureRepeatability,
  conventionSensitivity,
  quantile,
  P90_MIN_N,
  readFrozen,
  scoreArm,
  scoreFromFiles,
  strataOf,
  type PredictionSet,
} from './score';
import { buildTargets, canonicalJson, type TargetRegion } from './targets';

const json = cardJson;

describe('E2c continuity: the new scorer reproduces the registered scores (plan 3.6b)', () => {
  const measured = json('intake/measured.json');
  const registered = json('score/scores.json');
  const built = buildTargets(card, readingsFromMeasured(measured));
  const arm = scoreArm(
    [
      {
        piece: card,
        targets: built.targets,
        mask: built.mask,
        predictions: registeredE2c(),
        strata: CARD_STRATA,
      },
    ],
    'estimate',
  );
  const prim = arm.conventions.primary;
  const old = (c: number) =>
    registered.cells[c - 1].combined.measuredLabByArm.E2c as {
      dE00: number;
      dLab: number[];
    };

  it('the inputs are the committed registered files (hashes)', () => {
    expect(
      sha256Hex(readFileSync(`${CARD_DIR}/predictions/predictions-clean.json`)),
    ).toBe(registered.hashes['predictions-clean.json']);
    expect(sha256Hex(readFileSync(`${CARD_DIR}/intake/measured.json`))).toBe(
      registered.hashes['intake/measured.json'],
    );
  });
  it('every one of the 16 cells is within 0.01 dE00 of the registered score, and so is each signed residual', () => {
    expect(prim.rows).toHaveLength(16);
    let maxDE = 0;
    let maxRes = 0;
    for (const r of prim.rows) {
      const o = old(Number(r.regionId.slice(4)));
      maxDE = Math.max(maxDE, Math.abs(r.dE00 - o.dE00));
      r.dLab.forEach(
        (v, i) => (maxRes = Math.max(maxRes, Math.abs(v - o.dLab[i]))),
      );
    }
    console.log(
      `E2c continuity: max |dE00 new - registered| over 16 cells = ${maxDE.toFixed(4)}; max |dLab| = ${maxRes.toFixed(4)}`,
    );
    expect(maxDE).toBeLessThan(0.01);
    expect(maxRes).toBeLessThan(0.01);
  });
  it('median, p90 and worst of the registered groups agree within 0.01', () => {
    const groups: Record<string, string> = {
      all: 'all',
      'black mixes': 'dark',
    };
    for (const [g, s] of Object.entries(groups)) {
      const o = registered.stats.E2c.combined[g];
      const n = prim.strata.find((x) => x.stratum === s)!;
      expect(n.n).toBe(o.n);
      expect(Math.abs(n.median! - o.median)).toBeLessThan(0.01);
      expect(Math.abs(n.p90! - o.p90)).toBeLessThan(0.01);
      expect(Math.abs(n.worst!.dE00 - o.worst)).toBeLessThan(0.01);
    }
    // the registered 'solos + others' (10 cells) are the ordinary walls
    const ord = prim.strata.find((x) => x.stratum === 'ordinary-wall')!;
    expect(ord.n).toBe(10);
    expect(ord.errors.map((e) => e.regionId).sort()).toEqual(
      [1, 2, 9, 5, 10, 12, 13, 14, 15, 16].map((i) => `cell${i}`).sort(),
    );
  });
});

describe('E2c continuity on the back-lit detector readings (scores-dll.json, after c8d0bf1)', () => {
  const registered = json('score/scores-dll.json');
  const all = readingsFromMeasured(json('intake/measured-dll.json'));
  const maxDiff = (names: string[], key: string) => {
    const built = buildTargets(
      card,
      all.filter((r) => names.includes(r.photo)),
    );
    const arm = scoreArm(
      [
        {
          piece: card,
          targets: built.targets,
          mask: built.mask,
          predictions: registeredE2c(),
          strata: CARD_STRATA,
        },
      ],
      'estimate',
    );
    let maxDE = 0;
    for (const r of arm.conventions.primary.rows) {
      const o =
        registered.cells[Number(r.regionId.slice(4)) - 1][key].measuredLabByArm
          .E2c;
      maxDE = Math.max(maxDE, Math.abs(r.dE00 - o.dE00));
    }
    console.log(
      `E2c continuity ${key}: ${arm.conventions.primary.rows.length} cells, max |dE00 new - registered| = ${maxDE.toFixed(4)}`,
    );
    return maxDE;
  };
  it('the two disjoint photo pairs reproduce within 0.01 dE00', () => {
    expect(
      maxDiff(
        ['APC_0056.dng', 'APC_0060.dng'],
        'combined(APC_0056.dng+APC_0060.dng)',
      ),
    ).toBeLessThan(0.01);
    expect(
      maxDiff(
        ['APC_0057.dng', 'APC_0059.dng'],
        'combined(APC_0057.dng+APC_0059.dng)',
      ),
    ).toBeLessThan(0.01);
  });
  it('the registered four-photo "combined" used only the first three photos (MAX_PHOTOS = 3 of the frozen rule): the first three reproduce it', () => {
    expect(
      maxDiff(['APC_0056.dng', 'APC_0057.dng', 'APC_0059.dng'], 'combined'),
    ).toBeLessThan(0.01);
  });
});

// ---- golden test: a hand-made 3-region piece. Expected numbers were computed with an independent implementation
// (a plain-Python sRGB/CIE Lab/CIEDE2000 written for this test, not the app's color.ts).
const reg = (
  regionId: string,
  surface: 'wall' | 'slope' | 'top' | 'transparent',
  angleDeg: number,
  comps: number[],
  ratios: number[],
  kind: 'cell' | 'refK' | 'refW' = 'cell',
) =>
  ({
    regionId,
    kind,
    surface,
    angleDeg,
    recipeIntended: { comps, ratios },
    recipeSliced: null,
    slicedSource: null,
    assignedRefs: kind === 'cell' ? { k: 'sK', w: 'sW' } : null,
    eligibility:
      kind === 'cell'
        ? { estimate: 'development', calibrated: 'fit' }
        : { estimate: 'reference', calibrated: 'reference' },
  }) as Piece['regions'] extends (infer R)[] | null ? R : never;
const GOLD_PIECE = {
  pieceId: 'golden',
  regions: [
    reg('A', 'wall', 90, [1], [1]),
    reg('B', 'wall', 90, [1, 4], [0.85, 0.15]),
    reg('C', 'slope', 60, [2, 3], [0.5, 0.5]),
    reg('sK', 'wall', 90, [4], [1], 'refK'),
    reg('sW', 'wall', 90, [5], [1], 'refW'),
  ],
};
const gTarget = (
  regionId: string,
  rel: RGB,
  photos = ['p1'],
): TargetRegion => ({
  regionId,
  perPhoto: photos.map((photo) => ({
    photo,
    rel,
    relSe: [0.001, 0.001, 0.001] as RGB,
    refK: [0, 0, 0] as RGB,
    refW: [1, 1, 1] as RGB,
    stripK: null,
    stripW: null,
    norm: 'kw',
  })),
  combined: {
    rel,
    se: [0.001, 0.001, 0.001] as RGB,
    spread: [0, 0, 0] as RGB,
    n: photos.length,
    photos,
  },
  status: photos.length > 1 ? 'ok' : 'single',
});
const GOLD_TARGETS = {
  schema: 'targets-v1',
  header: {},
  regions: [
    gTarget('A', [0.45, 0.12, 0.06]),
    gTarget('B', [0.12, 0.06, 0.05], ['p1', 'p2']),
    gTarget('C', [0.3, 0.45, 0.1]),
  ],
  rejected: [],
} as unknown as ReturnType<typeof buildTargets>['targets'];
const maskOf = (role: string) => ({
  role,
  valid: true,
  inScore: role !== 'fit' && role !== 'reference',
  reason:
    role === 'fit' ? 'valid but fit data, not scored on this route' : 'valid',
});
const GOLD_MASK = {
  schema: 'mask-v1',
  pieceId: 'golden',
  regions: GOLD_PIECE.regions.map((r) => ({
    regionId: r.regionId,
    estimate: maskOf(r.kind === 'cell' ? 'development' : 'reference'),
    calibrated: maskOf(r.kind === 'cell' ? 'fit' : 'reference'),
  })),
} as unknown as ReturnType<typeof buildTargets>['mask'];
const goldPred = (
  over: Partial<PredictionSet['regions'][number]>[] = [],
): PredictionSet => {
  const regions = [
    {
      regionId: 'A',
      cell: [0.4, 0.1, 0.05] as RGB,
      refK: [0.02, 0.02, 0.02] as RGB,
      refW: [0.85, 0.85, 0.85] as RGB,
    },
    {
      regionId: 'B',
      cell: [0.1, 0.05, 0.04] as RGB,
      refK: [0.03, 0.03, 0.03] as RGB,
      refW: [0.8, 0.8, 0.8] as RGB,
    },
    {
      regionId: 'C',
      cell: [0.3, 0.4, 0.1] as RGB,
      refK: [0.02, 0.02, 0.02] as RGB,
      refW: [0.9, 0.85, 0.8] as RGB,
    },
  ].map((r) => ({
    ...r,
    ...(over.find((o) => o.regionId === r.regionId) ?? {}),
  }));
  return {
    schema: PREDICTIONS_SCHEMA,
    header: {
      arm: 'gold',
      label: 'golden',
      family: 'comparator',
      pieceId: 'golden',
      route: 'hand made',
      photons: null,
      workers: null,
      seed: null,
      tableVersion: null,
      executedOn: 'test',
      notes: [],
    },
    regions,
  };
};
const goldScore = (pred = goldPred()) =>
  scoreArm(
    [
      {
        piece: GOLD_PIECE,
        targets: GOLD_TARGETS,
        mask: GOLD_MASK,
        predictions: pred,
        strata: CARD_STRATA,
      },
    ],
    'estimate',
  );

describe('golden: a hand-made 3-region piece', () => {
  const s = goldScore();
  const row = (conv: 'primary' | 'sensitivity', id: string) =>
    s.conventions[conv].rows.find((r) => r.regionId === id)!;
  it('errors and signed Lab residuals equal the independent computation (primary 0.85 / 0.02)', () => {
    const want = {
      A: [2.789117, [-1.792161, 3.978141, 4.419881]],
      B: [6.297478, [-6.575158, 3.255828, 4.209262]],
      C: [0.759582, [0.623686, 0.895028, 0.371041]],
    } as const;
    for (const [id, [de, d]] of Object.entries(want)) {
      expect(row('primary', id).dE00).toBeCloseTo(de as number, 5);
      (d as readonly number[]).forEach((v, i) =>
        expect(row('primary', id).dLab[i]).toBeCloseTo(v, 5),
      );
    }
  });
  it('the sensitivity convention (W #FFFFFF, K #0d110e) gives its own numbers', () => {
    expect(row('sensitivity', 'A').dE00).toBeCloseTo(3.244178, 5);
    expect(row('sensitivity', 'B').dE00).toBeCloseTo(8.483453, 5);
    expect(row('sensitivity', 'C').dE00).toBeCloseTo(0.798622, 5);
    expect(CONVENTION_SENSITIVITY.bW).toEqual([1, 1, 1]);
    expect(CONVENTION_PRIMARY.bK).toEqual([0.02, 0.02, 0.02]);
  });
  it('strata come from recipe metadata: A ordinary wall, B dark, C slope', () => {
    const st = (n: string) =>
      s.conventions.primary.strata.find((x) => x.stratum === n)!;
    expect(st('all').n).toBe(3);
    expect(st('ordinary-wall').errors.map((e) => e.regionId)).toEqual(['A']);
    expect(st('dark').errors.map((e) => e.regionId)).toEqual(['B']);
    expect(st('slope').errors.map((e) => e.regionId)).toEqual(['C']);
    expect(st('family:PLA').n).toBe(3);
    // median and p90 of the three errors (linear interpolation between order statistics)
    expect(st('all').median).toBeCloseTo(2.789117, 5);
    expect(st('all').p90).toBeCloseTo(
      2.789117 + (6.297478 - 2.789117) * 0.8,
      5,
    );
    expect(st('all').p90Descriptive).toBe(true);
    expect(st('all').worst).toMatchObject({ regionId: 'B' });
    expect(st('all').distinctRecipes).toBe(3);
    expect(st('all').independentPrints).toBe(1);
    expect(st('all').photos).toBe(2); // distinct photos of the piece: p1 and p2
    expect(st('all').meanResidual![0]).toBeCloseTo(
      (-1.792161 - 6.575158 + 0.623686) / 3,
      5,
    );
  });
  it('strata without regions print unknown with a reason', () => {
    const st = (n: string) =>
      s.conventions.primary.strata.find((x) => x.stratum === n)!;
    for (const n of ['low-dose', 'top', 'transparent']) {
      expect(st(n).status).toBe('unknown');
      expect(st(n).reason).toMatch(/no region/);
      expect(st(n).median).toBeNull();
    }
  });
  it('reference strips and unscored regions are listed, never dropped', () => {
    expect(s.exclusions.map((e) => e.regionId).sort()).toEqual(['sK', 'sW']);
    const calibrated = scoreArm(
      [
        {
          piece: GOLD_PIECE,
          targets: GOLD_TARGETS,
          mask: GOLD_MASK,
          predictions: goldPred(),
          strata: CARD_STRATA,
        },
      ],
      'calibrated',
    );
    expect(calibrated.conventions.primary.rows).toHaveLength(0);
    expect(calibrated.exclusions.filter((e) => e.kind === 'role')).toHaveLength(
      3,
    );
    expect(
      calibrated.exclusions.find((e) => e.regionId === 'A')!.reason,
    ).toMatch(/fit data/);
    expect(
      calibrated.conventions.primary.strata.find((x) => x.stratum === 'all')!
        .status,
    ).toBe('unknown');
    expect(
      calibrated.conventions.primary.strata.find((x) => x.stratum === 'all')!
        .reason,
    ).toMatch(/3 excluded/);
  });
  it('an unsupported or missing prediction and a contrast-free reference are excluded with their reason', () => {
    const t = goldScore(
      goldPred([
        { regionId: 'A', unsupported: 'no top route' },
        { regionId: 'B', refW: [0.03, 0.03, 0.03] },
      ]),
    );
    expect(t.conventions.primary.rows.map((r) => r.regionId)).toEqual(['C']);
    expect(t.exclusions.find((e) => e.regionId === 'A')).toMatchObject({
      kind: 'unsupported',
      reason: 'no top route',
    });
    expect(t.exclusions.find((e) => e.regionId === 'B')).toMatchObject({
      kind: 'degenerate-references',
    });
    const p = goldPred();
    p.regions = p.regions.filter((r) => r.regionId !== 'C');
    expect(goldScore(p).exclusions.find((e) => e.regionId === 'C')!.kind).toBe(
      'no-prediction',
    );
  });
  it('the scored roles are reported (development, never validation)', () => {
    expect(s.roles).toEqual(['development']);
  });
});

describe('strata definitions (D5)', () => {
  it('low dose: any component below minFractionAt(layer), exactly 0.12 at 0.2 mm is not low', () => {
    expect(CARD_STRATA.minFraction).toBeCloseTo(0.12, 12);
    expect(
      strataOf(reg('x', 'wall', 90, [1, 4], [0.9, 0.1]), CARD_STRATA),
    ).toEqual(expect.arrayContaining(['low-dose', 'dark']));
    expect(
      strataOf(reg('x', 'wall', 90, [1, 4], [0.88, 0.12]), CARD_STRATA),
    ).not.toContain('low-dose');
    expect(
      strataOf(reg('x', 'wall', 90, [1, 4], [0.9, 0.1]), CARD_STRATA),
    ).not.toContain('ordinary-wall');
  });
  it('tops are faces flatter than 30 degrees; a metadata contradiction is an error, not a guess', () => {
    expect(strataOf(reg('x', 'top', 10, [1], [1]), CARD_STRATA)).toContain(
      'top',
    );
    expect(() => strataOf(reg('x', 'top', 45, [1], [1]), CARD_STRATA)).toThrow(
      StratumAmbiguousError,
    );
    expect(() => strataOf(reg('x', 'wall', 20, [1], [1]), CARD_STRATA)).toThrow(
      StratumAmbiguousError,
    );
  });
  it('family: one family, or mixed, or unknown for a slot without metadata', () => {
    const ctx = { ...CARD_STRATA, familyOfSlot: { 1: 'PLA', 2: 'PETG' } };
    expect(strataOf(reg('x', 'wall', 90, [1], [1]), ctx)).toContain(
      'family:PLA',
    );
    expect(strataOf(reg('x', 'wall', 90, [1, 2], [0.5, 0.5]), ctx)).toContain(
      'family:mixed',
    );
    expect(strataOf(reg('x', 'wall', 90, [3], [1]), ctx)).toContain(
      'family:unknown',
    );
  });
  it('every real card recipe has exactly one unambiguous classification (6 dark, 10 ordinary, 0 low dose)', () => {
    const cells = card.regions!.filter((r) => r.kind === 'cell');
    const sts = cells.map((r) => strataOf(r, CARD_STRATA));
    expect(sts.filter((s) => s.includes('dark'))).toHaveLength(6);
    expect(sts.filter((s) => s.includes('ordinary-wall'))).toHaveLength(10);
    expect(sts.filter((s) => s.includes('low-dose'))).toHaveLength(0);
    for (const s of sts)
      expect(s.filter((x) => x.startsWith('family:'))).toEqual(['family:PLA']);
  });
});

describe('frozen files and helpers', () => {
  it('readFrozen checks the hash before parsing and refuses sealed paths', () => {
    const text = canonicalJson({ a: 1 });
    const read = () => text;
    expect(readFrozen(read, 'x.json', sha256Hex(text))).toEqual({ a: 1 });
    expect(() => readFrozen(read, 'x.json', sha256Hex('other'))).toThrow(
      FrozenHashError,
    );
    expect(() =>
      readFrozen(read, 'data/sealed-colours.json', sha256Hex(text)),
    ).toThrow(/sealed/);
  });
  it('scoreFromFiles scores what the hashes name and records them', () => {
    const files: Record<string, string> = {
      't.json': canonicalJson(GOLD_TARGETS),
      'm.json': canonicalJson(GOLD_MASK),
      'p.json': canonicalJson(goldPred()),
    };
    const ref = (p: string) => ({ path: p, sha256: sha256Hex(files[p]) });
    const s = scoreFromFiles(
      (p) => files[p],
      GOLD_PIECE,
      {
        targets: ref('t.json'),
        mask: ref('m.json'),
        predictions: ref('p.json'),
      },
      CARD_STRATA,
      'estimate',
    );
    expect(s.conventions.primary.rows).toHaveLength(3);
    expect(s.hashes.predictions).toBe(sha256Hex(files['p.json']));
    files['p.json'] = canonicalJson(
      goldPred([{ regionId: 'A', cell: [0.5, 0.1, 0.05] }]),
    );
    expect(() =>
      scoreFromFiles(
        (p) => files[p],
        GOLD_PIECE,
        {
          targets: ref('t.json'),
          mask: ref('m.json'),
          predictions: { path: 'p.json', sha256: s.hashes.predictions! },
        },
        CARD_STRATA,
        'estimate',
      ),
    ).toThrow(FrozenHashError);
  });
  it('quantile is the numpy default', () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([1, 2, 3, 4], 0.9)).toBeCloseTo(3.7, 12);
    expect(quantile([5], 0.9)).toBe(5);
  });
  it('p90 is descriptive below ten regions and not above', () => {
    const regions = Array.from({ length: 10 }, (_, i) =>
      reg(`c${i}`, 'wall', 90, [1], [1]),
    );
    const piece = { pieceId: 'ten', regions };
    const targets = {
      ...GOLD_TARGETS,
      regions: regions.map((r) => gTarget(r.regionId, [0.4, 0.2, 0.1])),
    };
    const mask = {
      ...GOLD_MASK,
      regions: regions.map((r) => ({
        regionId: r.regionId,
        estimate: maskOf('development'),
        calibrated: maskOf('fit'),
      })),
    };
    const predictions = {
      ...goldPred(),
      regions: regions.map((r, i) => ({
        regionId: r.regionId,
        cell: [0.3 + i * 0.01, 0.2, 0.1] as RGB,
        refK: [0.02, 0.02, 0.02] as RGB,
        refW: [0.85, 0.85, 0.85] as RGB,
      })),
    };
    const s = scoreArm(
      [{ piece, targets, mask, predictions, strata: CARD_STRATA }],
      'estimate',
    );
    expect(
      s.conventions.primary.strata.find((x) => x.stratum === 'all')!
        .p90Descriptive,
    ).toBe(false);
  });
  it('convention sensitivity: a flipped ranking is reported', () => {
    const a = goldScore();
    const b = goldScore(
      goldPred([
        {
          regionId: 'A',
          cell: [0.45, 0.12, 0.06],
          refK: [0.02, 0.02, 0.02],
          refW: [0.85, 0.85, 0.85],
        },
      ]),
    );
    const withArm = (s: typeof a, arm: string, mp: number, ms: number) => {
      const c = structuredClone(s);
      c.arm = arm;
      c.conventions.primary.strata.find((x) => x.stratum === 'all')!.median =
        mp;
      c.conventions.sensitivity.strata.find(
        (x) => x.stratum === 'all',
      )!.median = ms;
      return c;
    };
    expect(
      conventionSensitivity([withArm(a, 'x', 1, 2), withArm(b, 'y', 2, 1)])
        .sensitive,
    ).toBe(true);
    expect(
      conventionSensitivity([withArm(a, 'x', 1, 1), withArm(b, 'y', 2, 2)])
        .sensitive,
    ).toBe(false);
    expect(conventionSensitivity([a]).sensitive).toBe('unknown');
  });
  it('capture repeatability: dE00 between a region own photos, only where two photos read it', () => {
    const t = structuredClone(GOLD_TARGETS);
    t.regions[1].perPhoto[1].rel = [0.13, 0.06, 0.05];
    const r = captureRepeatability(t);
    expect(r.map((x) => x.regionId)).toEqual(['B']);
    expect(r[0].maxDE00).toBeGreaterThan(0);
  });
});

describe('the p90 cut-off is a descriptive cut-off for a linearly interpolated quantile', () => {
  const ramp = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
  // weight of the largest value in the p90 = 1.1 - 0.1 n for n <= 11, none after
  const weightOfMax = (n: number) => {
    const a = quantile(ramp(n), 0.9);
    const b = quantile([...ramp(n - 1), n + 1], 0.9);
    return b - a > 0 ? (b - a) / 1 : 0;
  };
  it('the largest value carries 1.1 - 0.1 n of the p90 below n = 11 and nothing from 11 on', () => {
    for (const n of [3, 5, 9, 10])
      expect(weightOfMax(n)).toBeCloseTo(1.1 - 0.1 * n, 9);
    for (const n of [11, 12, 20]) expect(weightOfMax(n)).toBeCloseTo(0, 9);
  });
  it('the cut-off stays at ten (no reported flag changes)', () => {
    expect(P90_MIN_N).toBe(10);
    expect(quantile(ramp(10), 0.9)).toBeCloseTo(9.1, 12);
  });
});
