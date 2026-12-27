// Reads generated card photos (tools/cardrender) as the app reads a real one: its DNG decode at the photo route's
// size, its card detector and its card measurement, all unchanged. `npx vite-node scripts/cardrender_read.ts --
// IN.dng PREFIX [MAXDIM]` writes PREFIX.json and PREFIX.f32 (linear sRGB, 3 floats per pixel).
import { readFileSync, writeFileSync } from 'node:fs';
import { planCard } from '../src/lib/calibration/card';
import { detectInPhoto, layoutOf } from '../src/lib/calibration/cardDetectJob';
import { measureCard } from '../src/lib/calibration/cardMeasure';
import { decodeDng } from '../src/lib/calibration/raw/dng';
import { applyOrientation } from '../src/lib/calibration/raw/orient';

const args = process.argv.slice(
  process.argv.findIndex((a) => a.endsWith('.dng')),
);
const [src, out] = args;
const maxDim = Number(args[2] ?? 2400);
const bytes = readFileSync(src);
const raw = decodeDng(
  bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer,
  { maxDim },
);
const image = applyOrientation(raw.image, raw.orientation) as typeof raw.image;
const plan = planCard();
const found = detectInPhoto(image, layoutOf(plan));
// the app catches a measurement's own refusal (CardMarker.tsx) and shows its message: keep it as a reason
let read: ReturnType<typeof measureCard> | undefined;
let failed: string | undefined;
if (found.corners)
  try {
    read = measureCard(
      { image, corners: found.corners, cornerCov: found.cov },
      plan,
    );
  } catch (e) {
    failed = (e as Error).message;
  }
const rgb = new Float32Array(image.width * image.height * 3);
for (let p = 0; p < image.width * image.height; p++)
  for (let c = 0; c < 3; c++) rgb[p * 3 + c] = image.dataF32[p * 4 + c];
writeFileSync(`${out}.f32`, Buffer.from(rgb.buffer));
writeFileSync(
  `${out}.json`,
  JSON.stringify({
    w: image.width,
    h: image.height,
    cm: raw.colourMatrix,
    corners: found.corners,
    candidate: found.candidate,
    reasons: failed ? [...found.reasons, failed] : found.reasons,
    read,
  }),
);
