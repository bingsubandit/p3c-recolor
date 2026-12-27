// Integration of the target build on the real Dec 13 card photos (APC_0056 + APC_0060, 28 MB of Git LFS). Skipped
// when the DNGs are absent (CI pulls no photos): run it locally after
//   git lfs pull --include="data/photos/APC_0056.dng,data/photos/APC_0060.dng"
// Prints the target and mask hashes and the ledger continuity result, never a colour value.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { realLfsFile } from '../../../tests/helpers/lfsFile';
import { planCard } from '../calibration/card';
import type { RGB } from '../color';
import { MAX_PX as APP_MAX_PX } from '../calibration/photoLoad';
import {
  DETECTOR_VERSION_PRE_C8D0BF1,
  MAX_PX,
  intakePhoto,
  type PhotoReading,
} from './intake';
import { measureCard, MEASURE_VERSION_V1 } from './cardMeasureV1';
import { detectCard as detectCardPre } from '../../../tests/fixtures/frozenDetector/cardDetectPreC8d0bf1';
import {
  fromDetector,
  type PhotoDetection,
} from '../calibration/cardDetectJob';
import type { Corners } from '../calibration/cardMeasure';
import { loadRegistry } from './registry';
import { memoryCache } from './registrationCache';
import { buildTargets } from './targets';

const ROOT = resolve(__dirname, '../../../..');
const PHOTOS = ['APC_0056.dng', 'APC_0060.dng'];
const present = PHOTOS.every((n) =>
  realLfsFile(resolve(ROOT, 'data/photos', n)),
);

const card = loadRegistry(
  readFileSync(resolve(ROOT, 'data/benchmark/production/pieces.json'), 'utf8'),
).pieces.find((p) => p.pieceId === 'card-2026-12-13')!;
const plan = planCard();

const BASES: { name: string; whiteBase: RGB; blackBase: RGB }[] = [
  {
    name: 'owner',
    whiteBase: [0.85, 0.85, 0.85],
    blackBase: [
      0.022130393994111906, 0.022258071194843496, 0.025456632255558668,
    ],
  },
  {
    name: 'generic',
    whiteBase: [0.85, 0.85, 0.85],
    blackBase: [0.02, 0.02, 0.02],
  },
  {
    name: 'sentinel',
    whiteBase: [0.425, 0.425, 0.425],
    blackBase: [0.05213, 0.05226, 0.05546],
  },
];

it('the intake downscale is the app one', () => {
  expect(MAX_PX).toBe(APP_MAX_PX);
});

// the ledger rows of the continuity tests were measured by the reader card-rel-v1: its pinned copy reproduces them
const LEDGER_READER = {
  measure: measureCard,
  measureVersion: MEASURE_VERSION_V1,
};

