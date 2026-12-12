// Big-model regression, fast part: small synthetic exports through tools/check_3mf.py and
// buildTexturedPackage with arrays over 200k elements. The four 1.1M-triangle cases are in
// bigModels.slow.test.ts (slow tier).
import { beforeAll, describe, expect, it } from 'vitest';
import { check3mf, hasPython } from '../../../tests/check3mf';
import { exportP3C } from '../threemf/export';
import { buildTexturedPackage } from './export3mf';
import { convertSource, loadSource } from './index';
import { installNodeImageDecoder } from './nodeImage';
import type { TexturedRaw } from './types';
import { FORMATS, SMALL, recolour } from './bigModelsHelpers';

beforeAll(() => installNodeImageDecoder());

describe('small synthetic exports pass tools/check_3mf.py', () => {
  for (const [label, name, make] of FORMATS)
    it.skipIf(!hasPython())(label, async () => {
      const src = await loadSource([{ name, data: make(SMALL.W, SMALL.H) }]);
      const { model } = convertSource(src, { sizeMm: 80, paletteSize: 8 });
      const out = await exportP3C(model, recolour(model));
      expect(check3mf(out)).toContain('OK');
    });
});

describe('buildTexturedPackage with arrays over 200k elements', () => {
  const nt = 250_000;
  const raw = (): TexturedRaw => {
    const verts = new Float32Array(nt * 9);
    const tris = new Uint32Array(nt * 3);
    for (let t = 0; t < nt; t++) {
      verts.set([t, 0, 0, t, 1, 0, t, 0, 1], t * 9);
      tris.set([t * 3, t * 3 + 1, t * 3 + 2], t * 3);
    }
    return {
      kind: 'textured',
      verts,
      tris,
      paint: Array.from({ length: nt }, () => '4'),
      nSource: 1,
      dominantState: 1,
    };
  };
  it('single painted mesh', () => {
    const z = buildTexturedPackage(raw(), (s) => s, 'test');
    expect(z.file('3D/Objects/object_1.model')).not.toBeNull();
  });
  it('parts', () => {
    const r = raw();
    r.parts = [{ name: 'a', state: 1, first: 0, count: nt }];
    const z = buildTexturedPackage(r, (s) => s, 'test');
    expect(z.file('3D/Objects/object_1.model')).not.toBeNull();
  });
});
