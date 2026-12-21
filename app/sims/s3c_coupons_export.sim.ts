// Stage 3C job-1 coupons (design: project/research/s3c-transparency-design-2026-12-17.md, section 2): a PETG plate and
// a PLA plate, PROVISIONAL (not to be printed now). Every coupon is its own object (no infill merges between them) and
// the see-through tiles use the export's own construction (markSeeThroughParts: SEE_THROUGH_PART_SETTINGS, 100% zig-zag
// infill, 999 shells). Slot assignments are PLACEHOLDERS (the owner's slot 6 and PETG heads are unknown).
// RESERVED tiles are named so in the part name and in assignment.json; the file holds no colour values.
// Run: SIM_OUT=<dir> npx vitest run -c sims/vitest.sims.config.ts sims/s3c_coupons_export.sim.ts
import { it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import {
  exportP3C,
  TEST_PRINT_PROJECT_OVERRIDES,
} from '../src/lib/threemf/export';
import { load } from '../src/lib/threemf/load';
import { assignmentFor } from '../src/lib/optimizer';
import { bedCenter } from '../src/lib/textured';

type Mat =
  | 'clear PETG'
  | 'teal PETG'
  | 'Mist Black PLA'
  | 'Overture black PLA'
  | 'Jade White PLA';
type Kind = 'tile' | 'fin' | 'board' | 'mask';
interface Item {
  name: string;
  mat: Mat;
  kind: Kind;
  /** thickness (tile, board, mask) or fin thickness, mm */
  t: number;
  /** size along x, y, z of the built box (mm) */
  size: [number, number, number];
  /** centre offset from the bed centre, mm */
  at: [number, number];
  role: 'fit' | 'reserved' | 'reference' | 'diagnostic';
  note?: string;
}

/** Side length of a tile: max(20, 8 + 2 t) (design section 2). */
export const side = (t: number) => Math.max(20, 8 + 2 * t);
const FIN_W = 20;
const FIN_H = 14;
const BOARD: [number, number, number] = [100, 60, 1.2];
/**
 * Mask: 3 x 3 square through-windows. Every tile sits centred on its own window, so the layout is derived from the
 * tile sizes: S_TILE = 20 mm (side of every tile up to 6 mm thick), S_MAX = 28 mm (clear 10 mm, the widest tile) and
 * the 8 mm gap of plate A between neighbouring 20 mm tiles. Pitch P = S_TILE + GAP = 28 mm in x and y. Then
 * (a) neighbouring 20 mm tiles are GAP = 8 mm apart; (b) a 28 mm tile centred on a window leaves
 * MARGIN = P - S_MAX/2 - WINDOW/2 = 8 mm to the edge of every neighbouring window (no tile overlaps another window);
 * (c) the rim around the outer windows is MARGIN, so a 28 mm tile stays on the mask. Only one 28 mm tile is used
 * (two would touch: P - S_MAX = 0).
 */
export const WINDOW = 12;
export const S_TILE = 20;
export const S_MAX = 28;
export const GAP = 8;
export const PITCH = S_TILE + GAP;
export const MARGIN = PITCH - S_MAX / 2 - WINDOW / 2;
export const MASK_RIM_X = 16;
export const MASK: [number, number, number] = [
  2 * MASK_RIM_X + 2 * PITCH + WINDOW,
  2 * MARGIN + 2 * PITCH + WINDOW,
  1.2,
];
export const WIN_X = [-PITCH, 0, PITCH].map((d) => MASK[0] / 2 + d);
export const WIN_Y = [-PITCH, 0, PITCH].map((d) => MASK[1] / 2 + d);

const tile = (
  mat: Mat,
  t: number,
  at: [number, number],
  role: Item['role'],
): Item => {
  const s = side(t);
  return {
    name: `${role === 'reserved' ? 'RESERVED ' : ''}${mat} tile ${t} mm`,
    mat,
    kind: 'tile',
    t,
    size: [s, s, t],
    at,
    role,
  };
};
const fin = (mat: Mat, t: number, at: [number, number]): Item => ({
  name: `${mat} fin ${t} mm upright`,
  mat,
  kind: 'fin',
  t,
  size: [FIN_W, t, FIN_H],
  at,
  role: 'diagnostic',
  note: 'printed upright (layers along the thin axis); laid flat for photos',
});

// Plate A (PETG), revised Dec 18: colourless (Bambu PETG Translucent Clear) and Bambu PETG Translucent Teal (design
// "Rev. Dec 17" plate A table). Cloudy white and black PETG are the optional add-on A+, NOT on this plate.
// Rows of tiles at pitch 28 (8 mm gap), every piece well under 130 mm.
const X4 = [-42, -14, 14, 42];
export const PLATE_A: Item[] = [
  tile('clear PETG', 1, [X4[0], 24], 'fit'),
  tile('clear PETG', 2, [X4[1], 24], 'fit'),
  tile('clear PETG', 4, [X4[2], 24], 'fit'),
  tile('clear PETG', 6, [X4[3], 24], 'reserved'),
  tile('teal PETG', 1, [X4[0], 0], 'fit'),
  tile('teal PETG', 2, [X4[1], 0], 'fit'),
  tile('teal PETG', 3, [X4[2], 0], 'reserved'),
  tile('teal PETG', 4, [X4[3], 0], 'fit'),
  tile('clear PETG', 10, [-38, -28], 'fit'),
  fin('clear PETG', 3, [-8, -28]),
  tile('teal PETG', 6, [24, -28], 'fit'),
];
// Plate B (PLA): boards and mask on the left, Mist Black tiles on the right.
const BX = [27, 55, 83];
export const PLATE_B: Item[] = [
  tile('Mist Black PLA', 0.4, [BX[0], 60], 'fit'),
  tile('Mist Black PLA', 1, [BX[1], 60], 'fit'),
  tile('Mist Black PLA', 2, [BX[2], 60], 'fit'),
  tile('Mist Black PLA', 3, [BX[0], 32], 'reserved'),
  tile('Mist Black PLA', 4, [BX[1], 32], 'fit'),
  fin('Mist Black PLA', 1, [BX[2], 32]),
  {
    name: 'K board (Overture black PLA)',
    mat: 'Overture black PLA',
    kind: 'board',
    t: BOARD[2],
    size: BOARD,
    at: [-55, -35],
    role: 'reference',
  },
  {
    name: 'W board (Jade White PLA)',
    mat: 'Jade White PLA',
    kind: 'board',
    t: BOARD[2],
    size: BOARD,
    at: [55, -35],
    role: 'reference',
  },
  {
    name: 'transmission mask (Overture black PLA, 9 windows)',
    mat: 'Overture black PLA',
    kind: 'mask',
    t: MASK[2],
    size: MASK,
    at: [-55, 47],
    role: 'reference',
  },
];

/** Placeholder source extruder -> physical slot (the owner's PETG heads and slot 6 are unknown). */
export const SLOTS: Record<Mat, number> = {
  'clear PETG': 1,
  'teal PETG': 2,
  'Mist Black PLA': 1,
  'Overture black PLA': 4,
  'Jade White PLA': 5,
};
const EXTRUDER: Record<Mat, number> = {
  'clear PETG': 1,
  'teal PETG': 2,
  'Mist Black PLA': 1,
  'Overture black PLA': 2,
  'Jade White PLA': 3,
};

type V3 = [number, number, number];
interface Mesh {
  v: V3[];
  t: [number, number, number][];
}

/** Closed box [0,x] x [0,y] x [0,z], outward winding. */
export function box([x, y, z]: V3): Mesh {
  const v: V3[] = [
    [0, 0, 0],
    [x, 0, 0],
    [x, y, 0],
    [0, y, 0],
    [0, 0, z],
    [x, 0, z],
    [x, y, z],
    [0, y, z],
  ];
  const t: Mesh['t'] = [
    [0, 2, 1],
    [0, 3, 2],
    [4, 5, 6],
    [4, 6, 7],
    [0, 1, 5],
    [0, 5, 4],
    [1, 2, 6],
    [1, 6, 5],
    [2, 3, 7],
    [2, 7, 6],
    [3, 0, 4],
    [3, 4, 7],
  ];
  return { v, t };
}

/** Plate [0,x] x [0,y] x [0,z] with square through-windows (win lists the window centres), a closed manifold mesh. */
export function maskMesh(
  [x, y, z]: V3,
  cx: number[],
  cy: number[],
  w: number,
): Mesh {
  const xs = [0, ...cx.flatMap((c) => [c - w / 2, c + w / 2]), x];
  const ys = [0, ...cy.flatMap((c) => [c - w / 2, c + w / 2]), y];
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  const hole = (i: number, j: number) =>
    i >= 0 &&
    j >= 0 &&
    i < nx &&
    j < ny &&
    cx.some((c) => Math.abs((xs[i] + xs[i + 1]) / 2 - c) < w / 2) &&
    cy.some((c) => Math.abs((ys[j] + ys[j + 1]) / 2 - c) < w / 2);
  const solid = (i: number, j: number) =>
    i >= 0 && j >= 0 && i < nx && j < ny && !hole(i, j);
  const v: V3[] = [];
  const id = new Map<string, number>();
  const vid = (i: number, j: number, k: 0 | 1) => {
    const key = `${i},${j},${k}`;
    let n = id.get(key);
    if (n === undefined) {
      n = v.length;
      v.push([xs[i], ys[j], k ? z : 0]);
      id.set(key, n);
    }
    return n;
  };
  const t: Mesh['t'] = [];
  const quad = (a: number, b: number, c: number, d: number) =>
    t.push([a, b, c], [a, c, d]);
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      if (!solid(i, j)) continue;
      // top (+z) and bottom (-z)
      quad(
        vid(i, j, 1),
        vid(i + 1, j, 1),
        vid(i + 1, j + 1, 1),
        vid(i, j + 1, 1),
      );
      quad(
        vid(i, j, 0),
        vid(i, j + 1, 0),
        vid(i + 1, j + 1, 0),
        vid(i + 1, j, 0),
      );
      // walls where the neighbour is empty (outside or window)
      if (!solid(i, j - 1))
        quad(vid(i, j, 0), vid(i + 1, j, 0), vid(i + 1, j, 1), vid(i, j, 1));
      if (!solid(i, j + 1))
        quad(
          vid(i + 1, j + 1, 0),
          vid(i, j + 1, 0),
          vid(i, j + 1, 1),
          vid(i + 1, j + 1, 1),
        );
      if (!solid(i - 1, j))
        quad(vid(i, j + 1, 0), vid(i, j, 0), vid(i, j, 1), vid(i, j + 1, 1));
      if (!solid(i + 1, j))
        quad(
          vid(i + 1, j, 0),
          vid(i + 1, j + 1, 0),
          vid(i + 1, j + 1, 1),
          vid(i + 1, j, 1),
        );
    }
  return { v, t };
}