describe.skipIf(!present)('APC_0056 + APC_0060', () => {
  const cache = memoryCache();
  const run = (
    b: (typeof BASES)[number],
    reader: Partial<typeof LEDGER_READER> = {},
  ): PhotoReading[] =>
    PHOTOS.map((name) => {
      const bytes = new Uint8Array(
        readFileSync(resolve(ROOT, 'data/photos', name)),
      );
      const photo = card.photos.find((p) => p.name === name)!;
      return intakePhoto(card, photo, bytes, {
        plan,
        cache,
        bases: { whiteBase: b.whiteBase, blackBase: b.blackBase },
        ...reader,
      });
    });
  // lazy: a skipped describe still runs its body, which must not read the photos
  let memo:
    { b: (typeof BASES)[number]; readings: PhotoReading[] }[] | undefined;
  const runsOf = () => (memo ??= BASES.map((b) => ({ b, readings: run(b) })));
  // the detector as it was at c8d0bf1^ (frozen test-only copy), through the same intake
  const detectPre = (
    image: Parameters<typeof detectCardPre>[0],
    layout: Parameters<typeof detectCardPre>[1],
  ): PhotoDetection => {
    const d = detectCardPre(image, layout);
    return {
      ...d,
      corners: d.corners && (d.corners.map(fromDetector) as Corners),
      candidate: undefined,
    };
  };
  const runPre = (): PhotoReading[] =>
    PHOTOS.map((name) =>
      intakePhoto(
        card,
        card.photos.find((p) => p.name === name)!,
        new Uint8Array(readFileSync(resolve(ROOT, 'data/photos', name))),
        {
          plan,
          detect: detectPre,
          detectorVersion: DETECTOR_VERSION_PRE_C8D0BF1,
          ...LEDGER_READER,
          bases: BASES[0],
        },
      ),
    );

  it("both photos are accepted and read with the cell's own strips (the registry's assigned references)", () => {
    for (const r of runsOf()[0].readings) {
      expect(r.status).toBe('accepted');
      expect(r.method).toBe('kw');
      expect(r.cells.length).toBeGreaterThanOrEqual(14);
      for (const c of r.cells) {
        const reg = card.regions!.find((x) => x.regionId === c.regionId)!;
        expect(`strip${c.stripK}`).toBe(reg.assignedRefs!.k);
        expect(`strip${c.stripW}`).toBe(reg.assignedRefs!.w);
      }
    }
    // the cache served the second and third base set
    expect(runsOf()[1].readings.every((r) => r.cacheHit)).toBe(true);
    expect(runsOf()[2].readings.every((r) => r.cacheHit)).toBe(true);
  });

  it('targets and mask are byte-identical for the owner, generic and sentinel bases while lin differs', () => {
    const built = runsOf().map((r) => buildTargets(card, r.readings));
    for (const b of built.slice(1)) {
      expect(b.targetsJson).toBe(built[0].targetsJson);
      expect(b.maskJson).toBe(built[0].maskJson);
      expect(b.targetsSha256).toBe(built[0].targetsSha256);
      expect(b.maskSha256).toBe(built[0].maskSha256);
    }
    expect(runsOf()[1].readings[0].fitInput.lin).not.toEqual(
      runsOf()[0].readings[0].fitInput.lin,
    );
    expect(runsOf()[2].readings[0].fitInput.lin).not.toEqual(
      runsOf()[0].readings[0].fitInput.lin,
    );
    console.log(
      `DNG pair targets sha256 ${built[0].targetsSha256} mask sha256 ${built[0].maskSha256}`,
    );
  });

  type Row = {
    print: string;
    photo: string;
    swatch: string;
    detectorVersion?: string;
    measured: { lin: RGB };
    normalisation?: { method: string; whiteBase: RGB; blackBase: RGB };
  };
  const ledger = JSON.parse(
    readFileSync(resolve(ROOT, 'data/measurements/measurements.json'), 'utf8'),
  ) as Row[];

  /** rel recomputed from the ledger rows (lin, whiteBase, blackBase) against the intake's rel, floor channels excepted */
  function continuity(readings: PhotoReading[], detectorVersion: string) {
    let compared = 0;
    let floored = 0;
    let missing = 0;
    let worst = 0;
    const bad: string[] = [];
    for (const r of readings)
      for (const c of r.cells) {
        const row = ledger.find(
          (x) =>
            x.print === 'P3C calibration card (Dec 13)' &&
            x.photo === r.photo &&
            x.swatch === `cell ${c.planIndex + 1}` &&
            x.detectorVersion === detectorVersion,
        );
        if (!row?.normalisation || row.normalisation.method !== 'kw') {
          missing++;
          continue;
        }
        const { whiteBase: bW, blackBase: bK } = row.normalisation;
        for (let k = 0; k < 3; k++) {
          const lin = row.measured.lin[k];
          if (lin <= 1e-5 * (1 + 1e-12)) {
            floored++;
            continue;
          }
          const d = Math.abs((lin - bK[k]) / (bW[k] - bK[k]) - c.rel[k]);
          worst = Math.max(worst, d);
          compared++;
          if (!(d <= 1e-9))
            bad.push(`${r.photo} cell${c.planIndex + 1} ch${k}`);
        }
      }
    return { compared, floored, missing, worst, bad };
  }
  const line = (label: string, c: ReturnType<typeof continuity>) =>
    `ledger continuity (${label}): ${c.compared} channels compared, ${c.floored} at the floor skipped, ${c.missing} cells without a ledger row, max |rel difference| ${c.worst.toExponential(2)}, ${c.bad.length} above 1e-9`;

  it('ledger continuity (plan 3.6a): with the frozen c8d0bf1^ detector the intake reproduces the old ledger rows to 1e-9', () => {
    const c = continuity(runPre(), 'back-lit-dll-2026-12-15-pre-c8d0bf1');
    console.log(line('frozen c8d0bf1^ detector vs the old rows', c));
    expect(c.missing).toBe(0);
    expect(c.bad).toEqual([]);
    expect(c.compared).toBeGreaterThan(80);
  });

  it('ledger continuity: the current detector reproduces the current-detector rows to 1e-9', () => {
    const c = continuity(
      run(BASES[0], LEDGER_READER),
      'back-lit-dll-2026-12-15-gn-converged',
    );
    console.log(line('current detector vs the current rows', c));
    expect(c.missing).toBe(0);
    expect(c.bad).toEqual([]);
  });

  it('drift check, reported only: the current detector against the old rows (commit c8d0bf1 moved the readings)', () => {
    const c = continuity(
      run(BASES[0], LEDGER_READER),
      'back-lit-dll-2026-12-15-pre-c8d0bf1',
    );
    console.log(
      line('current detector vs the old rows, reported not asserted', c),
    );
    expect(c.missing).toBe(0);
    expect(Number.isFinite(c.worst)).toBe(true);
  });
});
