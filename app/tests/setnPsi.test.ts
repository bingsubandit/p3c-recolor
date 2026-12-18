// The camera angles of stage 3B computed from the registered cameras (sims/setnPsiLib.ts, Amendment 8 (5c)): a fixed rule,
// no choice. Synthetic cameras of known elevation and tilt; no photo.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lookAt, cmykwPlan, pieceFrame } from '../src/lib/calibration/v3/synth';
import type { CameraModel, V3 } from '../src/lib/calibration/v3/types';
import { psiFromEnv } from '../sims/setnPredictLib';
import { elevationDeg, psiFromCameras, psiOfPhoto } from '../sims/setnPsiLib';

const plan = cmykwPlan();
/** A camera at distance 300 mm from the piece's target at elevation e (degrees from the front horizontal), yawed by `yaw`. */
function at(view: 'F' | 'T', piece: number, e: number, yaw = 0): CameraModel {
  const T = pieceFrame(plan, view, piece).target;
  const r = (e * Math.PI) / 180,
    y = (yaw * Math.PI) / 180;
  const pos: V3 = [
    T[0] + 300 * Math.cos(r) * Math.sin(y),
    T[1] - 300 * Math.cos(r) * Math.cos(y),
    T[2] + 300 * Math.sin(r),
  ];
  const cam = lookAt(
    pos,
    T,
    2000,
    1200,
    900,
    view === 'T' ? [0, 1, 0] : [0, 0, 1],
  );
  cam.principal = { x: 600, y: 450 };
  return cam;
}

describe('psi from the registered cameras', () => {
  it('F: the camera elevation; T: the tilt from vertical; the angle is measured in the cross-section plane (y, z)', () => {
    expect(
      elevationDeg(plan, { view: 'F', piece: 0, camera: at('F', 0, 15) }),
    ).toBeCloseTo(15, 6);
    // yaw puts the camera off the (y, z) plane: the rule measures the angle of the projection into it, atan(tan e / cos yaw)
    expect(
      psiOfPhoto(plan, { view: 'F', piece: 0, camera: at('F', 0, 15, 25) }),
    ).toBeCloseTo(
      (Math.atan(
        Math.tan((15 * Math.PI) / 180) / Math.cos((25 * Math.PI) / 180),
      ) *
        180) /
        Math.PI,
      6,
    );
    expect(
      psiOfPhoto(plan, { view: 'T', piece: 1, camera: at('T', 1, 80) }),
    ).toBeCloseTo(10, 6);
    expect(
      psiOfPhoto(plan, { view: 'T', piece: 1, camera: at('T', 1, 90.0001) }),
    ).toBeCloseTo(0, 3);
  });

  it('a view takes the median over its accepted photos, rounded to 0.1 degree; no photo gives the nominal 0', () => {
    const cams = [
      { view: 'F' as const, piece: 0, camera: at('F', 0, 12) },
      { view: 'F' as const, piece: 1, camera: at('F', 1, 17.04) },
      { view: 'F' as const, piece: 0, camera: at('F', 0, 30) },
      { view: 'T' as const, piece: 1, camera: at('T', 1, 86) },
    ];
    expect(psiFromCameras(cams, plan)).toEqual({ psiF: 17, psiT: 4 });
    expect(psiFromCameras([], plan)).toEqual({ psiF: 0, psiT: 0 });
  });

  it('ACCEPTED_PHOTOS feeds the prediction sim option; it excludes PSI_F / PSI_T; the default stays nominal', () => {
    const dir = mkdtempSync(join(tmpdir(), 'psi-'));
    const f = join(dir, 'accepted_photos.json');
    writeFileSync(
      f,
      JSON.stringify({
        photos: [{ view: 'F', piece: 0, camera: at('F', 0, 11.26) }],
      }),
    );
    expect(psiFromEnv({ ACCEPTED_PHOTOS: f })).toEqual({ psiF: 11.3, psiT: 0 });
    expect(() => psiFromEnv({ ACCEPTED_PHOTOS: f, PSI_F: '10' })).toThrow();
    expect(psiFromEnv({})).toEqual({ psiF: 0, psiT: 0 });
  });
});
