// The card the app gives users today (planCard() of the default set, with the front tab), as numbers for the renderer's
// detection pilot (tools/cardrender/detect).
// Run: OUT=<file.json> npx vitest run -c sims/vitest.sims.config.ts sims/card_plan_dump.sim.ts
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { planCard } from '../src/lib/calibration/card';
import { cardSizes } from '../src/lib/calibration/cardDesigns';
import { tabOutline } from '../src/lib/calibration/cardFrontMark';

it('card plan dump', () => {
  const p = planCard();
  const size = cardSizes(p.design);
  writeFileSync(
    process.env.OUT!,
    `${JSON.stringify({
      design: p.design,
      planId: p.planId,
      width: p.width,
      height: p.height,
      size,
      tab: tabOutline(size),
      baseSlot: p.baseSlot,
      strips: p.strips.map((s) => ({ kind: s.kind, u0: s.u0, u1: s.u1 })),
      cells: p.nubs.slice(0, p.cells).map((n) => ({
        u0: n.u0,
        u1: n.u1,
        v0: n.v0,
        v1: n.v1,
        slots: n.recipe.slots,
        ratios: n.recipe.ratios,
      })),
      blanks: p.blanks,
    })}\n`,
  );
});
