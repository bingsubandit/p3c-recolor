import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { cmykwPlan } from '../tests/helpers/simObsV3';
it('recipes', () => {
  const p: any = cmykwPlan();
  appendFileSync(
    process.env.OUT!,
    `== ${process.env.GEO} units ${p.units.length}\n` +
      p.units
        .map((u: any) => JSON.stringify(u.recipe ?? u))
        .map((s: string) => s.slice(0, 120))
        .join('\n') +
      '\n',
  );
});
