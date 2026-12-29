// Candidate calibration prints for see-through filaments, to be sliced for time and weight only; nothing here is handed
// out. Design: project/research/transparent-calibration-design-2026-12.md. Lengths mm; no colour values.
//   card    one piece, printed face down: four steps, each over bonded black, over bonded white and open
//   holder  black plate with a keyed channel, floor half open; strip and strip-standing: the loose step strip for it
//   card-up-*, card-standing-*: the card without its open row, all cells level at the photographed face, which is the
//           top (ironed as *-ironed) or a printed wall; walls between the cells black, white, or white with a black core
//   upright one piece standing: stepped wall, air slot, black and white back wall, two open columns
// Run from app/: SIM_OUT=<dir> npx vitest run -c sims/vitest.sims.config.ts sims/transcal_plates.sim.ts
import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import {
  exportP3C,
  TEST_PRINT_PROJECT_OVERRIDES,
} from '../src/lib/threemf/export';
import { load } from '../src/lib/threemf/load';
import { bedCenter } from '../src/lib/textured';
import { DEFAULT_SET_ID } from '../src/lib/filaments';
import { getActivePrinter } from '../src/lib/printers';
import { cellsMesh, type Mesh } from '../src/lib/benchmark/s3cPlateMesh';
import { applyPreset } from './lib/s3cPreset';
import { spools } from './lib/s3cPlateSpools';

type Slot = 'clear' | 'black' | 'white';
const SLOT: Record<Slot, number> = { black: 4, white: 5, clear: 6 };
/** A box and its filament; a later box replaces an earlier one, null cuts a hole. */
interface Box {
  b: [number, number, number, number, number, number];
  m: Slot | null;
}
const box = (
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  m: Slot | null,
): Box => ({ b: [x0, x1, y0, y1, z0, z1], m });

const STEPS = [0.8, 2, 4, 6];
const CELL = 12;
const WALL = 1.2;
const REF = 6;
const FLOOR_K = 0.6;
const FLOOR_W = 1;

/** Columns of the card, left to right: a reference, two steps, a reference, two steps, a reference. */
function columns(): { x: number; w: number; step: number | null }[] {
  let x = WALL;
  return [null, 0, 1, null, 2, 3, null].map((step) => {
    const w = step === null ? REF : CELL;
    const c = { x, w, step };
    x += w + WALL;
    return c;
  });
}

/** Face down: z = 0 is the face the camera sees. Rows: over black, over white, open. */
function card(): Box[] {
  const cols = columns();
  const width = cols.at(-1)!.x + REF + WALL;
  const rowY = [0, 1, 2].map((i) => WALL + i * (CELL + WALL));
  const height = rowY[2] + CELL + WALL;
  const out: Box[] = [];
  // walls between the cells: as deep as the deeper neighbour with its floor
  const depth = cols.map((c) =>
    c.step === null ? FLOOR_W + FLOOR_K : STEPS[c.step] + FLOOR_W + FLOOR_K,
  );
  cols.forEach((c, i) => {
    const deep = (j: number) => depth[j] ?? 0;
    const y1 = height;
    out.push(box(c.x, c.x + c.w, 0, y1, 0, depth[i], 'black'));
    const left = Math.max(deep(i - 1), depth[i]);
    out.push(box(c.x - WALL, c.x, 0, y1, 0, left, 'black'));
    if (i === cols.length - 1)
      out.push(box(c.x + c.w, width, 0, y1, 0, depth[i], 'black'));
  });
  cols.forEach((c, i) => {
    const [x0, x1] = [c.x, c.x + c.w];
    const [k, w, open] = rowY;
    if (c.step === null) {
      // reference column: black (the body itself), white, open
      out.push(box(x0, x1, w, w + CELL, 0, FLOOR_W, 'white'));
      out.push(box(x0, x1, open, open + CELL, 0, depth[i], null));
      return;
    }
    const t = STEPS[c.step];
    out.push(box(x0, x1, k, k + CELL, 0, t, 'clear'));
    out.push(box(x0, x1, w, w + CELL, 0, t, 'clear'));
    out.push(box(x0, x1, w, w + CELL, t, t + FLOOR_W, 'white'));
    out.push(box(x0, x1, open, open + CELL, 0, t, 'clear'));
    out.push(box(x0, x1, open, open + CELL, t, depth[i], null));
  });
  return out;
}

