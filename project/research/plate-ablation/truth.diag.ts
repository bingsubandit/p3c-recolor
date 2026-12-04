import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  cmykwPlan,
} from '../tests/helpers/simObsV3';
import { truthSurface } from '../tests/helpers/synthV3Truth';
import { sceneCentres } from '../tests/helpers/simObsV3';
it('truth', () => {
  const plan: any = cmykwPlan();
  const id = process.env.GEO === 'old' ? 'F:refW:9' : 'F:pin:0';
  const s: any = truthSurface(plan, id, { cameras: sceneCentres(plan) });
  const t = anchorWhite(drawTruth(priorModel(), 5));
  const d = drawTruth(priorModel(), 5);
  appendFileSync(
    process.env.OUT!,
    `${process.env.GEO} anchor surface ${id} recipe ${JSON.stringify(s.recipe)} geo ${JSON.stringify(s.geometry)}\n  W alb before ${d.filaments[4].alb.map((v) => v.toFixed(4))} after ${t.filaments[4].alb.map((v) => v.toFixed(4))} mut ${t.filaments[4].mut.map((v) => v.toFixed(2))}\n`,
  );
});
