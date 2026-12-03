// Raw readings of the v3 features (WS3). No normalisation happens here: WS5 pairs the readings with their
// references. Frozen at gate G1 (box positions, p30 statistic, click scheme); only bug fixes after that.
import { fitCamera, projectQuad } from './camera';
import { layoutBoxes } from './layout';
import { qualityV3 } from './quality';
import { quadPixels, statOf } from './sample';
import type {
  FeatureBox,
  MeasuredV3,
  PlateV3Plan,
  RawReading,
  V3Photo,
} from './types';

/** Number of clicks the scheme asks for. */
export const CLICKS_REQUIRED: Record<'F' | 'T', number> = { F: 6, T: 10 };

/** Measure one v3 photo: fit the camera from the clicks, project every box, read it. */
export function measureV3(
  plan: PlateV3Plan,
  photo: V3Photo,
  opts: {
    /**
     * 'pinhole' (default): square pixels, principal point at the image centre; steadier with few clicks.
     * 'dlt': the free 11-parameter camera, for cropped photos.
     */
    camera?: 'pinhole' | 'dlt';
  } = {},
): MeasuredV3 {
  const camera = fitCamera(
    photo.clicks,
    opts.camera === 'dlt'
      ? undefined
      : {
          principal: { x: photo.image.width / 2, y: photo.image.height / 2 },
        },
  );
  const features: (FeatureBox & { id: string })[] = layoutBoxes(
    plan,
    photo.id,
    camera,
  );
  const readings: RawReading[] = features.map((f) => {
    const px = quadPixels(photo.image, projectQuad(camera, f.corners3d));
    const s = statOf(px, f.stat, photo.raw);
    return {
      id: f.id,
      lin: s.lin,
      n: s.n,
      clipFrac: s.clipFrac,
      crushFrac: s.crushFrac,
      spread: s.spread,
    };
  });
  const issues = qualityV3(plan, photo, camera, features, readings);
  return { camera, readings, features, issues, raw: photo.raw };
}

/**
 * Per-unit vertical light ratio from the pins: the pin's mid-height reading over its low reading (the role of
 * the banded plate's verticalCorrection), averaged over the pins on either side of the unit, per channel.
 * Multiply a reading taken at z 5-7 by this to bring it to the wall's height (z 9.5-11.5).
 */
export function verticalRatio(
  readings: RawReading[],
  unit: number,
): [number, number, number] | undefined {
  const get = (kind: string, k: number) =>
    readings.find((r) => r.id === `F:${kind}:${k}`);
  const out: number[][] = [];
  for (const k of [unit, unit + 1]) {
    const m = get('pinMid', k),
      l = get('pinLow', k);
    if (m && l && m.n && l.n && l.lin.every((v) => v > 0))
      out.push(m.lin.map((v, c) => v / l.lin[c]));
  }
  if (!out.length) return undefined;
  return [0, 1, 2].map(
    (c) => out.reduce((s, r) => s + r[c], 0) / out.length,
  ) as [number, number, number];
}
