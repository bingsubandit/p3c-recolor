// Print orientation: lay on face, quarter turns, the vertical turn, transform composition (mirrored items too), the
// export round trip and the top-face selection of the top-recipe export. Identity must leave the export untouched.
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  faceAngleDeg,
  faceNormal,
  isIdentityRot,
  layOnFaceRot,
  orientModel,
  orientTransform,
  ROT_IDENT,
  rotated,
  T_IDENT,
} from '../../src/lib/orientation';
import {
  assignmentFor,
  resetTable,
  setTopColumn,
  setTopRecipe,
  TOP_FACE_DEG,
} from '../../src/lib/optimizer';
import { shippedTopColumn } from '../../src/lib/topRecipe';
import { exportP3C, type TopExportReport } from '../../src/lib/threemf/export';
import { load } from '../../src/lib/threemf/load';
import { orientBuildItems } from '../../src/lib/threemf/orient';
import {
  ORIENTATION_NOTE,
  buildChecklist,
} from '../../src/lib/exportChecklist';
import type { LoadedModel } from '../../src/lib/types';
import { check3mf, hasPython } from '../check3mf';
import { fixtureBytes } from '../helpers';

const tris = (m: LoadedModel) => m.positions.length / 9;
const angles = (m: LoadedModel) =>
  Array.from({ length: tris(m) }, (_, i) => faceAngleDeg(m.positions, i * 9));
const zRange = (m: LoadedModel) => {
  let lo = Infinity,
    hi = -Infinity;
  for (let i = 2; i < m.positions.length; i += 3) {
    lo = Math.min(lo, m.positions[i]);
    hi = Math.max(hi, m.positions[i]);
  }
  return [lo, hi];
};
const close = (a: ArrayLike<number>, b: ArrayLike<number>, eps = 1e-3) => {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i++)
    expect(Math.abs(a[i] - b[i])).toBeLessThan(eps);
};

/** A closed tetrahedron with a slanted face, as 3MF mesh XML (outward winding) */
const MESH = `<mesh><vertices>
<vertex x="0" y="0" z="0"/><vertex x="10" y="0" z="0"/><vertex x="0" y="6" z="0"/><vertex x="2" y="1" z="8"/>
</vertices><triangles>
<triangle v1="0" v2="2" v3="1"/><triangle v1="0" v2="1" v3="3"/><triangle v1="1" v2="2" v3="3"/><triangle v1="2" v2="0" v3="3"/>
</triangles></mesh>`;
async function tetra(transform: string): Promise<Uint8Array> {
  const z = new JSZip();
  z.file(
    '3D/3dmodel.model',
    `<?xml version="1.0"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object id="1" type="model">${MESH}</object></resources><build><item objectid="1" transform="${transform}" printable="1"/></build></model>`,
  );
  return z.generateAsync({ type: 'uint8array' });
}

