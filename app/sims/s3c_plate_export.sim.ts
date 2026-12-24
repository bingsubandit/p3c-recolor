// Stage 3C see-through test: the one PLA plate (project/test-prints/s3c-seethrough/REGISTRATION.md). Each piece is its
// own object; pure see-through pieces use the export's see-through construction (100 % zig-zag, 999 shells); a mixture
// is one object of two parts, a 0.2 mm Clear layer and the mixed body on top. Boards and mask carry flush outlines and
// numbers as a second part. Writes the 3MF, layout.json and top-view.svg data. No colour value is written to the logs.
// Run: SIM_OUT=<dir> npx vitest run -c sims/vitest.sims.config.ts sims/s3c_plate_export.sim.ts
import { it, expect } from 'vitest';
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
import {
  BASE_MM,
  BED_BOARD_K,
  BED_BOARD_W,
  BED_MASK,
  BOARD_K_T,
  BOARD_SIZE,
  BOARD_W_T,
  MASK_SIZE,
  MASK_T,
  MIXES,
  MIX_MM,
  PIECES,
  SLOTS,
  bedSpot,
} from '../src/lib/benchmark/s3cPlate';
import {
  boardPlate,
  boxMesh,
  maskPlate,
  type Mesh,
} from '../src/lib/benchmark/s3cPlateMesh';
import { applyPreset } from './lib/s3cPreset';
import { spools } from './lib/s3cPlateSpools';

/** Source extruders: 1..5 are the single filaments by physical slot (6 = Clear), 7.. the mixtures. */
const MIX_EXT: Record<string, number> = { cyan10: 7, cyan40: 8, white10: 9 };
const PRESET =
  '../project/test-prints/s3c-seethrough/generic-pla-p3c-preset.json';
/** Lower-left corner of the prime tower, bed coordinates: the free strip below the boards. */
const TOWER = { x: '100', y: '30' };

interface Part {
  name: string;
  ext: number;
  mesh: Mesh;
}
interface Obj {
  name: string;
  /** lower-left corner on the bed */
  at: [number, number];
  parts: Part[];
}

function objects(): Obj[] {
  const [bx, by] = bedCenter();
  const corner = (c: [number, number], w: number, h: number) =>
    [bx + c[0] - w / 2, by + c[1] - h / 2] as [number, number];
  const out: Obj[] = [];
  for (const p of PIECES) {
    const [w, h] = p.standing ? [p.size[0], p.t] : p.size;
    const height = p.standing ? p.size[1] : p.t;
    const name = `tile ${p.n} ${p.id}`;
    const parts: Part[] = MIXES[p.mat]
      ? [
          {
            name: `${name} base`,
            ext: SLOTS.clear,
            mesh: boxMesh(w, h, 0, BASE_MM),
          },
          {
            name: `${name} mix`,
            ext: MIX_EXT[p.mat],
            mesh: boxMesh(w, h, BASE_MM, BASE_MM + MIX_MM),
          },
        ]
      : [
          {
            name,
            ext: SLOTS[p.mat as 'clear' | 'blue' | 'orange'],
            mesh: boxMesh(w, h, 0, height),
          },
        ];
    out.push({ name, at: corner(bedSpot(p.n), w, h), parts });
  }
  const plate = (
    name: string,
    c: [number, number],
    size: [number, number],
    m: { body: Mesh; inlay: Mesh },
    ext: number,
    ink: number,
  ) =>
    out.push({
      name,
      at: corner(c, size[0], size[1]),
      parts: [
        { name, ext, mesh: m.body },
        { name: `${name} marks`, ext: ink, mesh: m.inlay },
      ],
    });
  plate(
    'black board',
    BED_BOARD_K,
    BOARD_SIZE,
    boardPlate(1, BOARD_K_T),
    SLOTS.black,
    SLOTS.white,
  );
  plate(
    'white board',
    BED_BOARD_W,
    BOARD_SIZE,
    boardPlate(7, BOARD_W_T),
    SLOTS.white,
    SLOTS.black,
  );
  plate(
    'mask',
    BED_MASK,
    MASK_SIZE,
    maskPlate(MASK_T),
    SLOTS.black,
    SLOTS.white,
  );
  return out;
}

const f = (n: number) => String(Math.round(n * 1e4) / 1e4);

