import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import JSZip from 'jszip';
import { BUILTIN_SET, quickTable } from '../filaments';
import {
  readRecipesV1,
  syntheticSlots,
} from '../../../tests/helpers/syntheticFreeze';
import {
  APPROVED_SECONDS,
  assignPlate,
  buildPlate,
  recipeIndexOf,
  stopSeconds,
  type EvalList,
} from './evalPlate';
import { buildCardsPrint } from '../calibration/card';
import {
  buildFinalPlate,
  templateRulesProblems,
  type FinalPlateOptions,
} from './finalPlate';
import { canonicalJson } from './targets';

const ROOT = resolve(__dirname, '../../../..');
const v1Text = readRecipesV1();
const v1 = JSON.parse(v1Text) as EvalList;
const slots = syntheticSlots(v1 as never);
const recipesV2Text = canonicalJson({
  schema: 'eval-card-2b-recipes-v2',
  unseen: v1.unseen,
  repeats: v1.repeats,
  reservedTargets: v1.reservedTargets,
  slots,
});
const key = (c: number[], r: number[]) =>
  `${c.join('+')}@${r.map((x) => x.toFixed(4)).join('/')}`;

describe('the plate assignment', () => {
  it('with the 4 real slot recipes: 16 + 16 cells, each of the 32 recipes once, deterministic', () => {
    const a = assignPlate(
      v1,
      slots.map((s) => ({ c: s.c, r: s.r, target: s.target })),
    );
    const cells = a.cards.flatMap((c) => c.rows.flat());
    expect(cells).toHaveLength(32);
    expect(new Set(cells.map((c) => key(c.slots, c.ratios))).size).toBe(32);
    for (const c of a.cards) for (const r of c.rows) expect(r).toHaveLength(8);
    expect(
      assignPlate(
        v1,
        slots.map((s) => ({ c: s.c, r: s.r, target: s.target })),
      ),
    ).toEqual(a);
    // the optimizer cells carry their slot number and target
    expect(
      cells
        .filter((c) => c.optimizerSlot)
        .map((c) => c.optimizerSlot)
        .sort(),
    ).toEqual([1, 2, 3, 4]);
  });

  it('puts slot recipes without the split slot in the upper band (row 1), the rest where room is left', () => {
    const split = assignPlate(v1).splitSlot;
    const taken = new Set(
      [...v1.unseen, ...v1.repeats].map((x) => key(x.c, x.r)),
    );
    const pool = quickTable(BUILTIN_SET).recipes.filter(
      (x) =>
        x.c.length === 3 &&
        Math.min(...x.r) >= 0.2 &&
        !taken.has(key(x.c, x.r)),
    );
    const lacking = pool.filter((x) => !x.c.includes(split)).slice(0, 4);
    expect(lacking).toHaveLength(4);
    const a = assignPlate(
      v1,
      lacking.map((x) => ({ c: x.c, r: x.r })),
    );
    const upper = a.cards.flatMap((c) => c.rows[0]);
    const lower = a.cards.flatMap((c) => c.rows[1]);
    for (const x of upper) expect(x.slots).not.toContain(split);
    for (const x of lower) expect(x.slots).toContain(split);
    expect(upper.filter((x) => x.optimizerSlot)).toHaveLength(4);
    // recipes that all contain the split slot still give 16 + 16 (they are the upper band's extra slot)
    const having = pool.filter((x) => x.c.includes(split)).slice(0, 4);
    const b = assignPlate(
      v1,
      having.map((x) => ({ c: x.c, r: x.r })),
    );
    expect(b.cards.flatMap((c) => c.rows[0])).toHaveLength(16);
    expect(b.cards.flatMap((c) => c.rows[1])).toHaveLength(16);
  });

  // CORRECTION to the registered design, not a weakening: this test used to assert a throw for a target without a
  // recipe, which contradicts s9-part2-design-2026-12-16.md:42 ("the remaining cells are printed as blanks in the base
  // filament and are not measured") and project/decisions.md, Dec 21 "Job 1: blank optimizer slot".
  it('a target without a recipe is a base-slot blank, printed at its position and not measured', async () => {
    const withBlank = (i: number) =>
      slots.map((s, j) =>
        j === i
          ? { c: null, r: null, target: s.target }
          : { c: s.c, r: s.r, target: s.target },
      );
    const a = assignPlate(v1, withBlank(1));
    const cells = a.cards.flatMap((c) => c.rows.flat());
    expect(cells).toHaveLength(32);
    const blanks = cells.filter((c) => c.blank);
    expect(blanks).toHaveLength(1);
    expect(blanks[0]).toMatchObject({
      slots: [4],
      ratios: [1],
      stratum: 'optimizer',
      optimizerSlot: 2,
      target: slots[1].target,
    });
    // the other 31 cells are the 28 list recipes and the 3 filled slots, each once
    const rest = cells.filter((c) => !c.blank);
    expect(new Set(rest.map((c) => key(c.slots, c.ratios))).size).toBe(31);
    for (const c of a.cards) for (const r of c.rows) expect(r).toHaveLength(8);
    // the plan keeps the geometry: 16 positions per card, the blank is a plan blank (never a nub)
    const built = await buildPlate(a);
    const bc = a.cards.findIndex((c) => c.rows.flat().some((x) => x.blank));
    expect(built.plans[bc].cells).toBe(15);
    expect(built.plans[bc].blanks).toHaveLength(1);
    expect(built.plans[1 - bc].cells).toBe(16);
    expect(built.plans[1 - bc].blanks).toHaveLength(0);
    const total = built.plans.reduce((n, p) => n + p.nubs.length, 0);
    expect(total).toBe(31 + 4); // 31 cells + K and W reference nub per card
    // the blank is at the position the assignment gave it
    const pos = a.cards[bc].rows.flat().findIndex((x) => x.blank);
    const b = built.plans[bc].blanks[0];
    expect(b.u0).toBeCloseTo(built.plans[bc].strips[pos % 8].u1, 6);
    expect(b.v0).toBeCloseTo(Math.floor(pos / 8) * (b.v1 - b.v0), 6);
  });

  it('recipeIndexOf finds each cell once in recipes-v2 order', () => {
    const v2 = JSON.parse(recipesV2Text);
    expect(
      recipeIndexOf(v2, { slots: v1.unseen[3].c, ratios: v1.unseen[3].r }),
    ).toBe(3);
    expect(recipeIndexOf(v2, { slots: slots[2].c, ratios: slots[2].r })).toBe(
      30,
    );
    expect(() => recipeIndexOf(v2, { slots: [1], ratios: [1] })).toThrow(
      /matches 0/,
    );
  });
});

