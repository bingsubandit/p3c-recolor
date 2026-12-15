// Integration of the target build on the real Dec 13 card photos (APC_0056 + APC_0060, 28 MB of Git LFS). Skipped
// when the DNGs are absent (CI pulls no photos): run it locally after
//   git lfs pull --include="data/photos/APC_0056.dng,data/photos/APC_0060.dng"
// Prints the target and mask hashes and the ledger continuity result, never a colour value.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { planCard } from '../calibration/card';
import type { RGB } from '../color';
import { MAX_PX as APP_MAX_PX } from '../../components/PhotoMarker';
import { MAX_PX, intakePhoto, type PhotoReading } from './intake';
import { loadRegistry } from './registry';
import { memoryCache } from './registrationCache';
import { buildTargets } from './targets';

const ROOT = resolve(__dirname, '../../../..');
const PHOTOS = ['APC_0056.dng', 'APC_0060.dng'];
const present = PHOTOS.every((n) => {
  const p = resolve(ROOT, 'data/photos', n);
  // an LFS pointer file is about 130 bytes
  return existsSync(p) && statSync(p).size > 1_000_000;
});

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

describe.skipIf(!present)('APC_0056 + APC_0060', () => {
  const cache = memoryCache();
  const run = (b: (typeof BASES)[number]): PhotoReading[] =>
    PHOTOS.map((name) => {
      const bytes = new Uint8Array(
        readFileSync(resolve(ROOT, 'data/photos', name)),
      );
      const photo = card.photos.find((p) => p.name === name)!;
      return intakePhoto(card, photo, bytes, {
        plan,
        cache,
        bases: { whiteBase: b.whiteBase, blackBase: b.blackBase },
      });
    });
  const runs = BASES.map((b) => ({ b, readings: run(b) }));

  it("both photos are accepted and read with the cell's own strips (the registry's assigned references)", () => {
    for (const r of runs[0].readings) {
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
    expect(runs[1].readings.every((r) => r.cacheHit)).toBe(true);
    expect(runs[2].readings.every((r) => r.cacheHit)).toBe(true);
  });

  it('targets and mask are byte-identical for the owner, generic and sentinel bases while lin differs', () => {
    const built = runs.map((r) => buildTargets(card, r.readings));
    for (const b of built.slice(1)) {
      expect(b.targetsJson).toBe(built[0].targetsJson);
      expect(b.maskJson).toBe(built[0].maskJson);
      expect(b.targetsSha256).toBe(built[0].targetsSha256);
      expect(b.maskSha256).toBe(built[0].maskSha256);
    }
    expect(runs[1].readings[0].fitInput.lin).not.toEqual(
      runs[0].readings[0].fitInput.lin,
    );
    expect(runs[2].readings[0].fitInput.lin).not.toEqual(
      runs[0].readings[0].fitInput.lin,
    );
    console.log(
      `DNG pair targets sha256 ${built[0].targetsSha256} mask sha256 ${built[0].maskSha256}`,
    );
  });

  it('ledger continuity (plan 3.6a): rel from the ledger rows (lin, whiteBase, blackBase) equals the new rel to 1e-9, floor channels excepted', () => {
    const rows = JSON.parse(
      readFileSync(
        resolve(ROOT, 'data/measurements/measurements.json'),
        'utf8',
      ),
    ) as {
      print: string;
      photo: string;
      swatch: string;
      detector?: string;
      measured: { lin: RGB };
      normalisation?: { method: string; whiteBase: RGB; blackBase: RGB };
    }[];
    let compared = 0;
    let floored = 0;
    let missing = 0;
    let worst = 0;
    const bad: string[] = [];
    for (const r of runs[0].readings) {
      for (const c of r.cells) {
        const row = rows.find(
          (x) =>
            x.print === 'P3C calibration card (Dec 13)' &&
            x.photo === r.photo &&
            x.swatch === `cell ${c.planIndex + 1}` &&
            x.detector === 'back-lit (DLL), Dec 15',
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
          const rel = (lin - bK[k]) / (bW[k] - bK[k]);
          const d = Math.abs(rel - c.rel[k]);
          worst = Math.max(worst, d);
          compared++;
          if (!(d <= 1e-9))
            bad.push(`${r.photo} cell${c.planIndex + 1} ch${k}`);
        }
      }
    }
    console.log(
      `ledger continuity: ${compared} channels compared, ${floored} at the floor skipped, ${missing} cells without a ledger row, max |rel difference| ${worst.toExponential(2)}, ${bad.length} above 1e-9`,
    );
    expect(missing).toBe(0);
    expect(bad).toEqual([]);
    expect(compared).toBeGreaterThan(80);
  });
});
