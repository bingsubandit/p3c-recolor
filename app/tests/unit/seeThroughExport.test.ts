import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { assignmentFor } from '../../src/lib/optimizer';
import { load } from '../../src/lib/threemf/load';
import {
  SEE_THROUGH_PART_SETTINGS,
  exportP3C,
  markSeeThroughParts,
} from '../../src/lib/threemf/export';
import { check3mf, hasPython } from '../check3mf';
import { fixtureBytes } from '../helpers';

const VERTS = [
  [0, 0, 0],
  [20, 0, 0],
  [20, 20, 0],
  [0, 20, 0],
  [0, 0, 20],
  [20, 0, 20],
  [20, 20, 20],
  [0, 20, 20],
];
const TRIS = [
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
const meshXml = (id: number, dx: number) =>
  `<object id="${id}" type="model"><mesh><vertices>${VERTS.map(
    (v) => `<vertex x="${v[0] + dx}" y="${v[1]}" z="${v[2]}"/>`,
  ).join('')}</vertices><triangles>${TRIS.map(
    (t) => `<triangle v1="${t[0]}" v2="${t[1]}" v3="${t[2]}"/>`,
  ).join('')}</triangles></mesh></object>`;

/** One object of two TOUCHING closed cubes: part 1 extruder 2, part 2 extruder 3 (the shared face is at x = 20). */
async function touching(): Promise<Uint8Array> {
  const z = await JSZip.loadAsync(fixtureBytes('unpainted_cube.3mf'));
  z.file(
    '3D/3dmodel.model',
    `<?xml version="1.0"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Application">BambuStudio-02.09.02.62</metadata><metadata name="BambuStudio:3mfVersion">1</metadata><resources>${meshXml(1, 0)}${meshXml(2, 20)}<object id="10" type="model"><components><component objectid="1"/><component objectid="2"/></components></object></resources><build><item objectid="10" transform="1 0 0 0 1 0 0 0 1 100 100 0"/></build></model>`,
  );
  z.file(
    'Metadata/model_settings.config',
    `<config><object id="10"><metadata key="extruder" value="1"/><part id="1" subtype="normal_part"><metadata key="extruder" value="2"/></part><part id="2" subtype="normal_part"><metadata key="extruder" value="3"/></part></object></config>`,
  );
  return z.generateAsync({ type: 'uint8array' });
}

const partBlocks = (ms: string) =>
  [...ms.matchAll(/<part\b[\s\S]*?<\/part>/g)].map((m) => m[0]);

describe('markSeeThroughParts', () => {
  it('writes 100% zig-zag infill on the parts of the see-through extruders only', () => {
    const ms =
      '<config><object id="1"><metadata key="extruder" value="1"/>' +
      '<part id="1"><metadata key="extruder" value="2"/></part>' +
      '<part id="2"><metadata key="extruder" value="3"/></part></object></config>';
    const r = markSeeThroughParts(ms, new Set([2]));
    expect(r.marked).toBe(1);
    const [a, b] = partBlocks(r.text);
    expect(a).toContain('key="sparse_infill_density" value="100%"');
    expect(a).toContain('key="sparse_infill_pattern" value="zig-zag"');
    expect(a).toContain('key="top_shell_layers" value="999"');
    expect(b).not.toContain('sparse_infill');
    // the object itself is untouched
    expect(r.text.split('<part')[0]).not.toContain('sparse_infill');
  });
  it('a part without its own extruder uses its object extruder; a self-closing part is opened', () => {
    const ms =
      '<config><object id="1"><metadata key="extruder" value="4"/>' +
      '<part id="1"/><part id="2"><metadata key="extruder" value="1"/></part></object></config>';
    const r = markSeeThroughParts(ms, new Set([4]));
    expect(r.marked).toBe(1);
    expect(partBlocks(r.text)[0]).toContain('value="100%"');
    expect(partBlocks(r.text)).toHaveLength(2);
  });
  it('an object without parts gets the setting itself; an existing value is replaced', () => {
    const ms =
      '<config><object id="1"><metadata key="extruder" value="1"/>' +
      '<metadata key="sparse_infill_density" value="15%"/></object></config>';
    const r = markSeeThroughParts(ms, new Set([1]));
    expect(r.text.match(/sparse_infill_density/g)).toHaveLength(1);
    expect(r.text).toContain('key="sparse_infill_density" value="100%"');
    expect(markSeeThroughParts(ms, new Set([2])).text).toBe(ms);
  });
  it('uses the keys of the swatch and calibration prints', () => {
    expect(SEE_THROUGH_PART_SETTINGS).toEqual({
      sparse_infill_density: '100%',
      sparse_infill_pattern: 'zig-zag',
      top_shell_layers: '999',
      bottom_shell_layers: '999',
    });
  });
});

describe('export of a see-through part', () => {
  const assignments = [
    assignmentFor(2, { slots: [5], ratios: [1] }),
    assignmentFor(3, { slots: [1], ratios: [1] }),
  ];
  it('marks only the see-through part, in its filament slot; the touching neighbour keeps its settings', async () => {
    const m = await load(await touching());
    const bytes = await exportP3C(m, assignments, { seeThroughExtruders: [2] });
    const z = await JSZip.loadAsync(bytes);
    const ms = await z.file('Metadata/model_settings.config')!.async('string');
    const [clear, other] = partBlocks(ms);
    expect(clear).toContain('key="extruder" value="5"');
    expect(clear).toContain('key="sparse_infill_density" value="100%"');
    expect(clear).toContain('key="sparse_infill_pattern" value="zig-zag"');
    expect(other).toContain('key="extruder" value="1"');
    expect(other).not.toContain('sparse_infill');
    // nothing is written at object level, so the neighbour keeps the process infill
    expect(ms.split('<part')[0]).not.toContain('sparse_infill');
    if (hasPython()) expect(check3mf(bytes)).toMatch(/OK/);
  });
  it('prints a part with an added colour in the mix of the two, solid; the neighbour stays as it is', async () => {
    const m = await load(await touching());
    const bytes = await exportP3C(
      m,
      [
        assignmentFor(2, { slots: [1, 5], ratios: [0.2, 0.8] }),
        assignmentFor(3, { slots: [2], ratios: [1] }),
      ],
      { seeThroughExtruders: [2] },
    );
    if (process.env.MIX_3MF) writeFileSync(process.env.MIX_3MF, bytes);
    const z = await JSZip.loadAsync(bytes);
    const [mixed, other] = partBlocks(
      await z.file('Metadata/model_settings.config')!.async('string'),
    );
    expect(mixed).toContain('key="extruder" value="6"');
    expect(mixed).toContain('key="sparse_infill_density" value="100%"');
    expect(other).toContain('key="extruder" value="2"');
    expect(other).not.toContain('sparse_infill');
    const ps = JSON.parse(
      await z.file('Metadata/project_settings.config')!.async('string'),
    );
    expect(ps.filament_mixed_components[5]).toBe('1,5');
    expect(ps.filament_mixed_sublayer_ratios[5]).toBe('0.2000,0.8000');
  });
  it('without see-through the model_settings carry no infill keys (as before)', async () => {
    const m = await load(await touching());
    const z = await JSZip.loadAsync(await exportP3C(m, assignments));
    const ms = await z.file('Metadata/model_settings.config')!.async('string');
    expect(ms).not.toContain('sparse_infill');
  });
  it('a single-object model (no parts) gets the setting on the object', async () => {
    const m = await load(fixtureBytes('unpainted_cube.3mf'));
    const bytes = await exportP3C(
      m,
      [assignmentFor(1, { slots: [5], ratios: [1] })],
      {
        seeThroughExtruders: [1],
      },
    );
    const ms = await (
      await JSZip.loadAsync(bytes)
    )
      .file('Metadata/model_settings.config')!
      .async('string');
    expect(ms).toContain('key="sparse_infill_density" value="100%"');
    expect(ms).toContain('key="extruder" value="5"');
  });
});

describe('repeated export of one loaded model', () => {
  it('a second export starts from the original file, not from the first export', async () => {
    const m = await load(await touching());
    const a = [
      assignmentFor(2, { slots: [5], ratios: [1] }),
      assignmentFor(3, { slots: [4], ratios: [1] }),
    ];
    const ms = async (ctx?: { seeThroughExtruders: number[] }) =>
      (await JSZip.loadAsync(await exportP3C(m, a, ctx)))
        .file('Metadata/model_settings.config')!
        .async('string');
    const first = await ms({ seeThroughExtruders: [2] });
    const plain = await ms();
    expect(first).toContain('sparse_infill_density');
    expect(plain).not.toContain('sparse_infill');
    expect(plain).toContain('key="extruder" value="4"');
    expect(await ms({ seeThroughExtruders: [2] })).toBe(first);
  });
});

/** Filament (mm of E) per tool and feature from the moves of a sliced plate. */
function extrusion(gcode: string): Record<string, number> {
  const out: Record<string, number> = {};
  let tool = -1;
  let feature = '';
  for (const l of gcode.split('\n')) {
    if (/^T\d+$/.test(l)) tool = +l.slice(1);
    else if (l.startsWith('; FEATURE:')) feature = l.slice(10).trim();
    else if (l.startsWith('G1') && / E/.test(l) && /[XY]/.test(l)) {
      const e = / E(-?[\d.]+)/.exec(l);
      if (e && +e[1] > 0)
        out[`${tool}:${feature}`] = (out[`${tool}:${feature}`] ?? 0) + +e[1];
    }
  }
  return out;
}

const hasStudio =
  spawnSync('bambu-studio-cli', ['--help']).status !== null &&
  spawnSync('which', ['bambu-studio-cli']).status === 0;

// Needs the headless Bambu Studio of tools/install_bambu_studio.sh (docs/bambu-studio-headless.md); skipped without it.
describe.skipIf(!hasStudio)(
  'slice of a see-through part in Bambu Studio',
  () => {
    const slice = async (see: boolean) => {
      const m = await load(await touching());
      const bytes = await exportP3C(
        m,
        [
          assignmentFor(2, { slots: [5], ratios: [1] }),
          assignmentFor(3, { slots: [4], ratios: [1] }),
        ],
        see ? { seeThroughExtruders: [2] } : undefined,
      );
      const dir = mkdtempSync(join(tmpdir(), 'seeslice-'));
      writeFileSync(join(dir, 'in.3mf'), bytes);
      const r = spawnSync(
        'bambu-studio-cli',
        ['--slice', '0', '--outputdir', dir, join(dir, 'in.3mf')],
        { encoding: 'utf8', cwd: dir },
      );
      expect(r.status).toBe(0);
      return extrusion(readFileSync(join(dir, 'plate_1.gcode'), 'utf8'));
    };
    it('the see-through part (slot 5 = tool 4) prints solid in its own filament; the other part keeps its walls', async () => {
      const plain = await slice(false);
      const see = await slice(true);
      // as exported by default (5% gyroid) the part is mostly empty
      expect(
        plain['4:Internal solid infill'] + (plain['4:Sparse infill'] ?? 0),
      ).toBeLessThan(500);
      // with the setting its whole interior is solid infill in tool 4 (clear)
      expect(see['4:Internal solid infill']).toBeGreaterThan(2000);
      // the neighbour (tool 3) keeps its walls and its own solid layers
      expect(see['3:Outer wall']).toBeCloseTo(plain['3:Outer wall'], 0);
      expect(see['3:Internal solid infill']).toBeCloseTo(
        plain['3:Internal solid infill'],
        0,
      );
    }, 60000);
  },
);
