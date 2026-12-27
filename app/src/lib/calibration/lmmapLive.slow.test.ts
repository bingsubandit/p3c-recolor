// The app's card fit with `lmmap` on gives the optics of the scored arm: the frozen job-1 input (targets-v4, one photo
// pair) through `fitCard`, against the fitted model committed by the calibration run behind the primary freeze. The bake
// does not change optics and is left out. The input is the arm's (colour cells only); the dialog also passes the reference strips
// (project/decisions.md, Dec 27). Exact equality: the fit is deterministic (fixed seed, planned photons).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import {
  CAPTURE_SETS,
  JOB1_FIT_SEEDS,
  readingsOf,
} from '../benchmark/calibratedArm';
import { TARGETS_V4_SHA256 } from '../benchmark/job1CaptureSets';
import { sha256Hex } from '../benchmark/registrationCache';
import type { TargetTable } from '../benchmark/targets';
import { BUILTIN_SET } from '../filaments';
import { planCard } from './card';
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

it.each(['pairA', 'pairB'])(
  'live lmmap fit of %s equals the scored arm',
  async (id) => {
    expect(sha256Hex(targetsText)).toBe(TARGETS_V4_SHA256);
    const { photos } = CAPTURE_SETS.find((s) => s.id === id)!;
    const readings = readingsOf(JSON.parse(targetsText) as TargetTable, photos);
    // the dialog's own bases
    const { bases } = calibrationInputs(currentModel(), BUILTIN_SET);
    const fitted: MeasuredNub[] = readings.map((r) => {
      const lin = toModelScale(r.rel, 'kw', bases);
      return { index: r.index, raw: lin, lin, relSe: r.relSe, ...bases };
    });
    const run = await fitCard({
      set: BUILTIN_SET,
      inUse: currentModel,
      base: currentTable,
      plan: planCard(),
      fitted,
      accepted: new Set(fitted.map((n) => n.index)),
      cardPhotos: { photos: [fitted], dropped: [] },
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
    expect(got.map((f) => [...f.mut])).toEqual(scored.mut);
    expect(got.map((f) => [...f.alb])).toEqual(scored.albedo);
    expect(run!.readings.options).toMatchObject({ search: 'lmmap' });
  },
  600_000,
);
