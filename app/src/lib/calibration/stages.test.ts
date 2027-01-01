// The ledger of the stages (stages.ts): each stage's output on frozen inputs (tests/fixtures/stages/). Other output
// is a new version: raise the number in STAGES and add an entry with its output and one line of reason. An existing
// entry is never edited. `STAGE_OUTPUT=<file> npx vitest run stages` writes today's outputs.
import { readFileSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import inputs from '../../../tests/fixtures/stages/inputs.json';
import { srgbToLinear, type RGB } from '../color';
import { modelFromSet, type FilamentSet } from '../filaments';
import { bakeTable } from '../lightmodel/bake';
import { fitAll, type Observation } from '../lightmodel/calibrate';
import { planRecipes, predict } from '../lightmodel/model';
import type { CardPlan } from './card';
import { planCoverage } from './cardCoverage';
import { detectInPhoto, layoutOf, type PhotoDetection } from './cardDetectJob';
import { findSteps, runFind } from './cardFinder';
import { measureCard, type CardMeasurement, type Corners } from './cardMeasure';
import { armInputs } from './armInputs';
import { combineMeasurements } from './combine';
import { liveSearch } from './fitSearch';
import type { ImageLike, MeasuredNub } from './measure';
import ledger from './stageLedger.json';
import { stamps, STAGES, versionOf, type Stage } from './stages';

const plan = inputs.plan as unknown as CardPlan;
const set = inputs.set as unknown as FilamentSet;
const photons = { photons: 200 };

function photo(): { eight: ImageLike; linear: ImageLike } {
  const png = PNG.sync.read(
    readFileSync(
      new URL('../../../tests/fixtures/stages/card.png', import.meta.url),
    ),
  );
  const { width, height } = png;
  const data = new Uint8ClampedArray(png.data);
  const dataF32 = Float32Array.from(data, (v, i) =>
    i % 4 === 3 ? 1 : srgbToLinear(v / 255),
  );
  return {
    eight: { width, height, data },
    linear: { width, height, data, linear: true, dataF32 },
  };
}

const readingOf = (m: CardMeasurement) => ({
  nubs: m.nubs.map((n) => [n.index, n.lin, n.se ?? null]),
  unreadable: [...m.unreadable.keys()].sort((a, b) => a - b),
});

/** The coverage of the frozen card, every cell read with the same reading error. */
function coverage() {
  const cov = planCoverage(
    start(),
    plan,
    new Set(plan.nubs.map((n) => n.index)),
    {
      stages: ['accepted'],
      photons: 8000,
      relSe: new Map(plan.nubs.map((n) => [n.index, [0.02, 0.02, 0.02]])),
    },
  ).accepted!;
  return {
    calibrated: cov.calibrated,
    ratios: cov.materials.map((m) => m.mut.map((p) => p.ratio)),
  };
}

/** The estimate of the frozen set: where its fits start. */
const start = () => modelFromSet(set, photons);

/** The reading of the frozen card with the corners a finder found. */
function readWith(find: (image: ImageLike) => PhotoDetection) {
  const { eight, linear } = photo();
  const found = find(eight);
  const hand = inputs.corners as Corners;
  const at = { corners: found.corners!, cornerCov: found.cov };
  return {
    corners: found.corners!.map((p) => [p.x, p.y]),
    found: readingOf(measureCard({ image: eight, ...at }, plan)),
    hand: readingOf(measureCard({ image: eight, corners: hand }, plan)),
    linear: readingOf(measureCard({ image: linear, ...at }, plan)),
  };
}

/** The app's finder, run here without its workers. */
function appFinder(image: ImageLike): PhotoDetection {
  let found: PhotoDetection | undefined;
  runFind(findSteps(image, layoutOf(plan)), {
    progress: () => undefined,
    done: (d) => (found = d),
  }).resume();
  return found!;
}

/** The version a result stored now is stamped with. */
const today = (s: Stage) => versionOf(stamps(s)[s]);

const RUN: Record<Stage, () => Promise<unknown> | unknown> = {
  // found and hand-set corners; 8-bit and linear (RAW) pixels
  read: () => readWith(appFinder),
  // one, two and three photos, with light from behind and glare
  combine() {
    const photos = inputs.photos as unknown as MeasuredNub[][];
    // the frozen photos carry one error each; unequal ones show how a combined cell's error is made
    const unequal = photos.map((p, k) =>
      p.map((m) => ({ ...m, se: m.se!.map((v) => v * (1 + k)) as RGB })),
    );
    // what the fit takes of the same photos
    const indices = photos[0].map((m) => m.index);
    const arm = armInputs(
      { cells: Math.max(...indices) + 1 },
      unequal.map((p) => p.map((m) => ({ ...m, rel: m.lin, relSe: m.se }))),
      new Set(indices),
      {
        whiteBase: [0.8, 0.8, 0.8],
        blackBase: [0.02, 0.02, 0.02],
      },
    ).map((m) => [m.index, m.lin, m.relSe ?? null]);
    const combined = [
      photos.slice(0, 1),
      photos.slice(0, 2),
      photos,
      unequal,
    ].map((of) => {
      const c = combineMeasurements(of);
      return {
        nubs: c.nubs.map((m) => [m.index, m.lin, m.se ?? null]),
        dropped: c.dropped,
        unreadable: c.unreadable,
        sigmaB: c.sigmaB,
      };
    });
    return [...combined, arm];
  },
  // the start estimate, a full fit, a partial one, and which filaments the card's coverage leaves to be fitted
  fit() {
    const obs = inputs.obs as unknown as Observation[];
    const optics = (free?: number[]) =>
      fitAll(start(), obs, {
        ...photons,
        finalPhotons: 200,
        ...liveSearch(),
        ...(free ? { free } : {}),
      }).model.filaments.map((f) => [f.mut, f.alb]);
    return {
      start: start().filaments.map((f) => [f.mut, f.alb]),
      full: optics(),
      partial: optics([0, 1]),
      coverage: coverage(),
    };
  },
  // predictions, the recipes of a table and a small bake
  async model() {
    const m = start();
    const recipes: [number[], number[]][] = [
      [[0], [1]],
      [
        [0, 1],
        [0.4, 0.6],
      ],
      [
        [2, 3],
        [0.9, 0.1],
      ],
      [
        [1, 4],
        [0.5, 0.5],
      ],
      [
        [0, 1, 2],
        [0.3, 0.3, 0.4],
      ],
    ];
    const specs = recipes.map(([comps, ratios]) => ({ comps, ratios }));
    const table = await bakeTable(m, {
      specs,
      ...photons,
      engine90: photons,
      workers: 0,
    });
    const plans = planRecipes(set.filaments.length);
    return {
      wall: recipes.map(([c, r]) => predict(m, c, r, 90, 200, 1) as RGB),
      slope: recipes.map(([c, r]) => predict(m, c, r, 45, 200, 1) as RGB),
      table: table.recipes.map((r) => r.lin),
      planned: [plans.count, plans.pairStep, plans.tripleStep],
    };
  },
};

/** Where two outputs differ beyond floating-point rounding. */
function difference(a: unknown, b: unknown, at = ''): string | undefined {
  if (typeof a === 'number' && typeof b === 'number')
    return Math.abs(a - b) <= 1e-9 + 1e-6 * Math.abs(b)
      ? undefined
      : `${at}: ${a} is not ${b}`;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
    for (const k of keys) {
      const d = difference(
        (a as Record<string, unknown>)[k],
        (b as Record<string, unknown>)[k],
        `${at}.${k}`,
      );
      if (d) return d;
    }
    return undefined;
  }
  return a === b ? undefined : `${at}: ${String(a)} is not ${String(b)}`;
}

