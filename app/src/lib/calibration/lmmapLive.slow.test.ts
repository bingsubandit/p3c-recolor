// The app's card fit with `lmmap` on gives the optics of the scored arm: job 1's per-photo readings of one photo pair
// (targets-v4), handed to `fitCard` as the dialog hands them (every photo's readings, the reference strips among them),
// against the fitted model committed by the calibration run behind the primary freeze. The bake does not change optics
// and is left out. Exact equality: the fit is deterministic (fixed seed, planned photons). The photo reader is not run
// here (the photos are not on CI).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { CAPTURE_SETS, JOB1_FIT_SEEDS } from '../benchmark/calibratedArm';
import { TARGETS_V4_SHA256 } from '../benchmark/job1CaptureSets';
import { sha256Hex } from '../benchmark/registrationCache';
import type { TargetTable } from '../benchmark/targets';
import type { RGB } from '../color';
import { BUILTIN_SET } from '../filaments';
import { planCard } from './card';
import { combineMeasurements } from './combine';
import { calibrationInputs } from './inputs';
import { toModelScale, type MeasuredNub } from './measure';
import { fitCard } from './runCalibration';
import { currentModel, currentTable } from './store';

vi.mock('../lightmodel/bake', async (actual) => ({
  ...(await actual<typeof import('../lightmodel/bake')>()),
  bakeTable: async (_: unknown, o: { base: unknown }) => o.base,
}));

beforeAll(() => vi.stubGlobal('location', { search: '?lmmap' }));
afterAll(() => vi.unstubAllGlobals());

const ROOT = resolve(__dirname, '../../../..');
const read = (f: string) => readFileSync(resolve(ROOT, f));
const targetsText = read(
  'data/benchmark/production/targets/dec13/targets-v4.json',
).toString();
const seed = JOB1_FIT_SEEDS[0];

const plan = planCard();

/** A saved calibration in the way: none of it may reach the fit. */
const stale = () => {
  const m = currentModel();
  return {
    ...m,
    rback: m.rback * 0.9,
    filaments: m.filaments.map((f) => ({
      ...f,
      mut: f.mut.map((v) => v * 1.5) as RGB,
    })),
  };
};

it.each([
  ['pairA', currentModel],
  ['pairB', stale],
] as const)(
  'live lmmap fit of %s equals the scored arm',
  async (id, inUse) => {
    expect(sha256Hex(targetsText)).toBe(TARGETS_V4_SHA256);
    const { photos } = CAPTURE_SETS.find((s) => s.id === id)!;
    const targets = JSON.parse(targetsText) as TargetTable;
    const { bases } = calibrationInputs(currentModel(), BUILTIN_SET);
    const strips: MeasuredNub[] = (
      [
        [plan.refs.black!, bases.blackBase!],
        [plan.refs.white!, bases.whiteBase!],
      ] as const
    ).map(([index, lin]) => ({ index, raw: lin, lin, ...bases }));
    const perPhoto: MeasuredNub[][] = photos.map((photo) => [
      ...targets.regions.flatMap((reg) => {
        const cell = /^cell(\d+)$/.exec(reg.regionId);
        const o = reg.perPhoto.find((x) => x.photo === photo);
        if (!cell || !o) return [];
        const lin = toModelScale(o.rel, 'kw', bases);
        return [
          {
            index: Number(cell[1]) - 1,
            raw: lin,
            lin,
            rel: o.rel,
            relSe: o.relSe,
            norm: 'kw' as const,
            ...bases,
          },
        ];
      }),
      ...strips,
    ]);
    const combined = combineMeasurements(
      perPhoto,
      plan.nubs.filter((n) => n.kind === 'recipe').map((n) => n.index),
    );
    const run = await fitCard({
      set: BUILTIN_SET,
      inUse,
      base: currentTable,
      plan,
      fitted: combined.nubs,
      accepted: new Set(combined.nubs.map((n) => n.index)),
      cardPhotos: { photos: perPhoto, dropped: combined.dropped },
      workers: 0,
      signal: new AbortController().signal,
    });
    const scored = JSON.parse(
      gunzipSync(
        read(
          `data/benchmark/production/eval-2b/calibrations-3/model-cal-lmmap-${id}-${seed}.json.gz`,
        ),
      ).toString(),
    ) as { mut: number[][]; albedo: number[][] };
    const got = run!.res.fit.model.filaments;
    expect(run!.free).toEqual([0, 1, 2]);
    expect(run!.references).toEqual([3, 4]);
    expect(got.map((f) => [...f.mut])).toEqual(scored.mut);
    expect(got.map((f) => [...f.alb])).toEqual(scored.albedo);
    expect(run!.readings.options).toMatchObject({ search: 'lmmap' });
  },
  600_000,
);
