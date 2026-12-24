// Parts and the Bambu 3mf of print V, through the same exporter path as plate v3 (exportP3C, per-part settings of
// plate.ts): one object of separate parts, solid parts 100 % zig-zag with 20 shell layers.
import { frameOrigin, OBJECT_SETTINGS, SOLID_SETTINGS } from '../v3/plate';

/**
 * Shell layers of every part: more than the tallest part (11 mm = 55 layers) so that every part is shell all the way
 * through. With 20 the 10 mm pins kept a 5 % gyroid core from z 4.2 to 7 (headless slice, Dec 6): the per-part 100 %
 * infill is not enough on a part taller than 40 layers.
 */
export const V_SHELL_LAYERS = '60';
const V_SOLID: Record<string, string> = {
  ...SOLID_SETTINGS,
  top_shell_layers: V_SHELL_LAYERS,
  bottom_shell_layers: V_SHELL_LAYERS,
};
const V_OBJECT: Record<string, string> = {
  ...OBJECT_SETTINGS,
  top_shell_layers: V_SHELL_LAYERS,
  bottom_shell_layers: V_SHELL_LAYERS,
};
import { box, partBounds, physState, type PlatePart } from '../v3/mesh';
import { assignmentFor } from '../../optimizer';
import { getActiveBed, getActivePrinter } from '../../printers';
import { encodePaint } from '../../threemf/paint';
import {
  exportP3C,
  planSlots,
  TEST_PRINT_PROJECT_OVERRIDES,
} from '../../threemf/export';
import type { TexturedRaw } from '../../textured/types';
import type { ColorAssignment, LoadedModel, Recipe } from '../../types';
import { VGEOM, planBlackV, type BlackVPlan, type V3d } from './plan';

const kSlots = (plan: BlackVPlan) => ({
  kS: physState(plan.refK),
  wS: physState(plan.refW),
});

/** Source extruder of unit i (the same numbering the assignments use). */
export const sourceOf = (unitIndex: number): number => unitIndex + 1;

/** Every part of print V, vertices in bed coordinates (origin applied). */
export function buildBlackVParts(plan: BlackVPlan): PlatePart[] {
  const g = VGEOM;
  const { x: ox, y: oy } = plan.origin;
  const { kS, wS } = kSlots(plan);
  const parts: PlatePart[] = [];
  const add = (
    name: string,
    state: number,
    m: { V: V3d[]; F: [number, number, number][] },
  ) =>
    parts.push({
      name,
      state,
      kind: 'solid',
      V: m.V.map(([x, y, z]) => [x + ox, y + oy, z] as V3d),
      F: m.F,
    });
  plan.pieces.forEach((pc) => {
    const u0 = plan.units[pc.units[0]];
    const yBaseEnd = u0.yStrip;
    add(
      `Piece ${pc.id} base K`,
      kS,
      box(pc.base.x0, pc.base.y0, 0, pc.base.x1, yBaseEnd, g.BASE_Z),
    );
    // strip bases: K half in front, W half behind, on the bed (as the plate v3 wedge)
    add(
      `Piece ${pc.id} strip base K (front)`,
      kS,
      box(pc.base.x0, yBaseEnd, 0, pc.base.x1, yBaseEnd + g.SD / 2, g.SBASE),
    );
    add(
      `Piece ${pc.id} strip base W (back)`,
      wS,
      box(
        pc.base.x0,
        yBaseEnd + g.SD / 2,
        0,
        pc.base.x1,
        yBaseEnd + g.SD,
        g.SBASE,
      ),
    );
    for (const ui of pc.units) {
      const u = plan.units[ui];
      const own = sourceOf(ui);
      const tag = `U${String(ui + 1).padStart(2, '0')} ${u.label}`;
      g.LOOPS.forEach((n, c) => {
        const x0 = u.x0 + c * g.COL,
          x1 = x0 + g.COL;
        const d = n * g.LINE_WIDTH;
        const col = `${tag} ${n}L`;
        add(
          `${col} K core`,
          kS,
          box(x0, u.y0 + d, g.Z0, x1, u.y0 + g.UD, g.Z_SPLIT),
        );
        add(
          `${col} W core`,
          wS,
          box(x0, u.y0 + d, g.Z_SPLIT, x1, u.y0 + g.UD, g.Z_TOP),
        );
        add(`${col} skin`, own, box(x0, u.y0, g.Z0, x1, u.y0 + d, g.Z_TOP));
      });
      g.TILES.forEach((t, ti) => {
        if (!t) return;
        const x0 = u.xTile0 + ti * g.COL;
        add(
          `${tag} tile ${t.toFixed(1)}mm`,
          own,
          box(x0, u.yStrip, g.SBASE, x0 + g.COL, u.yStrip + g.SD, g.SBASE + t),
        );
      });
    }
    // reference pins: the unit's face outline (flush front, same height) in solid K or W
    for (const k of pc.pins) {
      const p = plan.pins[k];
      add(
        `Pin ${pc.id}${String(k - pc.pins[0]).padStart(2, '0')} ${p.colour}`,
        p.colour === 'K' ? kS : wS,
        box(p.x0, u0.y0, g.Z0, p.x0 + p.w, u0.y0 + g.UD, g.Z_TOP),
      );
    }
  });
  return parts;
}

