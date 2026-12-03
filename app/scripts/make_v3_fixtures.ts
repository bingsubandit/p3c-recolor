// Writes synthetic v3 photo fixtures to tests/fixtures/files/: JPEGs of the F and T photos of piece A of the CMYKW plate, a
// JSON of their click coordinates and truth readings, and the cached kernel predictions the truth came from.
// Run: a throwaway vitest file that does `await import('../scripts/make_v3_fixtures')` (the plan comes from plate.ts, which
// needs vite's asset imports, so plain tsx cannot load it); about a minute, the kernel runs at 20000 photons per channel.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { RGB } from '../src/lib/color';
import { cameraCentre } from '../src/lib/calibration/v3/camera';
import {
  cameraFor,
  cmykwPlan,
  jpegBytes,
  renderV3,
} from '../tests/helpers/synthV3';
import {
  cachedPredictor,
  kernelPredictor,
  truthColours,
  truthReadings,
} from '../tests/helpers/synthV3Truth';

const out = fileURLToPath(new URL('../tests/fixtures/files/', import.meta.url));
mkdirSync(out, { recursive: true });

// A truth model drawn around plausible values (C, M, Y, K, W; per-channel mu_t in 1/mm and albedo)
const filaments = [
  { mut: [6, 9, 14], alb: [0.35, 0.93, 0.96] },
  { mut: [12, 6, 10], alb: [0.96, 0.3, 0.88] },
  { mut: [9, 10, 5], alb: [0.97, 0.95, 0.4] },
  { mut: [45, 45, 45], alb: [0.08, 0.08, 0.08] },
  { mut: [25, 25, 25], alb: [0.995, 0.994, 0.99] },
] as { mut: RGB; alb: RGB }[];
const store: Record<string, RGB> = {};
const predict = cachedPredictor(
  kernelPredictor({ filaments, ri: 0.6, photons: 20000, seed: 11 }),
  store,
);
const plan = cmykwPlan();
// the truth sees the same cameras the renderer photographs with
const cameras = {
  F: cameraCentre(cameraFor(plan, 'F', {}, 1600).cam),
  T: cameraCentre(cameraFor(plan, 'T', {}, 1600).cam),
};
const colours = truthColours(plan, predict, { cameras });

const meta: Record<string, unknown> = {
  plan: 'CMYKW skin 0.42, piece A (0)',
  piece: 0,
  width: 1600,
  cameras,
};
for (const photo of ['F', 'T'] as const) {
  const r = renderV3(plan, photo, colours, {
    width: 1600,
    gamma: 1.1,
    gain: [1.05, 1, 0.95],
    gradient: [0.95, 1.05],
    vertical: 0.005,
    blur: 0.8,
    noise: 0.008,
    quantize: true,
    seed: photo === 'F' ? 1 : 2,
    clickNoisePx: 0.5,
  });
  const bytes = jpegBytes(r.image, 92);
  writeFileSync(`${out}synth_v3_${photo}.jpg`, bytes);
  meta[photo] = {
    clicks: r.clicks,
    truth: Object.fromEntries(truthReadings(plan, photo, colours, 0)),
    gamma: 1.1,
    gain: [1.05, 1, 0.95],
  };
  console.log(photo, bytes.length);
}
writeFileSync(`${out}synth_v3_truth.json`, JSON.stringify(meta));
writeFileSync(`${out}synth_v3_predictions.json`, JSON.stringify(store));
console.log('predictions', Object.keys(store).length);