describe('the stop rule numbers', () => {
  it('is the approved 3 h 47 m plus 10 %', () => {
    expect(APPROVED_SECONDS).toBe(13620);
    expect(stopSeconds()).toBeCloseTo(14982, 6);
  });
});

describe('the export template rules', () => {
  it('hold for a built plate, and each missing piece is named', async () => {
    const built = await buildPlate(
      assignPlate(
        v1,
        slots.map((s) => ({ c: s.c, r: s.r, target: s.target })),
      ),
    );
    expect(await templateRulesProblems(built.bytes)).toEqual([]);
    // two builds of the same list are byte-equal in the template entries
    expect(await templateRulesProblems(built.bytes, built.bytes)).toEqual([]);
    const zip = await JSZip.loadAsync(built.bytes);
    zip.remove('Metadata/slice_info.config');
    const bad = await zip.generateAsync({ type: 'uint8array' });
    expect(await templateRulesProblems(bad)).toEqual([
      'Metadata/slice_info.config is missing',
    ]);
    const z2 = await JSZip.loadAsync(built.bytes);
    z2.file(
      'Metadata/slice_info.config',
      '<config><header_item key="X-BBL-Client-Version" value="02.05.00.00"/></config>',
    );
    expect(
      (
        await templateRulesProblems(
          await z2.generateAsync({ type: 'uint8array' }),
        )
      )[0],
    ).toMatch(/02\.09\.02\.62/);
  });
});