const f = (n: number) => String(Math.round(n * 1e6) / 1e6);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** The source 3MF: one object per item, extruder metadata = the placeholder source extruder, bed-centred. */
async function sourceBytes(items: Item[]): Promise<Uint8Array> {
  const [bx, by] = bedCenter();
  const z = await JSZip.loadAsync(
    fs.readFileSync('tests/fixtures/files/unpainted_cube.3mf'),
  );
  let res = '';
  let build = '';
  let cfg = '';
  items.forEach((it, k) => {
    const id = k + 1;
    const m =
      it.kind === 'mask'
        ? maskMesh(it.size, WIN_X, WIN_Y, WINDOW)
        : box(it.size);
    res += `<object id="${id}" type="model"><mesh><vertices>${m.v
      .map((p) => `<vertex x="${f(p[0])}" y="${f(p[1])}" z="${f(p[2])}"/>`)
      .join('')}</vertices><triangles>${m.t
      .map((q) => `<triangle v1="${q[0]}" v2="${q[1]}" v3="${q[2]}"/>`)
      .join('')}</triangles></mesh></object>`;
    const tx = bx + it.at[0] - it.size[0] / 2;
    const ty = by + it.at[1] - it.size[1] / 2;
    build += `<item objectid="${id}" transform="1 0 0 0 1 0 0 0 1 ${f(tx)} ${f(ty)} 0"/>`;
    cfg += `<object id="${id}"><metadata key="name" value="${esc(it.name)}"/><metadata key="extruder" value="${EXTRUDER[it.mat]}"/><part id="${id}" subtype="normal_part"><metadata key="name" value="${esc(it.name)}"/><metadata key="extruder" value="${EXTRUDER[it.mat]}"/></part></object>`;
  });
  z.file(
    '3D/3dmodel.model',
    `<?xml version="1.0"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Application">BambuStudio-02.09.02.62</metadata><metadata name="BambuStudio:3mfVersion">1</metadata><resources>${res}</resources><build>${build}</build></model>`,
  );
  z.file('Metadata/model_settings.config', `<config>${cfg}</config>`);
  return z.generateAsync({ type: 'uint8array' });
}

