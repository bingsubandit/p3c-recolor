// @vitest-environment jsdom
// The slope search on demand and background priority (lib/topRecipe.ts): what starts, when, and how many at once.
import JSZip from 'jszip';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalibrationDialog } from '../../src/components/CalibrationDialog';
import * as Cal from '../../src/lib/calibration/store';
import { BUILTIN_SET, modelFromSet } from '../../src/lib/filaments';
import { ESTIMATE_SEED } from '../../src/lib/genericOptics';
import { BAKE_TARGET_DE00 } from '../../src/lib/lightmodel/photonBudget';
import {
  assignmentFor,
  defaultTable,
  slopeMissing,
  slopeMixesFor,
  resetTable,
  setSlopeColumn,
  setTopColumn,
  type Table,
} from '../../src/lib/optimizer';
import { orientJob } from '../../src/lib/orient/job';
import { processOf } from '../../src/lib/printEstimate';
import { exportP3C, type TopExportReport } from '../../src/lib/threemf/export';
import { load } from '../../src/lib/threemf/load';
import { paintCode, topFaceDecision } from '../../src/lib/topFaceRule';
import {
  ensureTopRecipes,
  holdBackground,
  slopedRecipesNeeded,
  topRecipesReady,
} from '../../src/lib/topRecipe';
import type { LoadedModel, Recipe } from '../../src/lib/types';
import { slopePair } from '../helpers/quickSlopes';
import { fixtureBytes } from '../helpers';

vi.mock('../../src/lib/slopePair', () => import('../helpers/quickSlopes'));

const R: Recipe = { slots: [1, 2, 4], ratios: [0.4, 0.25, 0.35] };
const R2: Recipe = { slots: [2, 3, 5], ratios: [0.3, 0.3, 0.4] };
const PROC = { layerHeight: 0.2, firstLayerHeight: 0.2, topColourLayers: 5 };

/** A calibrated table of its own model object: nothing computed for it yet. */
let bakes = 0;
const calibrate = () =>
  Cal.applyCalibration(
    {
      model: {
        ...modelFromSet(BUILTIN_SET, {
          kernel: 'engine',
          mcTarget: BAKE_TARGET_DE00,
          seed: ESTIMATE_SEED,
        }),
      },
      table: { ...defaultTable, version: `bake ${bakes++}` } as Table,
      meta: { fittedAt: '2026-12-25' },
    },
    false,
  );

/** The unpainted cube turned `deg` about x. */
async function cube(deg: number): Promise<LoadedModel> {
  const zip = await JSZip.loadAsync(fixtureBytes('unpainted_cube.3mf'));
  const t = await zip.file('3D/3dmodel.model')!.async('string');
  const c = +Math.cos((deg * Math.PI) / 180).toFixed(6);
  const s = +Math.sin((deg * Math.PI) / 180).toFixed(6);
  zip.file(
    '3D/3dmodel.model',
    t.replace(
      /(<item [^>]*transform=")[^"]*"/,
      `$11 0 0 0 ${c} ${s} 0 ${-s} ${c} 100 100 40"`,
    ),
  );
  return load(await zip.generateAsync({ type: 'uint8array' }));
}
const needed = (m: LoadedModel, r: Recipe) =>
  slopedRecipesNeeded(m, { 1: r }, topFaceDecision(m.positions, PROC));
const ticks = () => new Promise((r) => setTimeout(r, 30));
/** The face-up jobs started for the candidates (slope values the mixes are chosen from). */
const jobsStarted = () => slopePair.mock.calls.length;

afterEach(async () => {
  cleanup();
  setTopColumn(null);
  setSlopeColumn(null);
  await Cal.resetCalibration();
  resetTable();
  slopePair.mockClear();
});

