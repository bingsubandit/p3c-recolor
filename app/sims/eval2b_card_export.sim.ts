// Provisional job-1 evaluation plate (stage 2 S9 part 2, design §3 and §4.3): two cards on one plate, the Dec 13 card
// geometry unchanged (planCardGrid + buildCardsPrint, design CARD_DESIGN_SLOT_V1).
// The 28 recipes are the frozen list (data/benchmark/production/eval-2b/recipes-v1.json: 24 unseen + 4 repeats).
// The 4 optimizer slots are PLACEHOLDERS (the real recipes exist only after S10): 3-component recipes at or above the
// floor that use only slots already present in their band, so the tool-change cost is representative.
//
// Assignment (a function of the recipe list alone, mulberry32 seed 20261216 + 2, one stream in this order):
//  1. band split by the arrangeRows criterion at 16 per band (the slot whose "without" group is closest to 16; the
//     optimizer cells count as wildcards that fit either band); the band without that slot is the upper row (row 1);
//  2. each band's cells are ordered by stratum (dark, low-dose, pastel, neutral, ordinary-triple, ordinary-pair, repeat,
//     optimizer), permuted inside each stratum (partial Fisher-Yates), then dealt A, B, A, B;
//  3. the 8 cells of each card row are permuted (A row 1, A row 2, B row 1, B row 2).
// Card A is the front piece (lower y). The assignment now lives in src/lib/benchmark/evalPlate.ts (shared with the final
// plate builder, sims/eval2b_final_plate.sim.ts); this script only writes the provisional files. Run:
//   SIM_OUT=<dir> npx vitest run -c sims/vitest.sims.config.ts sims/eval2b_card_export.sim.ts
import { it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  assignPlate,
  buildPlate,
  PER_CARD_ROW,
  PLATE_SEED,
  type EvalList,
} from '../src/lib/benchmark/evalPlate';

const LIST = '../data/benchmark/production/eval-2b/recipes-v1.json';

it('eval-2b provisional two-card plate', async () => {
  const raw = fs.readFileSync(LIST, 'utf8');
  const list = JSON.parse(raw) as EvalList;
  const a = assignPlate(list);
  const out = process.env.SIM_OUT ?? '../project/test-prints/eval-2b-job1';
  fs.mkdirSync(out, { recursive: true });
  const built = await buildPlate(a);
  const plans = built.plans;
  expect(PER_CARD_ROW).toBe(8);
  fs.writeFileSync(path.join(out, 'p3c_eval2b_provisional.3mf'), built.bytes);
  for (const l of built.layouts) {
    fs.writeFileSync(
      path.join(out, `layout_${l.name}.json`),
      JSON.stringify(l.layout),
    );
    fs.writeFileSync(
      path.join(out, `cells_${l.name}.json`),
      JSON.stringify(l.cells),
    );
  }
  // assignment record: recipe list hash, split slot, per card row the cells (slots, ratios, stratum), no colours
  const record = {
    recipeListSha256: crypto.createHash('sha256').update(raw).digest('hex'),
    seed: PLATE_SEED,
    splitSlot: a.splitSlot,
    plan: 'PROVISIONAL: 4 optimizer cells are placeholders',
    cardPlanIds: plans.map((p) => p.planId),
    cards: a.cards.map((c) => ({
      name: c.name,
      rows: c.rows.map((r) =>
        r.map((x) => ({
          slots: x.slots,
          ratios: x.ratios,
          stratum: x.stratum,
          ...(x.placeholder ? { placeholder: x.placeholder } : {}),
        })),
      ),
    })),
  };
  fs.writeFileSync(
    path.join(out, 'assignment.json'),
    JSON.stringify(record, null, 1) + '\n',
  );
  console.log(
    'split slot',
    a.splitSlot,
    'plans',
    plans.map((p) => p.planId).join(' '),
    'foot',
    plans[0].footWidth,
    plans[0].footDepth,
  );
});
