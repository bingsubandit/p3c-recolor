// The card the app gives users today (planCard() of the default set, with the front tab), as numbers for the
// renderer (tools/cardrender/card.json), and, with ALL set, the cards of the other widths the finder's rendered scenes
// have (tools/cardrender/detect/cards.json), keyed by the filaments planCard was given.
// Run: OUT=<file.json> ALL=<cards.json> npx vitest run -c sims/vitest.sims.config.ts sims/card_plan_dump.sim.ts
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { planCard } from '../src/lib/calibration/card';
import { cardSizes } from '../src/lib/calibration/cardDesigns';
import { tabOutline } from '../src/lib/calibration/cardFrontMark';

// one set of filaments per width: 2 x 1 (one row), then 2, 3, 4, 5, 6 and 7 columns of two rows
const OTHERS = ['1', '12', '123', '125', '1234', '1235', '1245'];

function numbers(filaments?: string) {
  const p = planCard(filaments ? [...filaments].map(Number) : undefined);
  const size = cardSizes(p.design);
  return {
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
  };
}

it('card plan dump', () => {
  writeFileSync(process.env.OUT!, `${JSON.stringify(numbers())}\n`);
  if (process.env.ALL)
    writeFileSync(
      process.env.ALL,
      `${JSON.stringify(Object.fromEntries(OTHERS.map((k) => [k, numbers(k)])))}\n`,
    );
});