/** Extruders that carry see-through (clear, tinted) or otherwise optically measured solid tiles. */
const SEE_THROUGH: Mat[] = ['clear PETG', 'teal PETG', 'Mist Black PLA'];

/**
 * PETG filament settings for the PETG heads: Bambu Studio's own SYSTEM preset "Bambu PETG Translucent @BBL P3C" (Maia
 * prints PETG on default settings), flattened and recorded by `tools/studio_preset_snapshot.py` in
 * `project/test-prints/s3c-job1/petg-translucent-p3c-preset.json` (name, profile bundle version, Studio version). It
 * replaces the hand-written Generic PETG approximation of Dec 17. Every preset key that the template's project settings
 * hold as a per-filament array is applied to the PETG slots (1 or 2 values per filament, the preset's array broadcast or
 * cut to that width); `filament_settings_id` becomes the preset name.
 */
export const PETG_PRESET_FILE = path.resolve(
  __dirname,
  '../../project/test-prints/s3c-job1/petg-translucent-p3c-preset.json',
);

export function petgPresetSettings(): {
  preset: string;
  settings: Record<string, unknown>;
} {
  return JSON.parse(fs.readFileSync(PETG_PRESET_FILE, 'utf8'));
}

/** Pure: apply a flattened preset to the filaments `slots` (1-based) of a project_settings object; returns the keys set. */
export function applyPreset(
  d: Record<string, unknown>,
  preset: { preset: string; settings: Record<string, unknown> },
  slots: number[],
): string[] {
  const n = (d.filament_colour as string[]).length;
  const done: string[] = [];
  for (const [k, v] of Object.entries(preset.settings)) {
    const a = d[k];
    if (!Array.isArray(a) || !Array.isArray(v) || a.length % n) continue;
    const per = a.length / n;
    if (per > 2 || v.length === 0) continue;
    for (const slot of slots)
      for (let j = 0; j < per; j++)
        a[(slot - 1) * per + j] = v[Math.min(j, v.length - 1)];
    done.push(k);
  }
  const ids = d.filament_settings_id as string[];
  for (const slot of slots) ids[slot - 1] = preset.preset;
  return done;
}