async function sourceBytes(objs: Obj[]): Promise<Uint8Array> {
  const z = await JSZip.loadAsync(
    fs.readFileSync('tests/fixtures/files/unpainted_cube.3mf'),
  );
  let res = '';
  let build = '';
  let cfg = '';
  let id = 0;
  for (const o of objs) {
    const partIds: number[] = [];
    for (const p of o.parts) {
      id++;
      partIds.push(id);
      res += `<object id="${id}" type="model"><mesh><vertices>${p.mesh.v
        .map((v) => `<vertex x="${f(v[0])}" y="${f(v[1])}" z="${f(v[2])}"/>`)
        .join('')}</vertices><triangles>${p.mesh.t
        .map((t) => `<triangle v1="${t[0]}" v2="${t[1]}" v3="${t[2]}"/>`)
        .join('')}</triangles></mesh></object>`;
    }
    id++;
    res += `<object id="${id}" type="model"><components>${partIds
      .map((c) => `<component objectid="${c}"/>`)
      .join('')}</components></object>`;
    build += `<item objectid="${id}" transform="1 0 0 0 1 0 0 0 1 ${f(o.at[0])} ${f(o.at[1])} 0"/>`;
    cfg += `<object id="${id}"><metadata key="name" value="${o.name}"/><metadata key="extruder" value="${o.parts[0].ext}"/>${o.parts
      .map(
        (p, i) =>
          `<part id="${partIds[i]}" subtype="normal_part"><metadata key="name" value="${p.name}"/><metadata key="extruder" value="${p.ext}"/></part>`,
      )
      .join('')}</object>`;
  }
  z.file(
    '3D/3dmodel.model',
    `<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Application">BambuStudio-02.09.02.62</metadata><metadata name="BambuStudio:3mfVersion">1</metadata><resources>${res}</resources><build>${build}</build></model>`,
  );
  z.file('Metadata/model_settings.config', `<config>${cfg}</config>`);
  return z.generateAsync({ type: 'uint8array' });
}

/** The three transparent spools print with Bambu Studio's system preset "Generic PLA @BBL P3C". */
async function genericPla(
  bytes: Uint8Array,
  slots: number[],
): Promise<Uint8Array> {
  const z = await JSZip.loadAsync(bytes);
  const name = 'Metadata/project_settings.config';
  const d = JSON.parse(await z.file(name)!.async('string'));
  applyPreset(d, JSON.parse(fs.readFileSync(PRESET, 'utf8')), slots);
  z.file(name, JSON.stringify(d, null, 4));
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

it('s3c see-through plate', async () => {
  const out = process.env.SIM_OUT ?? '../project/test-prints/s3c-seethrough';
  fs.mkdirSync(out, { recursive: true });
  const objs = objects();
  const model = await load(await sourceBytes(objs));
  const exts = [
    ...new Set(objs.flatMap((o) => o.parts.map((p) => p.ext))),
  ].sort((a, b) => a - b);
  const assignments = exts.map((e) => {
    const mat = Object.keys(MIX_EXT).find((k) => MIX_EXT[k] === e);
    const recipe = mat
      ? {
          slots: [SLOTS[MIXES[mat].colour], SLOTS.clear] as number[],
          ratios: [MIXES[mat].share, 1 - MIXES[mat].share],
        }
      : { slots: [e], ratios: [1] };
    return { sourceExtruder: e, recipe, previewHex: '#C0C0C0' };
  });
  const printer = { ...getActivePrinter(), physicalSlots: 6 };
  const bytes = await exportP3C(model, assignments, {
    printer,
    set: { id: DEFAULT_SET_ID + '-s3c', name: 's3c', filaments: spools() },
    projectOverrides: {
      ...TEST_PRINT_PROJECT_OVERRIDES,
      wipe_tower_x: [TOWER.x],
      wipe_tower_y: [TOWER.y],
    },
    seeThroughExtruders: [SLOTS.orange, SLOTS.blue, SLOTS.clear, 7, 8, 9],
  });
  fs.writeFileSync(
    path.join(out, 'P3C see-through test.3mf'),
    await genericPla(bytes, [SLOTS.orange, SLOTS.blue, SLOTS.clear]),
  );
  fs.writeFileSync(
    path.join(out, 'layout.json'),
    JSON.stringify(
      {
        pieces: PIECES.map((p) => ({ ...p, bed_from_centre: bedSpot(p.n) })),
        mixes: MIXES,
        slots: SLOTS,
        boards: { size: BOARD_SIZE, black_t: BOARD_K_T, white_t: BOARD_W_T },
        mask: { size: MASK_SIZE, t: MASK_T },
        bed: { mask: BED_MASK, black: BED_BOARD_K, white: BED_BOARD_W },
      },
      null,
      1,
    ) + '\n',
  );
  expect(objs.length).toBe(PIECES.length + 3);
});
