// Dec 13 card, APC_0056 and APC_0060 re-read with the CURRENT detector (c8d0bf1 and later), for the ledger
// (data/measurements/scripts/card_dec13_ledger_current.py). Writes, under CARD/intake: measured-current.json
// (intake bases), measured-e2c-bases-current.json (E2c bases) and intake-current.json (guards, unreadable cells).
// Run: PHOTOS=../data/photos/APC_0056.dng,../data/photos/APC_0060.dng CARD=../project/test-prints/card-2026-12-13
//   npx vitest run -c sims/vitest.sims.config.ts sims/card_ledger_current.sim.ts
import { it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { planCard } from '../src/lib/calibration/card';
import { measureCard, type Corners } from '../src/lib/calibration/cardMeasure';
import { detectInPhoto, layoutOf } from '../src/lib/calibration/cardDetectJob';
import { decodeDngPhoto, DETECTOR_VERSION } from '../src/lib/benchmark/intake';

it('ledger rows, current detector', () => {
  const dir = process.env.CARD!;
  const plan = planCard();
  // the intake bases of the ledger rows (owner fit), as stored in their normalisation block
  const owner = {
    whiteBase: [0.85, 0.85, 0.85] as [number, number, number],
    blackBase: [
      0.022130393994111906, 0.022258071194843496, 0.025456632255558668,
    ] as [number, number, number],
  };
  const e2c = {
    whiteBase: [0.85, 0.85, 0.85] as [number, number, number],
    blackBase: [0.02, 0.02, 0.02] as [number, number, number],
  };
  const a: unknown[] = [];
  const b: unknown[] = [];
  const info: unknown[] = [];
  for (const p of process.env.PHOTOS!.split(',')) {
    const { image } = decodeDngPhoto(new Uint8Array(readFileSync(p)));
    const det = detectInPhoto(image, layoutOf(plan));
    const shot = { image, corners: det.corners as Corners, cornerCov: det.cov };
    const m1 = measureCard(shot, plan, owner);
    const m2 = measureCard(shot, plan, e2c);
    a.push({ photo: basename(p), nubs: m1.nubs });
    b.push({ photo: basename(p), nubs: m2.nubs });
    info.push({
      photo: basename(p),
      detectorVersion: DETECTOR_VERSION,
      confidence: det.confidence,
      corners: det.corners,
      guards: m1.guards,
      unreadable: [...m1.unreadable.entries()],
      refusal: m1.refusal ?? null,
    });
  }
  const w = (f: string, v: unknown) =>
    writeFileSync(`${dir}/intake/${f}`, `${JSON.stringify(v)}\n`);
  w('measured-current.json', a);
  w('measured-e2c-bases-current.json', b);
  w('intake-current.json', {
    plan: plan.nubs.map((n) => n.label),
    intake: info,
  });
});
