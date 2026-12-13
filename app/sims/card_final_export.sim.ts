// Exports the default-set card exactly as Calibrate -> Download card does (planCard() for the active set, then
// buildCardPrint) plus the layout the front-view renderer reads (project/test-prints/card/render_card.py).
// Run: SIM_OUT=<dir> npx vitest run -c sims/vitest.sims.config.ts sims/card_final_export.sim.ts
import { it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildCardPrint,
  cardLegendMarkdown,
  CARD,
  planCard,
} from '../src/lib/calibration/card';

it('card 3mf', async () => {
  const out = process.env.SIM_OUT!;
  fs.mkdirSync(out, { recursive: true });
  const plan = planCard();
  const { bytes } = await buildCardPrint(plan);
  fs.writeFileSync(path.join(out, 'p3c_calibration_card.3mf'), bytes);
  fs.writeFileSync(path.join(out, 'legend.md'), cardLegendMarkdown(plan));
  const cells = plan.nubs.slice(0, plan.cells).map((n) => ({
    index: n.index + 1,
    label: n.label,
    hex: n.hex,
    x0: n.u0,
    x1: n.u1,
    z0: plan.height - n.v1,
    z1: plan.height - n.v0,
  }));
  const strips = plan.strips.map((s) => ({
    kind: s.kind,
    x0: s.u0,
    x1: s.u1,
  }));
  fs.writeFileSync(
    path.join(out, 'layout.json'),
    JSON.stringify({ depth: CARD.depth, cells, strips }, null, 1),
  );
  console.log(
    'card',
    plan.width,
    plan.height,
    plan.cells,
    'depth',
    CARD.depth,
    'foot',
    plan.footWidth,
    plan.footDepth,
  );
});
