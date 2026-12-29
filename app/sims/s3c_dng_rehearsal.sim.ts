// Synthetic DNG files of the see-through session, to run s3c_plate_run.sim.ts and s3c_finite_run.sim.ts on their real
// file path (Amendment 2 of project/research/s3c-prereg-2026-12-24.md). Writes DIR/1.dng .. 9.dng and manifest.json
// (rehearsal, clicks included), and DIR/cal.json, a stand-in calibration: the app's own estimate. No photo is read.
// Run from app/: DIR=<scratch folder> npx vitest run -c sims/vitest.sims.config.ts sims/s3c_dng_rehearsal.sim.ts
import { it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeDng } from '../tests/helpers/dngWriter';
import { materialsOf, transmissionAt } from '../src/lib/benchmark/s3cModel';
import { PIECES } from '../src/lib/benchmark/s3cPlate';
import { plateSession } from '../src/lib/calibration/s3c/s3cPlateSynth';
import type { RGB } from '../src/lib/color';
import { estimate } from './lib/s3cPlateSteps';
import { tracePiece } from './lib/s3cFiniteSteps';

// XYZ (D65) to linear sRGB: with this camera matrix and a D65 white the decoded values are the written ones
const XYZ_TO_SRGB = [
  3.2404542, -1.5371385, -0.4985314, -0.969266, 1.8760108, 0.041556, 0.0556434,
  -0.2040259, 1.0572252,
];
const WHITE = 65535;
// OpcodeList3 with one required TrimBounds, which the decoder cannot apply: photo 1 must print a warning and still count
const TRIM = [
  0, 0, 0, 1, 0, 0, 0, 6, 1, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 16,
].concat(new Array(16).fill(0));

it('synthetic DNG session', () => {
  const dir = process.env.DIR!;
  mkdirSync(dir, { recursive: true });
  const e = estimate();
  const rd: RGB = [0.72, 0.7, 0.66];
  const mats = materialsOf(
    { muaClear: 0.02, musClear: 0.45, tint: 1.3 },
    e.hex,
    { cyan: e.today.cyan, white: e.today.white },
  );
  const truth = new Map(
    PIECES.map((p) => [p.id, tracePiece(mats, p, rd, 200_000, 500_000)]),
  );
  const { manifest, images } = plateSession({
    refl: (id, over) => truth.get(id)![over],
    T: (id) => transmissionAt(truth.get(id)!.T, rd),
    rd,
  });
  const photos = manifest.photos.map((p, i) => {
    const { width, height, dataF32 } = images.get(p.id)!;
    const file = `${i + 1}.dng`;
    writeFileSync(
      join(dir, file),
      new Uint8Array(
        writeDng({
          width,
          height,
          layout: 'linear',
          precision: 16,
          rowsPerStrip: 64,
          white: WHITE,
          neutral: [1, 1, 1],
          cm1: XYZ_TO_SRGB,
          cm2: XYZ_TO_SRGB,
          extra: i === 0 ? [[51022, 7, TRIM]] : [],
          value: (x, y, c) =>
            Math.round(
              WHITE *
                Math.min(1, Math.max(0, dataF32![4 * (y * width + x) + c])),
            ),
        }),
      ),
    );
    return { ...p, file };
  });
  writeFileSync(
    join(dir, 'manifest.json'),
    JSON.stringify({ ...manifest, rehearsal: true, photos }) + '\n',
  );
  const k = e.today.cyan;
  writeFileSync(
    join(dir, 'cal.json'),
    JSON.stringify({ filaments: [k, k, k, k, e.today.white] }) + '\n',
  );
}, 600_000);
