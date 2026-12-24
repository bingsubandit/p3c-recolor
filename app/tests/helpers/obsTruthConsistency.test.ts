// The WS5 observation builder and the WS6 truth table state the plate's geometry independently (the renderer
// must not import WS5's table). This test builds observations and truth surfaces from the same plan and cameras
// and checks that every observation, and each of its references, describes the surface the truth paints.
import { describe, expect, it } from 'vitest';
import { cameraCentre } from '../../src/lib/calibration/v3/camera';
import { layoutBoxes, PIN_OF } from '../../src/lib/calibration/v3/layout';
import { pinPlace } from '../../src/lib/calibration/v3/pins';
import { buildObservationsV3 } from '../../src/lib/calibration/v3/observations';
import { cmykwPlan, sceneCamera } from '../../src/lib/calibration/v3/synth';
import type {
  MeasuredV3,
  ObservationV2,
  PlateV3Plan,
} from '../../src/lib/calibration/v3/types';
import { surfaceId, truthSurface, type TruthOpts } from './synthV3Truth';

function measured(
  plan: PlateV3Plan,
  photo: 'F' | 'T',
  yawDeg?: number,
): MeasuredV3[] {
  return plan.pieces.flatMap((pc, piece) => {
    if (!pc.photos.includes(photo)) return [];
    const { cam } = sceneCamera(plan, photo, { yawDeg, piece });
    const boxes = layoutBoxes(plan, photo, undefined, piece);
    return [
      {
        piece,
        camera: cam,
        features: boxes,
        issues: [],
        readings: boxes.map((b) => {
          const dark =
            (b.feature.startsWith('pin') &&
              pinPlace(plan, b.unit ?? 0).colour === 'K') ||
            (b.feature === 'wedgeK' && b.tile === 0);
          const v = dark ? 0.02 : 0.5;
          return {
            id: b.id,
            lin: [v, v, v] as [number, number, number],
            n: 100,
            clipFrac: 0,
            crushFrac: 0,
            spread: 0.01,
          };
        }),
      },
    ];
  });
}

/**
 * Truth surface ids of an observation's K and W references: the nearest pin of each colour (the geometry is the
 * same for every pin of that kind and colour, up to the psi of its own position).
 */
function refIds(plan: PlateV3Plan, o: ObservationV2): [string, string] {
  const [, , a] = o.id.split(':');
  if (o.feature === 'wedgeK' || o.feature === 'wedgeW')
    return [`T:wedgeK:${a}:0`, `T:wedgeW:${a}:0`];
  const pf = PIN_OF[o.feature]!;
  const photo = o.photo;
  // the pins of the unit's piece, nearest first
  const u = plan.units[o.unit!];
  const mid = u.x0 + plan.geometry.uw / 2;
  const pc = plan.pieces[u.piece];
  const pins = Array.from({ length: pc.pinCount }, (_, j) => pc.pinFirst + j);
  const pick = (colour: 'K' | 'W') =>
    pins
      .filter((k) => pinPlace(plan, k).colour === colour)
      .sort(
        (p, q) =>
          Math.abs(pinPlace(plan, p).x0 - mid) -
          Math.abs(pinPlace(plan, q).x0 - mid),
      )[0];
  const id = (k: number) =>
    pf === 'pinLow' || pf === 'pinMid'
      ? `${photo}:pin:${k}`
      : `${photo}:${pf}:${k}`;
  return [id(pick('K')), id(pick('W'))];
}

describe('observation builder and synthetic truth agree', () => {
  for (const [skin, yaw] of [
    [0.42, undefined],
    [0.84, 12],
  ] as const)
    it(`describe the same surfaces (skin ${skin}, F yaw ${yaw ?? 0})`, () => {
      const plan = cmykwPlan(skin);
      const F = measured(plan, 'F', yaw);
      const T = measured(plan, 'T');
      // each photo shows one piece, taken with its own camera
      const camsOf = (piece: number): TruthOpts['cameras'] => ({
        F: cameraCentre(
          F.find((m) => m.piece === piece)?.camera ?? F[0].camera,
        ),
        T: cameraCentre(
          T.find((m) => m.piece === piece)?.camera ?? T[0].camera,
        ),
      });
      const { obs, dropped } = buildObservationsV3(plan, { F, T });
      expect(dropped).toEqual([]);
      expect(obs.length).toBeGreaterThan(120); // 16 units: 128 observations (was 18 units, 140)
      for (const o of obs) {
        const cameras = camsOf(o.piece!);
        const s = truthSurface(plan, surfaceId(o.id), { cameras });
        expect(s, o.id).toBeDefined();
        expect(o.recipe, o.id).toEqual(s!.recipe);
        expect(o.geometry, o.id).toEqual(s!.geometry);
        expect(o.ref, o.id).not.toBeNull();
        const [k, w] = refIds(plan, o);
        for (const [ref, id] of [
          [o.ref!.k, k],
          [o.ref!.w, w],
        ] as const) {
          const t = truthSurface(plan, id, { cameras })!;
          expect(ref.recipe, `${o.id} ref ${id}`).toEqual(t.recipe);
          if (id.startsWith('F:pin:') && o.feature !== 'wall') {
            // the pin wall is one painted surface seen at the elevation of its wall-height box; a lower patch's
            // reference (z 2 to 4) sees the camera about a degree differently: same surface, psi within 2 degrees
            expect({ ...ref.geometry, psi: 0 }, `${o.id} ref ${id}`).toEqual({
              ...t.geometry,
              psi: 0,
            });
            expect(Math.abs(ref.geometry.psi - t.geometry.psi)).toBeLessThan(2);
          } else expect(ref.geometry, `${o.id} ref ${id}`).toEqual(t.geometry);
        }
      }
    });

  it('uses the physical psi signs: roofs seen from above are negative, a camera behind tilts tops back', () => {
    const plan = cmykwPlan();
    const { obs } = buildObservationsV3(plan, {
      F: measured(plan, 'F'),
      T: measured(plan, 'T'),
    });
    const g = (id: string) => obs.find((o) => o.id === id)!.geometry;
    // the F camera is about 15 degrees up: the front roof (normal 45 degrees up) sees it about 30 degrees below
    expect(g('F:roofF:3').psi).toBeGreaterThan(25);
    expect(g('F:roofF:3').psi).toBeLessThan(35);
    // each T camera looks straight down at the middle of its piece: for piece A (y 8 to 30, camera y = 19) the roof
    // sees it 45+ degrees above its normal and the top, a little in front of the camera, sees it leaning to the
    // front; on the wedge strip the K half (in front of the camera, y < 72) sees it behind and the W half ahead
    expect(g('T:roofT:3').psi).toBeLessThan(-45);
    expect(g('T:roofT:3').psi).toBeGreaterThan(-50);
    expect(g('T:top:3').psi).toBeGreaterThan(0);
    expect(g('T:top:3').psi).toBeLessThan(3);
    expect(g('T:wedgeK:0:2').psi).toBeLessThan(0);
    expect(g('T:wedgeW:0:2').psi).toBeGreaterThan(0);
  });
});