/** Side walls of the level card: outer rim, so that room light does not enter through it. */
const RIM = 2;
/**
 * The card built backwards from its face y = 0: rows over black and over white one above the other, or side by side.
 * Walls black, white, or white with a black core; the back is black in every case.
 */
function levelCard(long: boolean, walls: Slot | 'core'): Box[] {
  const deep = Math.max(...STEPS) + FLOOR_W + FLOOR_K;
  const rim = walls === 'black' ? WALL : RIM;
  const out: Box[] = [];
  const up = rim + CELL + WALL;
  const top = (long ? rim : up) + CELL + rim;
  const body: Slot = walls === 'black' ? 'black' : 'white';
  let x = rim;
  const cell = (z: number, t: number, floor: Slot) => {
    out.push(box(x, x + CELL, 0, t, z, z + CELL, 'clear'));
    const d = floor === 'white' ? FLOOR_W : FLOOR_K;
    out.push(box(x, x + CELL, t, t + d, z, z + CELL, floor));
  };
  const steps = long
    ? [null, 0, 0, 1, 1, null, 2, 2, 3, 3, null]
    : [null, 0, 1, null, 2, 3, null];
  steps.forEach((s, i) => {
    if (s === null) {
      const half = CELL / 2;
      const z = long ? rim + half : up;
      out.push(box(x, x + REF, 0, FLOOR_W, rim, z, 'black'));
      out.push(
        box(x, x + REF, 0, FLOOR_W, z, long ? z + half : z + CELL, 'white'),
      );
      x += REF + WALL;
    } else {
      if (long) cell(rim, STEPS[s], steps[i - 1] === s ? 'white' : 'black');
      else {
        cell(rim, STEPS[s], 'black');
        cell(up, STEPS[s], 'white');
      }
      x += CELL + WALL;
    }
    // one line of black inside the wall to the next cell
    if (walls === 'core' && i < steps.length - 1)
      out.push(box(x - 0.8, x - 0.4, 0, deep, 0, top, 'black'));
  });
  if (walls === 'core' && !long)
    out.push(box(0, x, 0, deep, up - 0.8, up - 0.4, 'black'));
  const width = x - WALL + rim;
  return [
    box(0, width, 0, deep, 0, top, body),
    ...out,
    box(0, width, deep - FLOOR_K, deep, 0, top, 'black'),
  ];
}
/** The same card with its face on top. */
const cardUp = (walls: Slot | 'core') =>
  levelCard(false, walls).map(({ b, m }) => ({
    b: [b[0], b[1], b[4], b[5], -b[3], -b[2]] as Box['b'],
    m,
  }));