describe('buildFinalPlate', () => {
  const opts = (
    out: string,
    secs: number | null,
    extra: Partial<FinalPlateOptions> = {},
  ): FinalPlateOptions => ({
    recipesV2Text,
    outDir: out,
    repoRoot: ROOT,
    check3mf: () => ({ ok: true, output: 'OK   x.3mf\n' }),
    slice: () =>
      secs === null
        ? null
        : {
            totalSeconds: secs,
            mainSeconds: secs - 3500,
            grams: [],
            gcodeFile: null,
          },
    ...extra,
  });
  const fresh = () => join(mkdtempSync(join(tmpdir(), 'plate-')), 'out');

  it('passes the stop rule at the approved time, fails above approved + 10 %, and is undecided when not sliced', async () => {
    const a = await buildFinalPlate(opts(fresh(), 13608.85));
    expect(a.record.stopRule.passed).toBe(true);
    expect(a.record.check3mf).toBe('OK');
    const edge = await buildFinalPlate(opts(fresh(), 14982));
    expect(edge.record.stopRule.passed).toBe(true);
    const over = await buildFinalPlate(opts(fresh(), 14983));
    expect(over.record.stopRule.passed).toBe(false);
    expect(over.record.stopRule.reason).toMatch(/re-ask the owner/);
    const none = await buildFinalPlate(opts(fresh(), null));
    expect(none.record.stopRule.passed).toBeNull();
  }, 120_000);

  it('a blank slot: the plate record and assignment list it, check_3mf prints OK, the stop rule is unchanged', async () => {
    const v2 = JSON.parse(recipesV2Text);
    v2.slots[2] = { ...v2.slots[2], c: null, r: null };
    const r = await buildFinalPlate(
      opts(fresh(), 13000, {
        recipesV2Text: canonicalJson(v2),
        check3mf: undefined,
      }),
    );
    expect(r.record.check3mf).toBe('OK');
    expect(r.record.stopRule.passed).toBe(true);
    const blanks = (r.record as unknown as Record<string, unknown>).blanks as {
      optimizerSlot: number;
      target: string;
    }[];
    expect(blanks).toHaveLength(1);
    expect(blanks[0].optimizerSlot).toBe(3);
    expect(blanks[0].target).toBe(v2.slots[2].target);
    const asg = JSON.parse(
      readFileSync(join(r.plateFile, '..', 'assignment.json'), 'utf8'),
    );
    expect(JSON.stringify(asg)).toContain('blank, base filament, not measured');
  }, 120_000);

  it('a failed check_3mf or failed slice checks stop the plate', async () => {
    const a = await buildFinalPlate(
      opts(fresh(), 13000, {
        check3mf: () => ({ ok: false, output: 'ERROR x' }),
      }),
    );
    expect(a.record.check3mf).toBe('FAILED');
    expect(a.record.stopRule.passed).toBe(false);
    const b = await buildFinalPlate(
      opts(fresh(), 13000, {
        slice: () => ({
          totalSeconds: 13000,
          mainSeconds: 9000,
          grams: [],
          gcodeFile: 'x.gcode',
        }),
        sliceChecks: () => ({ ok: false, output: 'cell 3 differs' }),
      }),
    );
    expect(b.record.stopRule.passed).toBe(false);
    expect(b.record.stopRule.reason).toMatch(/slice checks failed/);
  }, 120_000);

  it('the real tools/check_3mf.py prints OK on the plate, and the 3MF and records are written', async () => {
    const out = fresh();
    const r = await buildFinalPlate({
      ...opts(out, 13608.85),
      check3mf: undefined,
    });
    expect(r.record.check3mf).toBe('OK');
    for (const f of [
      'p3c_eval2b_job1.3mf',
      'plate.json',
      'plan_A.json',
      'plan_B.json',
      'assignment.json',
    ])
      expect(existsSync(join(out, f))).toBe(true);
    const assignment = JSON.parse(
      readFileSync(join(out, 'assignment.json'), 'utf8'),
    );
    expect(
      assignment.cards
        .flatMap((c: any) => c.rows.flat())
        .filter((x: any) => x.optimizerSlot).length,
    ).toBe(4);
  }, 120_000);

  it('refuses to overwrite', async () => {
    const out = fresh();
    await buildFinalPlate(opts(out, 13000));
    await expect(buildFinalPlate(opts(out, 13000))).rejects.toThrow(
      /refusing to overwrite/,
    );
  }, 120_000);
});

describe('the FRONT mark of the final plate (Amendment 4)', () => {
  it('adds its own parts and changes no plan, layout or other triangle', async () => {
    const a = assignPlate(
      v1,
      slots.map((s) => ({ c: s.c, r: s.r, target: s.target })),
    );
    const plain = await buildPlate(a);
    const marked = await buildPlate(a, undefined, { frontMark: true });
    expect(marked.planFiles).toEqual(plain.planFiles);
    expect(marked.layouts).toEqual(plain.layouts);
    const [p, m] = await Promise.all(
      [false, true].map((frontMark) =>
        buildCardsPrint(plain.plans, { frontMark }),
      ),
    );
    const triangles = (x: typeof p) =>
      Array.from(x.model.states, (st, i) =>
        [st, ...x.model.positions.subarray(i * 9, i * 9 + 9)].join(),
      );
    const have = new Set(triangles(m));
    expect(triangles(p).every((t) => have.has(t))).toBe(true);
    expect(have.size).toBeGreaterThan(triangles(p).length);
  }, 120_000);
});
