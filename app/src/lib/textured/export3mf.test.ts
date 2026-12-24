import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { check3mf, hasPython } from '../../../tests/check3mf';
import { buildCalibrationPrint, planCalibration } from '../calibration/print';
import { exportP3C } from '../threemf/export';
import type { LoadedModel } from '../types';
import type { TexturedRaw } from './types';

/** Every mesh object must be closed and consistently oriented: each directed edge once, its reverse once. */
async function meshProblems(bytes: Uint8Array): Promise<string[]> {
  const zip = await JSZip.loadAsync(bytes);
  const out: string[] = [];
  const ids = new Map<string, string>();
  for (const name of Object.keys(zip.files).filter((n) =>
    n.endsWith('.model'),
  )) {
    const xml = await zip.file(name)!.async('string');
    for (const m of xml.matchAll(
      /<object id="(\d+)"[^>]*>([\s\S]*?)<\/object>/g,
    )) {
      const [, id, body] = m;
      if (ids.has(id))
        out.push(`object id ${id} in ${ids.get(id)} and ${name}`);
      ids.set(id, name);
      if (!body.includes('<mesh>')) continue;
      const nv = [...body.matchAll(/<vertex /g)].length;
      const edges = new Map<string, number>();
      let bad = 0;
      for (const t of body.matchAll(
        /<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"/g,
      )) {
        const v = [+t[1], +t[2], +t[3]];
        if (v.some((i) => i >= nv) || new Set(v).size < 3) bad++;
        for (let k = 0; k < 3; k++) {
          const e = `${v[k]},${v[(k + 1) % 3]}`;
          edges.set(e, (edges.get(e) ?? 0) + 1);
        }
      }
      let open = 0;
      for (const [e, n] of edges) {
        const [a, b] = e.split(',');
        if (n !== 1 || edges.get(`${b},${a}`) !== 1) open++;
      }
      if (bad || open)
        out.push(
          `${name} object ${id}: ${bad} bad triangles, ${open} open or doubled edges`,
        );
    }
  }
  return out;
}

describe('3mf export meshes', () => {
  it('banded multi-part plate: unique ids, closed welded meshes', async () => {
    const { bytes } = await buildCalibrationPrint(planCalibration());
    expect(await meshProblems(bytes)).toEqual([]);
  });
  it('single painted mesh plate: closed welded mesh', async () => {
    const plan = planCalibration([1, 2, 3, 4, 5], { blackRef: false });
    const { bytes } = await buildCalibrationPrint(plan);
    expect(await meshProblems(bytes)).toEqual([]);
  });
});

describe('tools/check_3mf.py on exported plates', () => {
  it.skipIf(!hasPython())('banded and painted plates pass', async () => {
    check3mf((await buildCalibrationPrint(planCalibration())).bytes);
    check3mf(
      (
        await buildCalibrationPrint(
          planCalibration([1, 2, 3, 4, 5], { blackRef: false }),
        )
      ).bytes,
    );
  });
});

describe('per-part settings and project overrides', () => {
  const tetra = (): LoadedModel => {
    const raw: TexturedRaw = {
      kind: 'textured',
      verts: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]),
      tris: Uint32Array.from([
        0, 2, 1, 0, 1, 3, 1, 2, 3, 0, 3, 2, 0, 2, 1, 0, 1, 3,
      ]),
      paint: ['', '', '', '', '', ''],
      nSource: 1,
      dominantState: 1,
      parts: [
        {
          name: 'a',
          state: 1,
          first: 0,
          count: 4,
          settings: { wall_loops: '3' },
        },
        { name: 'b', state: 1, first: 4, count: 2 },
      ],
      settings: { layer_height: '0.2' },
    };
    return {
      positions: new Float32Array(54),
      states: new Uint16Array(6).fill(1),
      sourcePalette: ['#FFFFFF'],
      usedExtruders: [1],
      raw,
    };
  };
  it('a part with its own settings does not inherit the object settings', async () => {
    const bytes = await exportP3C(
      tetra(),
      [
        {
          sourceExtruder: 1,
          recipe: { slots: [5], ratios: [1] },
          previewHex: '#FFFFFF',
        },
      ],
      { projectOverrides: { enable_prime_tower: '1', wipe_tower_x: ['98'] } },
    );
    const zip = await JSZip.loadAsync(bytes);
    const ms = await zip
      .file('Metadata/model_settings.config')!
      .async('string');
    const parts = [...ms.matchAll(/<part id="\d+"[\s\S]*?<\/part>/g)].map(
      (m) => m[0],
    );
    expect(parts[0]).toContain('key="wall_loops" value="3"');
    expect(parts[0]).not.toContain('layer_height');
    expect(parts[1]).toContain('key="layer_height" value="0.2"');
    expect(ms.slice(0, ms.indexOf('<part '))).toContain(
      'key="layer_height" value="0.2"',
    );
    const ps = JSON.parse(
      await zip.file('Metadata/project_settings.config')!.async('string'),
    );
    expect(ps.enable_prime_tower).toBe('1');
    expect(ps.wipe_tower_x).toEqual(['98']);
  });
});