/** Source-extruder assignments: unit i -> i + 1; physical slot s -> 100 + s (bases, cores, pins, strips). */
export function blackVAssignments(plan: BlackVPlan): ColorAssignment[] {
  const mk = (source: number, recipe: Recipe): ColorAssignment => {
    try {
      return assignmentFor(source, recipe);
    } catch {
      return { sourceExtruder: source, recipe, previewHex: '#808080' };
    }
  };
  const out = plan.units.map((u) => mk(sourceOf(u.index), u.recipe));
  for (const s of [plan.refK, plan.refW])
    out.push(mk(physState(s), { slots: [s], ratios: [1] }));
  return out;
}

/** The plan on the active printer's bed (P3C by default): frame origin from the usable box. */
export const planForActiveBed = (): BlackVPlan =>
  planBlackV(frameOrigin(getActiveBed().usable));

/** Fail loudly when the prime tower would overlap a part or leave the bed. */
export function checkBlackVTower(plan: BlackVPlan, parts: PlatePart[]): void {
  const { x: ox, y: oy } = plan.origin;
  const x0 = plan.wipeTower.x + ox,
    y0 = plan.wipeTower.y + oy,
    s = VGEOM.TOWER_SIZE;
  const [ux0, uy0, ux1, uy1] = getActiveBed().usable;
  if (x0 < ux0 || y0 < uy0 || x0 + s > ux1 || y0 + s > uy1)
    throw new Error('Prime tower does not fit on the bed');
  for (const p of parts) {
    const { lo, hi } = partBounds(p);
    if (lo[0] < x0 + s && hi[0] > x0 && lo[1] < y0 + s && hi[1] > y0)
      throw new Error(`Prime tower overlaps part "${p.name}"`);
  }
}

export interface BlackVResult {
  bytes: Uint8Array;
  plan: BlackVPlan;
  parts: PlatePart[];
  model: LoadedModel;
  /** Mixed slots and their recipes, for the legend. */
  mixed: { slot: number; recipe: Recipe }[];
}

export async function buildBlackV(plan: BlackVPlan): Promise<BlackVResult> {
  const parts = buildBlackVParts(plan);
  checkBlackVTower(plan, parts);
  const assignments = blackVAssignments(plan);
  const printer = getActivePrinter();
  const slots = planSlots(assignments, printer.physicalSlots);
  const vOut: number[] = [];
  const tOut: number[] = [];
  const states: number[] = [];
  const rawParts: NonNullable<TexturedRaw['parts']> = [];
  for (const part of parts) {
    const base = vOut.length / 3;
    for (const v of part.V) vOut.push(...v);
    rawParts.push({
      name: part.name,
      state: part.state,
      first: tOut.length / 3,
      count: part.F.length,
      settings: V_SOLID,
    });
    for (const f of part.F) {
      tOut.push(base + f[0], base + f[1], base + f[2]);
      states.push(part.state);
    }
  }
  const verts = Float32Array.from(vOut);
  const tris = Uint32Array.from(tOut);
  const positions = new Float32Array(tris.length * 3);
  tris.forEach((v, i) =>
    positions.set(verts.subarray(v * 3, v * 3 + 3), i * 3),
  );
  const raw: TexturedRaw = {
    kind: 'textured',
    verts,
    tris,
    nSource: Math.max(...states),
    paint: states.map((st) => encodePaint({ state: st })),
    dominantState: physState(plan.refW),
    parts: rawParts,
    settings: { ...V_OBJECT },
  };
  const model: LoadedModel = {
    positions,
    states: Uint16Array.from(states),
    usedExtruders: [...new Set(states)].sort((a, b) => a - b),
    sourcePalette: assignments.map((a) => a.previewHex),
    raw,
  };
  const { x: ox, y: oy } = plan.origin;
  const bytes = await exportP3C(model, assignments, {
    projectOverrides: {
      ...TEST_PRINT_PROJECT_OVERRIDES,
      enable_mixed_color_sublayer: '1',
      enable_prime_tower: '1',
      wipe_tower_x: [(plan.wipeTower.x + ox).toString()],
      wipe_tower_y: [(plan.wipeTower.y + oy).toString()],
    },
  });
  return {
    bytes,
    plan,
    parts,
    model,
    mixed: slots.mixed.map((a) => ({
      slot: slots.map.get(a.sourceExtruder)!,
      recipe: a.recipe,
    })),
  };
}
