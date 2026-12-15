// The calibration plate a user prints (R2, release plan v1): pieces of at most 130 mm, one flat row each,
// own plain base and own black/white reference nubs, same nubs as the first-time plate.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { renderPiecePhoto } from '../../../tests/helpers/userPlatePhoto';
import { check3mf, hasPython, meshProblems } from '../../../tests/check3mf';
import { PRESETS, type FilamentSet } from '../filaments';
import * as Sets from '../sets';
import {
  MAX_PIECE_MM,
  STRIP,
  buildStripMesh,
  piecesOf,
  stripBoxes,
} from '../strip';
import { buildObservations } from './observations';
import {
  USER_PLATE,
  buildCalibrationPrint,
  calibrationLegendMarkdown,
  planCalibration,
  splitPieces,
} from './print';
import { pinOwnerTable } from '../../../tests/helpers/ownerTable';

// historical expectations of the owner's 2026-12-10 table (tests/helpers/ownerTable.ts)
pinOwnerTable();

afterEach(async () => {
  await Sets.resetSetupForTests();
});

const preset = (id: string): FilamentSet =>
  JSON.parse(
    JSON.stringify({ ...PRESETS.find((p) => p.id === id)!, id: 'test-' + id }),
  ) as FilamentSet;

/** Design-checklist facts of a plan (docs/bambu-studio-notes.md, "Test-print design checklist"). */
function expectChecklist(plan: ReturnType<typeof planCalibration>) {
  const pcs = piecesOf(plan);
  expect(pcs.length).toBeGreaterThan(1);
  for (const pc of pcs) {
    expect(pc.width).toBeLessThanOrEqual(MAX_PIECE_MM);
    expect(pc.depth).toBeLessThanOrEqual(MAX_PIECE_MM);
    expect(pc.rows).toBe(1); // flat: no plinths, nothing raised
  }
  const boxes = stripBoxes(plan);
  expect(boxes.some((b) => b.kind === 'plinth')).toBe(false);
  expect(boxes.some((b) => b.kind === 'backdrop')).toBe(false);
  // nothing taller than a nub; no unit more than twice the height of its neighbours
  const top = STRIP.baseThickness + STRIP.bandedWallHeight + STRIP.coneHeight;
  expect(Math.max(...boxes.map((b) => b.z1))).toBeCloseTo(top, 6);
  // one base per piece, holding all its geometry
  expect(boxes.filter((b) => b.kind === 'base')).toHaveLength(pcs.length);
}

describe('user calibration plate', () => {
  it('CMYKW: single-row pieces, own K and W references, the same 22 interior recipes as before', async () => {
    const plan = planCalibration(undefined, USER_PLATE);
    expectChecklist(plan);
    expect(plan.bands).toBeDefined(); // per-nub black and white bands, as the shipped evidence was measured
    expect(plan.backdrop).toBe(false);
    expect(piecesOf(plan)).toHaveLength(4);
    expect(Math.max(...plan.rowLens)).toBeLessThanOrEqual(8);
    for (const r of plan.refs) {
      expect(r.black).toBeDefined();
      expect(r.white).toBeDefined();
    }
    const legacy = planCalibration(undefined, {});
    const interior = (p: typeof plan) =>
      p.nubs
        .filter((n) => n.role !== 'ref')
        .map((n) => n.key)
        .sort();
    expect(interior(plan)).toEqual(interior(legacy));
    expect(plan.nubs).toHaveLength(22 + 2 * 4);
  });

  it('every piece is a complete plan of its own and observations map back to the global nubs', () => {
    const plan = planCalibration(undefined, USER_PLATE);
    const pcs = splitPieces(plan);
    expect(pcs).toHaveLength(4);
    for (const pc of pcs) {
      expect(pc.plan.rows).toBe(1);
      expect(pc.plan.nubs[pc.plan.refs[0].black!].kind).toBe('black');
      expect(pc.plan.nubs[pc.plan.refs[0].white!].kind).toBe('white');
      // K at the left end, W at the right end of the row
      expect(pc.plan.refs[0].black).toBe(0);
      expect(pc.plan.refs[0].white).toBe(pc.plan.nubs.length - 1);
    }
    // measuring nub k of piece p gives the observation of global nub offset + k
    const p = pcs[2];
    const obs = buildObservations(plan, [
      { index: p.offset + 1, lin: [0.2, 0.3, 0.4] } as never,
    ]);
    expect(obs[0].slots).toEqual(
      plan.nubs[p.offset + 1].recipe.slots.map((s) => s - 1),
    );
    expect(obs[0].angle).toBe(90);
  });

  it.each(['cmy', 'rgbw', 'cmykw-extra'])(
    'works for the %s set (pieces, references where the set has them)',
    async (id) => {
      await Sets.saveSet(preset(id));
      const plan = planCalibration(undefined, USER_PLATE);
      for (const pc of piecesOf(plan)) {
        expect(pc.width).toBeLessThanOrEqual(MAX_PIECE_MM);
        expect(pc.depth).toBeLessThanOrEqual(MAX_PIECE_MM);
        expect(pc.rows).toBe(1);
      }
      // a set with a dark or light filament carries its reference in EVERY piece
      const hasW = plan.nubs.some((n) => n.kind === 'white');
      const hasK = plan.nubs.some((n) => n.kind === 'black');
      for (const r of plan.refs) {
        expect(r.white !== undefined).toBe(hasW);
        expect(r.black !== undefined).toBe(hasK);
      }
      const out = await buildCalibrationPrint(plan);
      expect(await meshProblems(out.bytes)).toEqual([]);
    },
  );

  it('a 7 filament set uses up to 6 pieces and keeps the 24-mix limit', async () => {
    await Sets.saveSet(preset('cmykw-extra'));
    const plan = planCalibration(undefined, USER_PLATE);
    expect(piecesOf(plan).length).toBeLessThanOrEqual(6);
    expect(plan.mixedBudget?.kept).toBe(24);
  });

  it('the quick and new-filament plates are single pieces / pieces too', () => {
    const q = planCalibration(undefined, { ...USER_PLATE, quick: true });
    expect(piecesOf(q)).toHaveLength(1);
    const n = planCalibration(undefined, { ...USER_PLATE, only: [3] });
    for (const pc of piecesOf(n)) expect(pc.width).toBeLessThanOrEqual(130);
  });

  it('exports a 3mf that check_3mf.py accepts with no long-piece warning', async () => {
    const plan = planCalibration(undefined, USER_PLATE);
    const { bytes } = await buildCalibrationPrint(plan);
    expect(await meshProblems(bytes)).toEqual([]);
    if (!hasPython()) return;
    const out = check3mf(bytes);
    expect(out).toContain('OK');
    expect(out).not.toMatch(/too long|WARN/i);
  });

  it('the legend describes single-row pieces and one photo per piece', () => {
    const md = calibrationLegendMarkdown(
      planCalibration(undefined, USER_PLATE),
    );
    expect(md).toContain('single-row pieces');
    expect(md).toContain('Take ONE photo per piece');
    expect(md).toContain('light trap');
    expect(md).toContain('mirror angle');
    expect(md).toContain('piece 4: #');
    expect(md).not.toMatch(/backdrop|Row 1 is the back|old plate design/);
  });
});

