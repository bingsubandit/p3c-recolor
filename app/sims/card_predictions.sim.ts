/**
 * Pre-registered predictions for an as-printed calibration card, written before any photo of it is read
 * (plan v2, "Calibration handoff status", step 1). Arms:
 *   E0  linear mix of the filament hexes (what quickTable shows; no light transport)
 *   E2  current production estimate from hex + TD (modelFromSet on an id-less, optics-free copy of the set,
 *       v1 kernel at 90 degrees). Disclosed: the shared terms (rback, ri, depth, layer) come from the owner's
 *       fitted model_cone.json, and the C/M/Y hexes are the baked table's, not published values.
 *   H   historical owner table (app/tests/fixtures/historical/recipes.json, 90-degree column)
 * Run: LAYOUT=<layout.json> OUT=<out.json> PHOTONS=20000 npx vitest run -c sims/vitest.sims.config.ts sims/card_predictions.sim.ts
 */
import { it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  BUILTIN_SET,
  modelFromSet,
  type FilamentSet,
} from '../src/lib/filaments';
import { bakeRecipes } from '../src/lib/lightmodel/bakeCore';
import { defaultTable } from '../src/lib/optimizer';
import { hexToLin, linToHex, linToLab, type RGB } from '../src/lib/color';

it('card predictions', () => {
  const layoutPath = process.env.LAYOUT!;
  const outPath = process.env.OUT!;
  const photons = Number(process.env.PHOTONS ?? 20000);
  const layout = JSON.parse(readFileSync(layoutPath, 'utf8')) as {
    cells: { index: number; label: string }[];
  };
  const NAMES = ['Cyan', 'Magenta', 'Yellow', 'Black', 'White'];
  const parse = (label: string) => {
    const parts = label.split('·').map((s) => s.trim());
    const comps: number[] = [];
    const ratios: number[] = [];
    for (const p of parts) {
      const m = /^(\w+) (\d+)%$/.exec(p);
      if (!m) throw new Error(`cannot parse ${label}`);
      const i = NAMES.indexOf(m[1]);
      if (i < 0) throw new Error(`unknown filament ${m[1]}`);
      comps.push(i);
      ratios.push(Number(m[2]) / 100);
    }
    const o = comps.map((c, k) => [c, ratios[k]]).sort((a, b) => a[0] - b[0]);
    return { comps: o.map((x) => x[0]), ratios: o.map((x) => x[1]) };
  };
  const specs = layout.cells.map((c) => parse(c.label));

  const clean: FilamentSet = {
    id: 'clean-estimate',
    name: 'clean copy of the default set',
    filaments: BUILTIN_SET.filaments.map(({ optics: _o, id: _i, ...f }) => ({
      ...f,
    })),
  };
  const model = modelFromSet(clean, { photons, seed: 7 });
  const e2 = bakeRecipes(model, specs, { photons, angles: [90], seed: 7 });

  const lins = clean.filaments.map((f) => hexToLin(f.hex));
  const key = (c: number[], r: number[]) =>
    `${c.map((x) => x + 1).join(',')}|${r.map((x) => x.toFixed(2)).join(',')}`;
  const table = new Map(
    defaultTable.recipes.map((r) => [
      `${r.c.join(',')}|${r.r.map((x: number) => x.toFixed(2)).join(',')}`,
      r.lin[0] as RGB,
    ]),
  );
  const fmt = (lin: RGB) => ({
    lin: lin.map((v) => Math.round(v * 1e5) / 1e5),
    lab: linToLab(lin).map((v) => Math.round(v * 100) / 100),
    hex: linToHex(lin),
  });
  const cells = layout.cells.map((c, i) => {
    const s = specs[i];
    const e0 = [0, 1, 2].map((k) =>
      s.comps.reduce((a, f, j) => a + s.ratios[j] * lins[f][k], 0),
    ) as RGB;
    const h = table.get(key(s.comps, s.ratios));
    return {
      index: c.index,
      recipe: c.label,
      E0: fmt(e0),
      E2: fmt(e2[i].lin[0] as RGB),
      H: h ? fmt(h) : null,
    };
  });
  const out = {
    layout: layoutPath,
    layoutSha256: createHash('sha256')
      .update(readFileSync(layoutPath))
      .digest('hex'),
    photons,
    seed: 7,
    angle: 90,
    filaments: clean.filaments.map((f) => ({
      name: f.name,
      brand: f.brand,
      hex: f.hex,
      td: f.td ?? null,
    })),
    sharedTermsFromOwnerFit: {
      rback: model.rback,
      ri: model.ri,
      depth: model.depth,
      layer: model.layer,
    },
    estimateOptics: model.filaments,
    cells,
  };
  writeFileSync(outPath, `${JSON.stringify(out, null, 1)}\n`);
  console.log(
    `wrote ${outPath}: ${cells.length} cells, E2 at ${photons} photons`,
  );
});