const PAD_Y = 26;
const FIT = 0.2;
const LEDGE = 0.4;
/** The loose strip: four steps side by side, slots from below for the ribs, one cut corner as the key. */
function strip(standing: boolean): Box[] {
  const slot = WALL + 2 * FIT;
  const out: Box[] = [];
  STEPS.forEach((t, i) => {
    const x = i * (CELL + slot);
    out.push(box(x, x + CELL, 0, PAD_Y, 0, t, 'clear'));
    if (i) out.push(box(x - slot, x, 0, PAD_Y, 0.4, 0.8, 'clear'));
  });
  out.push(box(0, 3, 0, 3, 0, 9, null));
  return standing
    ? out.map(({ b, m }) => ({ b: [b[0], b[1], b[4], b[5], b[2], b[3]], m }))
    : out;
}
function holder(): Box[] {
  const slot = WALL + 2 * FIT;
  const len = 4 * CELL + 3 * slot + 2 * FIT;
  const rim = REF + 2 * WALL;
  const [W, H] = [len + 2 * rim, PAD_Y + 2 * FIT + 2 * rim];
  const x0 = rim;
  const y0 = rim;
  const top = 0.4 + LEDGE + 0.8;
  const out = [
    box(0, W, 0, H, 0, top, 'black'),
    box(x0, x0 + len, y0, y0 + PAD_Y + 2 * FIT, 0.4, top, null),
    // the key: the corner the strip lacks
    box(x0, x0 + 3 - FIT, y0, y0 + 3 - FIT, 0.4, top, 'black'),
  ];
  // two rails carry the strip 0.4 mm above the black floor
  for (const y of [y0, y0 + PAD_Y + 2 * FIT - 1])
    out.push(box(x0 + 3, x0 + len, y, y + 1, 0.4, 0.4 + LEDGE, 'black'));
  for (let i = 0; i < 4; i++) {
    const x = x0 + FIT + i * (CELL + slot);
    out.push(box(x, x + CELL, y0 + 14, y0 + 25, 0, 0.4, null));
  }
  for (const x of [WALL, W - WALL - REF]) {
    out.push(box(x, x + REF, y0, y0 + CELL, top - 1, top, 'white'));
    out.push(box(x, x + REF, y0 + 14, y0 + 14 + CELL, 0, top, null));
  }
  return out;
}

const SLOTGAP = 1.2;
/** Upright: front face y = 0, steps grow backwards, then an air slot and the back wall; z is up. */
function upright(): Box[] {
  const H = 20;
  const foot = 1.6;
  const back = Math.max(...STEPS) + SLOTGAP;
  const out = [
    box(
      0,
      5 * (WALL + REF) + 8 * (CELL + WALL),
      -4,
      back + 6,
      0,
      foot,
      'black',
    ),
  ];
  let x = 0;
  const z1 = foot + H;
  const wall = () => {
    out.push(box(x, x + WALL, 0, back + 1.6, foot, z1, 'black'));
    x += WALL;
  };
  wall();
  [null, 0, 0, null, 1, 1, null, 2, 2, null, 3, 3].forEach((s, i, all) => {
    if (s === null) {
      out.push(box(x, x + REF, 0, 1.6, foot, z1, 'white'));
      out.push(box(x, x + REF, 1.6, 2.4, foot, z1, 'black'));
      x += REF;
    } else {
      out.push(box(x, x + CELL, 0, STEPS[s], foot, z1, 'clear'));
      const white = all[i - 1] === s;
      const b0 = STEPS[s] + SLOTGAP;
      out.push(
        box(x, x + CELL, b0, b0 + 1.6, foot, z1, white ? 'white' : 'black'),
      );
      x += CELL;
    }
    wall();
  });
  return out;
}

function parts(boxes: Box[]): { m: Slot; mesh: Mesh }[] {
  const lo = [0, 2, 4].map((k) => Math.min(...boxes.map((c) => c.b[k])));
  const s = boxes.map((c) => ({
    m: c.m,
    b: c.b.map((v, k) => v - lo[k >> 1]),
  }));
  const ax = (k: number) => s.flatMap((c) => [c.b[k], c.b[k + 1]]);
  const at = (x: number, y: number, z: number) =>
    s.findLast(
      ({ b }) =>
        x > b[0] && x < b[1] && y > b[2] && y < b[3] && z > b[4] && z < b[5],
    )?.m ?? null;
  return (['black', 'white', 'clear'] as Slot[])
    .map((m) => ({
      m,
      mesh: cellsMesh(ax(0), ax(2), ax(4), (x, y, z) => at(x, y, z) === m),
    }))
    .filter((p) => p.mesh.t.length);
}

