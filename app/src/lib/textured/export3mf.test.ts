import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { buildCalibrationPrint, planCalibration } from '../calibration/print';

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
