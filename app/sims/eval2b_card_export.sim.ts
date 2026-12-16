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
// Card A is the front piece (lower y). Run:
//   SIM_OUT=<dir> npx vitest run -c sims/vitest.sims.config.ts sims/eval2b_card_export.sim.ts
import { it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import JSZip from 'jszip';
import {
  buildCardsPrint,
  cardPlanId,
  CARD,
  CARD_GAP,
  CARD_PLAN_FILE,
  planCardGrid,
  serializeCardPlan,
  type CardPlan,
} from '../src/lib/calibration/card';
import { CARD_DESIGN_SLOT_V1 } from '../src/lib/calibration/cardCanon';
import { rec, type Item } from '../src/lib/calibration/print';
import { bedCenter } from '../src/lib/textured';
import { mulberry32 } from '../src/lib/benchmark/calibratedArm';

const LIST = '../data/benchmark/production/eval-2b/recipes-v1.json';
const SEED = 20261216 + 2;
const ORDER = [
  'dark',
  'low-dose',
  'pastel',
  'neutral',
  'ordinary-triple',
  'ordinary-pair',
  'repeat',
  'optimizer',
];
const PER_BAND = 16;
const PER_CARD_ROW = 8;

interface Cell {
  slots: number[];
  ratios: number[];
  stratum: string;
  placeholder?: number;
}

function shuffle<T>(xs: T[], rnd: () => number): T[] {
  const a = xs.slice();
  for (let i = 0; i < a.length - 1; i++) {
    const j = i + Math.floor(rnd() * (a.length - i));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Band split: returns the split slot and how many of the 4 wildcards go to the upper band. */
export function splitBands(real: Cell[], wild: number) {
  const slots = [...new Set(real.flatMap((c) => c.slots))].sort(
    (a, b) => a - b,
  );
  let best: { s: number; d: number; w: number } | undefined;
  for (const s of slots) {
    const w = real.filter((c) => !c.slots.includes(s)).length;
    const d = w > PER_BAND ? w - PER_BAND : Math.max(0, PER_BAND - wild - w);
    if (!best || d < best.d) best = { s, d, w };
  }
  const b = best!;
  const wildUpper = Math.max(0, Math.min(wild, PER_BAND - b.w));
  return { s: b.s, wildUpper };
}

/** A 3-component placeholder from the slots of its band (the 3 most used; ratios 0.4/0.3/0.3, all >= the floor). */
function placeholder(band: Cell[], n: number, floor: number): Cell {
  const use = new Map<number, number>();
  for (const c of band)
    for (const s of c.slots) use.set(s, (use.get(s) ?? 0) + 1);
  const top = [...use.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, 3)
    .map((e) => e[0])
    .sort((a, b) => a - b);
  expect(top.length).toBe(3);
  const ratios = n % 2 ? [0.3, 0.4, 0.3] : [0.4, 0.3, 0.3];
  for (const r of ratios) expect(r).toBeGreaterThanOrEqual(floor);
  return {
    slots: top,
    ratios,
    stratum: 'optimizer',
    placeholder: n,
  };
}

function assign() {
  const raw = fs.readFileSync(LIST, 'utf8');
  const list = JSON.parse(raw);
  const real: Cell[] = [
    ...list.unseen.map((x: any) => ({
      slots: x.c,
      ratios: x.r,
      stratum: x.stratum,
    })),
    ...list.repeats.map((x: any) => ({
      slots: x.c,
      ratios: x.r,
      stratum: 'repeat',
    })),
  ];
  expect(real).toHaveLength(28);
  const { s, wildUpper } = splitBands(real, 4);
  const upper = real.filter((c) => !c.slots.includes(s));
  const lower = real.filter((c) => c.slots.includes(s));
  expect(upper.length).toBeLessThanOrEqual(PER_BAND);
  let n = 0;
  while (upper.length < PER_BAND)
    upper.push(placeholder(upper, ++n, list.floor));
  while (lower.length < PER_BAND)
    lower.push(placeholder(lower, ++n, list.floor));
  expect(n).toBe(4);
  expect(wildUpper).toBe(
    PER_BAND - real.filter((c) => !c.slots.includes(s)).length,
  );
  const rnd = mulberry32(SEED);
  const deal = (band: Cell[]) => {
    const ordered = ORDER.flatMap((st) =>
      shuffle(
        band.filter((c) => c.stratum === st),
        rnd,
      ),
    );
    expect(ordered).toHaveLength(band.length);
    return [
      ordered.filter((_, i) => i % 2 === 0),
      ordered.filter((_, i) => i % 2 === 1),
    ];
  };
  const [uA, uB] = deal(upper);
  const [lA, lB] = deal(lower);
  const rows = [uA, lA, uB, lB].map((r) => shuffle(r, rnd));
  return {
    list,
    sha: crypto.createHash('sha256').update(raw).digest('hex'),
    splitSlot: s,
    cards: [
      { name: 'A', rows: [rows[0], rows[1]] },
      { name: 'B', rows: [rows[2], rows[3]] },
    ],
  };
}

const item = (c: Cell): Item => ({
  recipe: rec(c.slots, c.ratios),
  role: c.slots.length === 2 ? 'pair' : 'white-mix',
});

it('eval-2b provisional two-card plate', async () => {
  const a = assign();
  const out = process.env.SIM_OUT ?? '../project/test-prints/eval-2b-job1';
  fs.mkdirSync(out, { recursive: true });
  const av = [1, 2, 3, 4, 5];
  const plans: CardPlan[] = a.cards.map((c) => {
    const p = planCardGrid(
      av,
      c.rows.map((r) => r.map(item)),
      PER_CARD_ROW,
      { design: CARD_DESIGN_SLOT_V1 },
    );
    // mark the placeholders in the part names and the plan, then re-id the plan
    c.rows.flat().forEach((cell, i) => {
      if (cell.placeholder)
        p.nubs[
          i
        ].label = `PLACEHOLDER optimizer slot ${cell.placeholder}: ${p.nubs[i].label}`;
    });
    p.planId = cardPlanId(p);
    return p;
  });
  for (const p of plans) {
    expect(p.cells).toBe(16);
    expect(p.footWidth).toBeLessThanOrEqual(130);
  }
  const built = await buildCardsPrint(plans);
  const zip = await JSZip.loadAsync(built.bytes);
  plans.forEach((p, k) =>
    zip.file(
      CARD_PLAN_FILE.replace('.json', `_${a.cards[k].name}.json`),
      serializeCardPlan(p),
    ),
  );
  const bytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
  });
  fs.writeFileSync(path.join(out, 'p3c_eval2b_provisional.3mf'), bytes);

  // layouts for card_slice_check.py (absolute bed mm, tools 0-based) and gcode_check.py --cells (card mm)
  const [bx, by] = bedCenter();
  const pitch = plans[0].footDepth + CARD_GAP;
  const zTop = CARD.footThickness + plans[0].height;
  plans.forEach((p, k) => {
    const cy = by + (k - (plans.length - 1) / 2) * pitch;
    const name = a.cards[k].name;
    const cells = p.nubs.slice(0, p.cells);
    fs.writeFileSync(
      path.join(out, `layout_${name}.json`),
      JSON.stringify({
        yFace: cy - CARD.depth / 2,
        cells: cells.map((n) => ({
          index: n.index + 1,
          label: n.label,
          tools: n.recipe.slots.map((x) => x - 1),
          x0: bx - p.width / 2 + n.u0,
          x1: bx - p.width / 2 + n.u1,
          z0: zTop - n.v1,
          z1: zTop - n.v0,
        })),
        strips: p.strips.map((st) => ({
          kind: st.kind,
          x0: bx - p.width / 2 + st.u0,
          x1: bx - p.width / 2 + st.u1,
        })),
      }),
    );
    fs.writeFileSync(
      path.join(out, `cells_${name}.json`),
      JSON.stringify({
        depth: CARD.depth,
        height: p.height,
        cells: cells.map((n) => ({
          index: n.index + 1,
          label: n.label,
          x0: n.u0,
          x1: n.u1,
          z0: p.height - n.v1,
          z1: p.height - n.v0,
        })),
        strips: p.strips.map((st) => ({
          kind: st.kind,
          x0: st.u0,
          x1: st.u1,
        })),
      }),
    );
  });
  // assignment record: recipe list hash, split slot, per card row the cells (slots, ratios, stratum), no colours
  const record = {
    recipeListSha256: a.sha,
    seed: SEED,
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
