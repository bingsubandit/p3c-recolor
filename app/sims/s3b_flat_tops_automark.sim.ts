// Validation of the automatic marking of the flat top print (flatAutoMark.ts; READOUT-FREEZE.md, AMENDMENT2) on
// synthetic photos with known corners: the corner error made against the error the two rounds report.
//   cd app && REPEATS=240 npx vitest run -c sims/vitest.sims.config.ts sims/s3b_flat_tops_automark.sim.ts
import { expect, it } from 'vitest';
import { autoMark } from '../src/lib/calibration/tops/flatAutoMark';
import {
  cornerError,
  randomScene,
  renderAuto,
} from '../src/lib/calibration/tops/flatAutoSynth';
import { narrowWindows } from '../src/lib/calibration/tops/flatReadout';
import { clickSigma } from '../src/lib/calibration/tops/topsReadout';
import { rng } from '../src/lib/calibration/tops/topsSynth';
import type { Corners } from '../src/lib/calibration/cardMeasure';
import { containmentZ } from '../src/lib/calibration/guards';

const REPEATS = Number(process.env.REPEATS ?? 240);
const SEED = Number(process.env.SEED ?? 1000);

it(`automatic marking of ${REPEATS} synthetic photos`, () => {
  const rows: (ReturnType<typeof cornerError> & {
    k: number;
    scene: ReturnType<typeof randomScene>;
    reported: number;
  })[] = [];
  let failed = 0,
    narrow = 0;
  for (let k = 0; k < REPEATS; k++) {
    const rnd = rng(SEED + k);
    const scene = randomScene(rnd, k);
    const shot = renderAuto(scene, rnd);
    let mark;
    try {
      mark = autoMark(shot.image, shot.lens);
    } catch (e) {
      failed++;
      console.log('photo', k, (e as Error).message);
      continue;
    }
    const clicks = {
      first: mark.rounds[0] as Corners,
      repeat: mark.rounds[1] as Corners,
    };
    if (narrowWindows(clicks).length) narrow++;
    const e = cornerError(mark.rounds, shot.corners);
    const reported = clickSigma(clicks).sigmaMean;
    rows.push({ k, scene, ...e, reported });
  }
  const show = (name: string, set: typeof rows) => {
    if (!set.length) return;
    const rms = (v: number[]) =>
      Math.sqrt(v.reduce((s, x) => s + x, 0) / v.length);
    const q = (v: number[], p: number) =>
      [...v].sort((a, b) => a - b)[Math.floor(p * (v.length - 1))];
    const made = rms(set.map((r) => r.meanSq)),
      said = rms(set.map((r) => r.reported ** 2));
    const z = containmentZ(58);
    console.log(
      `${name.padEnd(14)} n ${set.length}  made ${made.toFixed(3)} px  reported ${said.toFixed(3)} px  made/reported ${(made / said).toFixed(2)}` +
        `  worst corner median ${q(
          set.map((r) => r.worst),
          0.5,
        ).toFixed(2)} 95% ${q(
          set.map((r) => r.worst),
          0.95,
        ).toFixed(2)} max ${q(
          set.map((r) => r.worst),
          1,
        ).toFixed(2)}` +
        `  photos with a corner off by more than z*reported (z ${z.toFixed(2)}): ${set.filter((r) => r.worst > z * r.reported).length}`,
    );
  };
  console.log(`failed ${failed} of ${REPEATS}, geometry guard fails ${narrow}`);
  show('all', rows);
  show(
    'smooth edges',
    rows.filter((r) => !r.scene.rough),
  );
  show(
    'rough edges',
    rows.filter((r) => r.scene.rough > 0),
  );
  show(
    'wander < 1 mm',
    rows.filter((r) => r.scene.rough && r.scene.roughStep < 1),
  );
  show(
    'wander 1-2 mm',
    rows.filter(
      (r) => r.scene.rough && r.scene.roughStep >= 1 && r.scene.roughStep < 2,
    ),
  );
  show(
    'wander 2-3 mm',
    rows.filter((r) => r.scene.rough && r.scene.roughStep >= 2),
  );
  show(
    'no lens',
    rows.filter((r) => !r.scene.lens),
  );
  show(
    'lens',
    rows.filter((r) => r.scene.lens),
  );
  show(
    'blur > 1.5',
    rows.filter((r) => r.scene.blur > 1.5),
  );
  show(
    'gradient',
    rows.filter((r) => r.scene.gradient > 0),
  );
  expect(failed).toBe(0);
});