describe('orientation maths', () => {
  it('lay on face: the clicked face ends flat, facing down, on the bed', async () => {
    const m = await load(await tetra('1 0 0 0 1 0 0 0 1 50 50 0'));
    for (let t = 0; t < tris(m); t++) {
      const rot = layOnFaceRot(faceNormal(m.positions, t));
      const o = orientModel(m, rot);
      expect(faceAngleDeg(o.positions, t * 9)).toBeLessThan(1e-4);
      expect(faceNormal(o.positions, t)[2]).toBeCloseTo(-1, 6);
      expect(zRange(o)[0]).toBeCloseTo(0, 5);
      // the footprint stays centred where it was
      const mid = (p: Float32Array, j: number) => {
        let lo = Infinity,
          hi = -Infinity;
        for (let i = j; i < p.length; i += 3) {
          lo = Math.min(lo, p[i]);
          hi = Math.max(hi, p[i]);
        }
        return (lo + hi) / 2;
      };
      expect(mid(o.positions, 0)).toBeCloseTo(mid(m.positions, 0), 4);
      expect(mid(o.positions, 1)).toBeCloseTo(mid(m.positions, 1), 4);
    }
    // a face already down, and one straight up
    expect(isIdentityRot(layOnFaceRot([0, 0, -1]))).toBe(true);
    const up = orientModel(m, layOnFaceRot([0, 0, 1]));
    expect(zRange(up)[0]).toBeCloseTo(0, 5);
  });

  it('turning about the vertical axis leaves every face angle to the bed unchanged', async () => {
    const m = await load(await tetra('1 0 0 0 1 0 0 0 1 0 0 0'));
    const tilted = rotated(rotated(ROT_IDENT, 'x', 90), 'y', 90);
    const a0 = angles(orientModel(m, tilted));
    for (const deg of [15, 90, 133, -40]) {
      const r = orientModel(m, rotated(tilted, 'z', deg));
      close(angles(r), a0, 1e-3);
      expect(zRange(r)[0]).toBeCloseTo(0, 5);
    }
  });

  it('a +90 degree X rotation turns a wall into a top in the classification', () => {
    // one vertical triangle (a wall: its normal is horizontal) and one flat triangle
    const wall = new Float32Array([0, 0, 0, 10, 0, 0, 0, 0, 10]);
    const m = { positions: wall } as unknown as LoadedModel;
    expect(faceAngleDeg(wall, 0)).toBeCloseTo(90, 6);
    const o = orientModel(m, rotated(ROT_IDENT, 'x', 90));
    expect(faceAngleDeg(o.positions, 0)).toBeLessThan(TOP_FACE_DEG);
    expect(faceAngleDeg(o.positions, 0)).toBeCloseTo(0, 5);
  });

  it('four quarter turns are exactly the identity', () => {
    let r = ROT_IDENT;
    for (let i = 0; i < 4; i++) r = rotated(r, 'x', 90);
    expect(isIdentityRot(r)).toBe(true);
    expect(orientTransform(new Float32Array([1, 2, 3]), ROT_IDENT)).toEqual(
      T_IDENT,
    );
  });
});

describe('build item composition', () => {
  const rot = rotated(rotated(ROT_IDENT, 'x', 90), 'z', 30);
  for (const [label, tr] of [
    ['plain', '1 0 0 0 1 0 0 0 1 100 100 0'],
    ['rotated', '0 1 0 -1 0 0 0 0 1 20 30 0'],
    ['mirrored', '-1 0 0 0 1 0 0 0 1 100 100 0'],
    ['scaled and mirrored', '0 2 0 2 0 0 0 0 -2 5 6 7'],
  ] as const) {
    it(`${label} item: reloading the rewritten file gives the oriented preview geometry`, async () => {
      const bytes = await tetra(tr);
      const base = await load(bytes);
      const o = orientModel(base, rot);
      const z = await JSZip.loadAsync(bytes);
      const text = await z.file('3D/3dmodel.model')!.async('string');
      z.file('3D/3dmodel.model', orientBuildItems(text, o.orient!));
      const again = await load(await z.generateAsync({ type: 'uint8array' }));
      close(again.positions, o.positions, 1e-3);
      close(angles(again), angles(o), 1e-3);
    });
  }
  it('an item without a transform gets one; the identity changes nothing', () => {
    const t = '<model><build><item objectid="1"/></build></model>';
    expect(orientBuildItems(t, T_IDENT)).toBe(t);
    expect(
      orientBuildItems(t, [0, 1, 0, -1, 0, 0, 0, 0, 1, 1, 2, 3]),
    ).toContain('<item objectid="1" transform="0 1 0 -1 0 0 0 0 1 1 2 3"/>');
  });
});

describe('export', () => {
  const asg = (m: LoadedModel) =>
    [assignmentFor(1, { slots: [1], ratios: [1] })].concat(
      m.usedExtruders
        .slice(1)
        .map((e) => assignmentFor(e, { slots: [2], ratios: [1] })),
    );

  it('no rotation: the export is byte-identical to the export of the unoriented model', async () => {
    const m = await load(fixtureBytes('painted_cube.3mf'));
    const a = await JSZip.loadAsync(await exportP3C(m, asg(m)));
    const b = await JSZip.loadAsync(
      await exportP3C(orientModel(m, ROT_IDENT), asg(m)),
    );
    expect(Object.keys(b.files).sort()).toEqual(Object.keys(a.files).sort());
    for (const n of Object.keys(a.files))
      if (!a.files[n].dir)
        expect(await b.file(n)!.async('string')).toBe(
          await a.file(n)!.async('string'),
        );
  });

  it('round trip: export then reload gives the oriented geometry; check_3mf is OK and the template stays', async () => {
    const m = await load(fixtureBytes('painted_cube.3mf'));
    const o = orientModel(m, rotated(rotated(ROT_IDENT, 'y', 90), 'x', 45));
    const out = await exportP3C(o, asg(o));
    const again = await load(out);
    close(again.positions, o.positions, 1e-3);
    expect(zRange(again)[0]).toBeCloseTo(0, 3);
    const z = await JSZip.loadAsync(out);
    expect(z.file('Metadata/slice_info.config')).toBeTruthy();
    expect(await z.file('3D/3dmodel.model')!.async('string')).toContain(
      '02.09.02.62',
    );
    expect(
      Object.keys(z.files).some((f) => f.includes('filament_settings')),
    ).toBe(true);
    if (hasPython()) expect(check3mf(out)).toContain('OK');
  });
});