export async function petgProfile(
  bytes: Uint8Array,
  slots: number[],
): Promise<Uint8Array> {
  const z = await JSZip.loadAsync(bytes);
  const name = 'Metadata/project_settings.config';
  const d = JSON.parse(await z.file(name)!.async('string'));
  applyPreset(d, petgPresetSettings(), slots);
  z.file(name, JSON.stringify(d, null, 4));
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

async function build(items: Item[]) {
  const model = await load(await sourceBytes(items));
  const used = [...new Set(items.map((i) => EXTRUDER[i.mat]))].sort();
  // PETG and PLA never share a plate: the EXTRUDER numbers are reused, so the map is built per plate
  const slotOfExt = new Map(items.map((i) => [EXTRUDER[i.mat], SLOTS[i.mat]]));
  const asg = used.map((e) =>
    assignmentFor(e, { slots: [slotOfExt.get(e)!], ratios: [1] }),
  );
  const seeExt = [
    ...new Set(
      items
        .filter((i) => SEE_THROUGH.includes(i.mat))
        .map((i) => EXTRUDER[i.mat]),
    ),
  ];
  const bytes = await exportP3C(model, asg, {
    projectOverrides: { ...TEST_PRINT_PROJECT_OVERRIDES },
    seeThroughExtruders: seeExt,
  });
  return items.some((i) => i.mat.endsWith('PETG'))
    ? petgProfile(bytes, [...slotOfExt.values()])
    : bytes;
}

it('s3c job-1 coupon plates', async () => {
  const out = process.env.SIM_OUT ?? '../project/test-prints/s3c-job1';
  fs.mkdirSync(out, { recursive: true });
  for (const [file, items] of [
    ['s3c_job1_plateA_petg_provisional.3mf', PLATE_A],
    ['s3c_job1_plateB_pla_provisional.3mf', PLATE_B],
  ] as const) {
    for (const i of items) expect(Math.max(...i.size)).toBeLessThanOrEqual(130);
    fs.writeFileSync(path.join(out, file), await build([...items]));
  }
  const rec = (plate: string, items: Item[]) => ({
    plate,
    file: plate === 'A' ? 'plateA_petg' : 'plateB_pla',
    items: items.map((i) => ({
      name: i.name,
      material: i.mat,
      kind: i.kind,
      role: i.role,
      thickness_mm: i.t,
      size_mm: i.size,
      centre_from_bed_centre_mm: i.at,
      placeholderSlot: SLOTS[i.mat],
      ...(i.note ? { note: i.note } : {}),
      ...(i.kind === 'mask'
        ? {
            windows_mm: WINDOW,
            windowCentresX: WIN_X,
            windowCentresY: WIN_Y,
          }
        : {}),
    })),
  });
  fs.writeFileSync(
    path.join(out, 'assignment.json'),
    JSON.stringify(
      {
        status:
          'PROVISIONAL, not to be printed: slots are placeholders, no colour values',
        design: 'project/research/s3c-transparency-design-2026-12-17.md',
        plates: [rec('A', PLATE_A), rec('B', PLATE_B)],
      },
      null,
      1,
    ) + '\n',
  );
});