const f = (n: number) => String(Math.round(n * 1e4) / 1e4);
async function source(name: string, ps: ReturnType<typeof parts>) {
  const z = await JSZip.loadAsync(
    fs.readFileSync('tests/fixtures/files/unpainted_cube.3mf'),
  );
  const max = [0, 1].map((k) =>
    Math.max(...ps.flatMap((p) => p.mesh.v.map((v) => v[k]))),
  );
  const [bx, by] = bedCenter();
  const objs = ps
    .map(
      ({ mesh }, i) =>
        `<object id="${i + 1}" type="model"><mesh><vertices>${mesh.v
          .map((v) => `<vertex x="${f(v[0])}" y="${f(v[1])}" z="${f(v[2])}"/>`)
          .join('')}</vertices><triangles>${mesh.t
          .map((t) => `<triangle v1="${t[0]}" v2="${t[1]}" v3="${t[2]}"/>`)
          .join('')}</triangles></mesh></object>`,
    )
    .join('');
  const id = ps.length + 1;
  z.file(
    '3D/3dmodel.model',
    `<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Application">BambuStudio-02.09.02.62</metadata><metadata name="BambuStudio:3mfVersion">1</metadata><resources>${objs}<object id="${id}" type="model"><components>${ps
      .map((_, i) => `<component objectid="${i + 1}"/>`)
      .join('')}</components></object></resources><build><item objectid="${id}" transform="1 0 0 0 1 0 0 0 1 ${f(bx - max[0] / 2)} ${f(by - max[1] / 2)} 0"/></build></model>`,
  );
  z.file(
    'Metadata/model_settings.config',
    `<config><object id="${id}"><metadata key="name" value="${name}"/><metadata key="extruder" value="${SLOT[ps[0].m]}"/>${ps
      .map(
        (p, i) =>
          `<part id="${i + 1}" subtype="normal_part"><metadata key="name" value="${name} ${p.m}"/><metadata key="extruder" value="${SLOT[p.m]}"/></part>`,
      )
      .join('')}</object></config>`,
  );
  return z.generateAsync({ type: 'uint8array' });
}

const DESIGNS: Record<string, () => Box[]> = {
  card,
  holder,
  strip: () => strip(false),
  'strip-standing': () => strip(true),
  upright,
  'card-up-black': () => cardUp('black'),
  'card-up-white': () => cardUp('white'),
  'card-up-white-ironed': () => cardUp('white'),
  'card-up-core': () => cardUp('core'),
  'card-standing-white': () => levelCard(false, 'white'),
  'card-standing-long-black': () => levelCard(true, 'black'),
  'card-standing-long-white': () => levelCard(true, 'white'),
  'card-standing-long-core': () => levelCard(true, 'core'),
};

it('candidate prints', async () => {
  const out = process.env.SIM_OUT!;
  fs.mkdirSync(out, { recursive: true });
  const preset = JSON.parse(
    fs.readFileSync(
      '../project/test-prints/s3c-seethrough/generic-pla-p3c-preset.json',
      'utf8',
    ),
  );
  for (const [name, make] of Object.entries(DESIGNS)) {
    const ps = parts(make());
    const model = await load(await source(name, ps));
    const bytes = await exportP3C(
      model,
      ps
        .map((p) => SLOT[p.m])
        .sort((a, b) => a - b)
        .map((e) => ({
          sourceExtruder: e,
          recipe: { slots: [e], ratios: [1] },
          previewHex: '#C0C0C0',
        })),
      {
        printer: { ...getActivePrinter(), physicalSlots: 6 },
        set: { id: `${DEFAULT_SET_ID}-transcal`, name, filaments: spools() },
        projectOverrides: TEST_PRINT_PROJECT_OVERRIDES,
        seeThroughExtruders: ps.map((p) => SLOT[p.m]), // every part solid
      },
    );
    const z = await JSZip.loadAsync(bytes);
    const cfg = 'Metadata/project_settings.config';
    const d = JSON.parse(await z.file(cfg)!.async('string'));
    applyPreset(d, preset, [SLOT.clear]);
    if (name.endsWith('ironed')) d.ironing_type = 'topmost';
    z.file(cfg, JSON.stringify(d, null, 4));
    fs.writeFileSync(
      path.join(out, `${name}.3mf`),
      await z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }),
    );
    const hi = [0, 1, 2].map((k) =>
      Math.max(...ps.flatMap((p) => p.mesh.v.map((v) => v[k]))),
    );
    console.log(name, hi.map(f).join(' x '), 'mm');
  }
  expect(Object.keys(DESIGNS).length).toBe(13);
}, 600_000);