describe('top-recipe faces follow the orientation', () => {
  beforeAll(() => setTopColumn(shippedTopColumn()));
  afterAll(() => {
    setTopRecipe(false);
    setTopColumn(null);
    resetTable();
  });
  const R = { slots: [1, 2, 4], ratios: [0.4, 0.25, 0.35] };
  const paintedTris = (xml: string) =>
    [...xml.matchAll(/<triangle\b[^>]*>/g)]
      .map((m, i) => (/paint_color=/.test(m[0]) ? i : -1))
      .filter((i) => i >= 0);
  const run = async (bytes: Uint8Array, rot: number[]) => {
    setTopRecipe(true);
    let rep: TopExportReport | undefined;
    const m = orientModel(await load(bytes), rot);
    const out = await exportP3C(m, [assignmentFor(1, R)], {
      onTopReport: (r) => (rep = r),
    });
    setTopRecipe(false);
    const xml = await (
      await JSZip.loadAsync(out)
    )
      .file('3D/3dmodel.model')!
      .async('string');
    return { rep: rep!, tris: paintedTris(xml) };
  };
  it('the tops are chosen on the oriented geometry (same as a file with that build transform)', async () => {
    const flat = await run(fixtureBytes('unpainted_cube.3mf'), ROT_IDENT);
    expect(flat.rep.candidates).toBe(2);
    // the same cube with the rotation already in its item transform (the existing item-transform test's case)
    const pre = new JSZip();
    const src = await JSZip.loadAsync(fixtureBytes('unpainted_cube.3mf'));
    for (const n of Object.keys(src.files))
      if (!src.files[n].dir)
        pre.file(n, await src.file(n)!.async('uint8array'));
    const t = await src.file('3D/3dmodel.model')!.async('string');
    pre.file(
      '3D/3dmodel.model',
      t.replace(
        /(<item [^>]*transform=")[^"]*"/,
        '$11 0 0 0 0 1 0 -1 0 100 100 20"',
      ),
    );
    const want = await run(
      await pre.generateAsync({ type: 'uint8array' }),
      ROT_IDENT,
    );
    expect(want.tris).toEqual([8, 9]);
    const got = [90, -90].map((d) =>
      run(fixtureBytes('unpainted_cube.3mf'), rotated(ROT_IDENT, 'x', d)),
    );
    const sets = (await Promise.all(got)).map((g) => g.tris);
    expect(sets).toContainEqual([8, 9]);
    expect(sets).not.toContainEqual(flat.tris);
  });
  it('tipped 45 degrees onto an edge no face is a top', async () => {
    const edge = await run(
      fixtureBytes('unpainted_cube.3mf'),
      rotated(ROT_IDENT, 'x', 45),
    );
    expect(edge.rep.candidates).toBe(0);
    expect(edge.tris).toEqual([]);
  });
});

describe('export checklist', () => {
  it('the note appears only for a turned model', () => {
    const base = {
      filaments: [],
      printerName: 'P3C',
      settings: {},
      layers: [],
      trust: { kind: 'calibrated', label: '', detail: '' } as never,
      notes: [],
    };
    expect(
      buildChecklist(base).warnings.some((w) => w.id === 'orientation'),
    ).toBe(false);
    const w = buildChecklist({ ...base, oriented: true }).warnings.find(
      (x) => x.id === 'orientation',
    );
    expect(w?.text).toBe(ORIENTATION_NOTE);
    expect(w?.level).toBe('info');
  });
});
