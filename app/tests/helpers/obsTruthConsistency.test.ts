// The WS5 observation builder and the WS6 truth table state the plate's geometry independently (the renderer
// must not import WS5's table). This test builds observations and truth surfaces from the same plan and cameras
// and checks that every observation, and each of its references, describes the surface the truth paints.
import { describe, expect, it } from 'vitest';
import { cameraCentre } from '../../src/lib/calibration/v3/camera';
import { layoutBoxes } from '../../src/lib/calibration/v3/layout';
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
): MeasuredV3 {
  const { cam } = sceneCamera(plan, photo, { yawDeg });
  const boxes = layoutBoxes(plan, photo);
  return {
    camera: cam,
    features: boxes,
    issues: [],
    readings: boxes.map((b) => {
      const dark =
        b.feature === 'refK' ||
        b.feature === 'baseK' ||
        (b.feature === 'wedgeK' && b.tile === 0);
      const v = dark ? 0.02 : 0.5;
      return {
        id: b.id,
        lin: [v, v, v],
        n: 100,
        clipFrac: 0,
        crushFrac: 0,
        spread: 0.01,
      };
    }),
  };
}

/** Truth surface ids of an observation's K and W references (clean readings: the own unit's). */
function refIds(plan: PlateV3Plan, o: ObservationV2): [string, string] {
  const solo = (slot: number) =>
    plan.units.findIndex(
      (u) => u.recipe.slots.length === 1 && u.recipe.slots[0] === slot,
    );
  const [, , a] = o.id.split(':');
  switch (o.feature) {
    case 'wall':
    case 'skinK':
    case 'skinW':
      return [`F:refK:${o.unit}`, `F:refW:${o.unit}`];
    case 'roofF':
      return [`F:roofF:${solo(plan.refK)}`, `F:roofF:${solo(plan.refW)}`];
    case 'top':
    case 'roofT':
      return [`T:baseK:${o.unit}`, `T:refW:${o.unit}`];
    case 'wedgeK':
    case 'wedgeW':
      return [`T:wedgeK:${a}:0`, `T:wedgeW:${a}:0`];
    default:
      throw new Error(`unexpected feature ${o.feature}`);
  }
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
      const cameras: TruthOpts['cameras'] = {
        F: cameraCentre(F.camera),
        T: cameraCentre(T.camera),
      };
      const { obs, dropped } = buildObservationsV3(plan, { F, T });
      expect(dropped).toEqual([]);
      expect(obs.length).toBeGreaterThan(150);
      for (const o of obs) {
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
          expect(ref.geometry, `${o.id} ref ${id}`).toEqual(t.geometry);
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
    // the T camera looks straight down from y = 30, behind the unit row: the roof sees it 45+ degrees above its
    // normal, the top sees it leaning back, and the wedge strip (y about 50) sees it leaning to the front
    expect(g('T:roofT:3').psi).toBeLessThan(-45);
    expect(g('T:roofT:3').psi).toBeGreaterThan(-50);
    expect(g('T:top:3').psi).toBeLessThan(0);
    expect(g('T:wedgeK:0:2').psi).toBeGreaterThan(0);
  });
});