describe('slope mixes on demand', () => {
  it('a model without slopes starts no search and needs no wait', async () => {
    await calibrate();
    const m = await cube(0);
    expect(needed(m, R)).toEqual([]);
    expect(topRecipesReady(needed(m, R))).toBe(true);
    await ensureTopRecipes([R], needed(m, R));
    expect(jobsStarted()).toBe(0);
    expect(slopeMixesFor(R)).toBeUndefined();
  });

  it('a sloped model waits, then exports its mixes', async () => {
    await calibrate();
    const m = await cube(45);
    const mid = needed(m, R);
    expect(mid).toEqual([R]);
    expect(topRecipesReady(mid)).toBe(false);
    await ensureTopRecipes([R], mid);
    expect(topRecipesReady(mid)).toBe(true);
    expect(slopeMixesFor(R)).toBeDefined();
    expect(topFaceDecision(m.positions, PROC)).toContain(paintCode(4));
    let report: TopExportReport | undefined;
    await exportP3C(m, [assignmentFor(1, R)], {
      topRecipe: true,
      onTopReport: (r) => (report = r),
    });
    expect(report!.repainted).toBeGreaterThan(0);
  });

  it('the orientation job marks the corners with the band they take', async () => {
    const m = await cube(0);
    const turned = orientJob({
      positions: m.positions,
      states: m.states,
      usedExtruders: m.usedExtruders,
      rot: [
        1,
        0,
        0,
        0,
        Math.SQRT1_2,
        Math.SQRT1_2,
        0,
        -Math.SQRT1_2,
        Math.SQRT1_2,
      ],
      process: { ...processOf({}), ...PROC },
      tops: true,
      mixKeys: {},
    });
    // two faces up at 45 degrees: the preview colours them from the 45 degree band's row
    expect([...turned.cornerTop].filter((v) => v === 5)).toHaveLength(12);
    expect(turned.cornerTop).not.toContain(1);
    expect(slopedRecipesNeeded(m, { 1: R }, turned.topMask)).toEqual([R]);
  });

  it('turning a cube to 45 degrees starts only the missing colours', async () => {
    await calibrate();
    await ensureTopRecipes([R, R2], needed(await cube(45), R));
    const first = jobsStarted();
    expect(first).toBeGreaterThan(0);
    expect(slopeMissing(R2).length).toBeGreaterThan(0);
    const missing = slopeMissing(R2).length;
    await ensureTopRecipes([R, R2], needed(await cube(45), R2));
    expect(jobsStarted() - first).toBe(missing);
    // and back: everything is there
    await ensureTopRecipes([R, R2], needed(await cube(45), R));
    expect(jobsStarted()).toBe(first + missing);
  });
});

describe('background work gives way', () => {
  it('no unit starts while the background is held', async () => {
    await calibrate();
    const release = holdBackground();
    const done = ensureTopRecipes([R], [R]);
    await ticks();
    expect(jobsStarted()).toBe(0);
    release();
    await done;
    expect(jobsStarted()).toBeGreaterThan(0);
  });

  it('the calibration dialog holds it while open', async () => {
    await calibrate();
    const dialog = render(<CalibrationDialog onClose={() => {}} />);
    const done = ensureTopRecipes([R], [R]);
    await ticks();
    expect(jobsStarted()).toBe(0);
    dialog.unmount();
    await done;
    expect(jobsStarted()).toBeGreaterThan(0);
  });

  it('one unit at a time, the normal worker count while an export waits', async () => {
    let inFlight = 0;
    let most = 0;
    class FakeWorker {
      onmessage?: (e: { data: unknown }) => void;
      onerror?: unknown;
      postMessage(job: { slope?: unknown }) {
        most = Math.max(most, ++inFlight);
        setTimeout(() => {
          inFlight--;
          const c = [0.5, 0.5, 0.5];
          this.onmessage!({ data: job.slope ? [c, c] : c });
        });
      }
      terminate() {}
    }
    vi.resetModules();
    vi.doMock('../../src/lib/topColumn.worker?worker&inline', () => ({
      default: FakeWorker,
    }));
    vi.stubGlobal('Worker', FakeWorker);
    vi.stubGlobal('navigator', { hardwareConcurrency: 4 });
    try {
      const Opt = await import('../../src/lib/optimizer');
      const Store = await import('../../src/lib/calibration/store');
      const Top = await import('../../src/lib/topRecipe');
      await Store.applyCalibration(
        {
          model: modelFromSet(BUILTIN_SET, { kernel: 'engine', seed: 1 }),
          table: { ...Opt.defaultTable, version: 'fake workers' },
          meta: { fittedAt: '2026-12-25' },
        },
        false,
      );
      await Top.ensureTopRecipes([R], [R]);
      expect(most).toBe(1);
      const release = Top.hurryBackground();
      await Top.ensureTopRecipes([R2], [R2]);
      release();
      expect(most).toBe(3);
      await Store.resetCalibration();
    } finally {
      vi.unstubAllGlobals();
      vi.doUnmock('../../src/lib/topColumn.worker?worker&inline');
    }
  });
});