describe('synthetic photo fixture of the user plate (R3 e2e)', () => {
  const FIX = new URL('../../../tests/fixtures/files/', import.meta.url)
    .pathname;
  // the PNGs are Git LFS files: skip (do not fail) when only the pointer files are checked out
  const isPointer = (f: string) =>
    readFileSync(f)
      .subarray(0, 40)
      .toString()
      .startsWith('version https://git-lfs');
  const lfsMissing = [1, 2].some((k) =>
    isPointer(`${FIX}synth_userplate_p${k}.png`),
  );
  it.skipIf(lfsMissing)(
    'the committed photos of pieces 1 and 2 match the plate layout and predictions',
    () => {
      const pcs = splitPieces(planCalibration(undefined, USER_PLATE));
      const clicks: unknown[] = [];
      for (const k of [0, 1]) {
        const r = renderPiecePhoto(pcs[k].plan);
        clicks.push(r.clicks);
        const f = `${FIX}synth_userplate_p${k + 1}.png`;
        if (process.env.UPDATE_FIXTURES) {
          mkdirSync(FIX, { recursive: true });
          writeFileSync(f, r.png);
        }
        expect(readFileSync(f).equals(r.png)).toBe(true);
      }
      const j = `${FIX}synth_userplate_clicks.json`;
      if (process.env.UPDATE_FIXTURES)
        writeFileSync(j, JSON.stringify(clicks, null, 2) + '\n');
      // compared as data: sudsy reformats the JSON file
      expect(JSON.parse(readFileSync(j, 'utf8'))).toEqual(clicks);
    },
  );
});

describe('light trap in the black reference nubs', () => {
  it('cuts an axial hole into the K nubs only; the wall faces are untouched', () => {
    const plan = planCalibration(undefined, USER_PLATE);
    expect(plan.lightTrap).toBe(true);
    const plain = buildStripMesh({ ...plan, lightTrap: false }, [0, 0]);
    const trap = buildStripMesh(plan, [0, 0]);
    expect(trap.tris.length).toBeGreaterThan(plain.tris.length);
    const r = STRIP.nubDiameter / 2;
    const k = plan.nubs.find((n) => n.kind === 'black')!;
    // every vertex of the K nub is either on the wall (radius r) or inside the 1.25 mm hole radius
    // (the hole and its floor): nothing in between, so the measured wall column cannot touch the hole
    for (let v = 0; v < trap.verts.length; v += 3) {
      const dx = trap.verts[v] - k.x,
        dy = trap.verts[v + 1] - k.y,
        z = trap.verts[v + 2] - k.z0;
      const rad = Math.hypot(dx, dy);
      if (rad > r + 1e-6 || z < 0 || z > 30) continue; // another nub or the base
      if (rad < 1e-6) continue;
      expect(
        Math.abs(rad - r) < 1e-4 ||
          Math.abs(rad - STRIP.trapDiameter / 2) < 1e-4 ||
          rad < STRIP.trapDiameter / 2,
      ).toBe(true);
    }
    expect(planCalibration(undefined, {}).lightTrap).toBeUndefined();
    expect(plan.settings).toEqual({
      top_surface_pattern: 'concentric',
      ironing_type: 'no ironing',
    });
  });
});