interface Entry {
  version: number;
  reason: string;
  /** path of the evaluation that supports the version, if there is one */
  evaluation?: string;
  output: unknown;
}

const written: Record<string, unknown> = {};

describe.each(Object.keys(STAGES) as Stage[])('stage %s', (stage) => {
  const entries = (ledger as Record<Stage, Entry[]>)[stage];

  it('has one ledger entry per version', () => {
    expect(entries.map((e) => e.version)).toEqual(
      Array.from({ length: today(stage) }, (_, i) => i + 1),
    );
  });

  it('gives the output recorded for its version', async () => {
    const output = JSON.parse(JSON.stringify(await RUN[stage]())) as unknown;
    const file = process.env.STAGE_OUTPUT;
    if (file) {
      written[stage] = output;
      writeFileSync(file, JSON.stringify(written));
    }
    expect(
      difference(output, entries.at(-1)!.output),
      `stage ${stage} changed: add version ${today(stage) + 1}`,
    ).toBeUndefined();
  }, 60_000);
});

// The registered evaluation reads with cardDetect.ts; its reading stays the one of `STAGES.read`.
it('the pinned finder still gives the output recorded for its reading version', () => {
  const entry = (ledger as Record<Stage, Entry[]>).read[STAGES.read - 1];
  const output = readWith((image) => detectInPhoto(image, layoutOf(plan)));
  if (process.env.STAGE_OUTPUT)
    writeFileSync(`${process.env.STAGE_OUTPUT}.pinned`, JSON.stringify(output));
  expect(
    difference(JSON.parse(JSON.stringify(output)), entry.output),
  ).toBeUndefined();
}, 60_000);
