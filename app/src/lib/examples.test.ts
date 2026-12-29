// The bundled example models (project/design/examples/make_examples.py and ../lighthouse): each opens, exports
// through the 3mf gate and is small; the slopes really have their faces every 15 degrees.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { beforeAll, describe, expect, it } from 'vitest';
import { check3mf, hasPython, meshProblems } from '../../tests/check3mf';
import { EXAMPLES, withGlass } from './examples';
import type { PaletteState } from './palette';
import { localThickness } from './partThickness';
import { convertSource, loadSource } from './textured';
import { installNodeImageDecoder } from './textured/nodeImage';
import { exportP3C } from './threemf/export';
import { isClosedMesh, load, parseModelXml } from './threemf/load';
import type { LoadedModel } from './types';

const at = (file: string) =>
  fileURLToPath(new URL(`../../public/examples/${file}`, import.meta.url));
const read = (file: string) => new Uint8Array(readFileSync(at(file)));

beforeAll(() => installNodeImageDecoder());

async function open(file: string): Promise<LoadedModel> {
  if (file.endsWith('.3mf')) return load(read(file));
  const source = await loadSource([{ name: file, data: read(file) }]);
  return convertSource(source, { sizeMm: 80, paletteSize: 8 }).model;
}

/** Width, depth and height over all triangles. */
function size(positions: Float32Array): number[] {
  return [0, 1, 2].map((axis) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = axis; i < positions.length; i += 3) {
      lo = Math.min(lo, positions[i]);
      hi = Math.max(hi, positions[i]);
    }
    return hi - lo;
  });
}

describe('example models', () => {
  for (const { id, file } of EXAMPLES)
    it(`${id} opens and exports through the gate, with a small preview`, async () => {
      expect(statSync(at(file)).size).toBeLessThan(150_000);
      expect(existsSync(at(`thumbs/${id}.png`))).toBe(true);
      expect(statSync(at(`thumbs/${id}.png`)).size).toBeLessThan(20_000);
      const model = await open(file);
      for (const mm of size(model.positions))
        expect(mm).toBeLessThanOrEqual(130);
      const out = await exportP3C(
        model,
        model.usedExtruders.map((e, i) => ({
          sourceExtruder: e,
          recipe: { slots: [(i % 5) + 1], ratios: [1] },
          previewHex: '#808080',
        })),
      );
      expect(await meshProblems(out)).toEqual([]);
      if (hasPython()) expect(check3mf(out)).toMatch(/OK/);
    }, 60_000);

  it('are closed meshes', async () => {
    for (const { file } of EXAMPLES.filter((e) => e.file.endsWith('.3mf'))) {
      const zip = await JSZip.loadAsync(read(file));
      const xml = await zip.file('3D/3dmodel.model')!.async('string');
      for (const o of parseModelXml(xml).objects.values())
        if (o.mesh) expect(isClosedMesh(o.mesh), file).toBe(true);
    }
  });

  it('window: two solid parts, the glass a 1.2 mm pane in the colour that starts transparent', async () => {
    const model = await open('window.3mf');
    expect(model.usedExtruders).toHaveLength(2);
    expect(Object.values(model.groupKinds!)).toEqual(['part', 'part']);
    const { glass } = EXAMPLES.find((e) => e.id === 'window')!;
    const pane = model.usedExtruders.filter(
      (e) => model.sourcePalette[e - 1].toLowerCase() === glass!.toLowerCase(),
    );
    expect(pane).toHaveLength(1);
    expect(
      localThickness(model.positions, model.states, model.partIds, pane)!.mm,
    ).toBeCloseTo(1.2, 3);
  });

  it('glass: only the parts of the example turn transparent, apart from a merged colour of another object', async () => {
    const example = await open('window.3mf');
    const object = (colours: Record<number, number>) => ({
      source: {
        loaded: example,
        source: null,
        texInfo: null,
        files: null,
      },
      colours,
    });
    const pal: PaletteState = {
      targets: { 1: '#4f8fd0', 2: '#7a2e22', 3: '#4f8fd0' },
      recipes: {},
      locked: [],
      separated: [],
      links: [[1, 3]],
    };
    const [frame, pane] = example.usedExtruders;
    const out = withGlass(pal, object({ [frame]: 2, [pane]: 3 }), '#4F8FD0');
    expect(out.transparency).toEqual({ 3: { kind: 'clear', percent: 80 } });
    expect(out.links).toEqual([]);
    expect(withGlass(pal, object({ [frame]: 2, [pane]: 3 }), undefined)).toBe(
      pal,
    );
    // painted colours are never set
    const painted = await open('lighthouse.3mf');
    expect(
      withGlass(
        pal,
        {
          source: { loaded: painted, source: null, texInfo: null, files: null },
          colours: Object.fromEntries(painted.usedExtruders.map((e) => [e, e])),
        },
        painted.sourcePalette[0],
      ),
    ).toBe(pal);
  });

  it('slopes: every colour has faces every 15 degrees from wall to flat, and a curve beside them', async () => {
    const model = await open('slopes.3mf');
    const p = model.positions;
    const stepped = new Map<number, Set<number>>();
    const curved = new Set<number>();
    const left = Math.min(...p.filter((_, i) => i % 3 === 0));
    for (let t = 0; t < model.states.length; t++) {
      const o = t * 9;
      const u = [0, 1, 2].map((c) => p[o + 3 + c] - p[o + c]);
      const v = [0, 1, 2].map((c) => p[o + 6 + c] - p[o + c]);
      const n = [
        u[1] * v[2] - u[2] * v[1],
        u[2] * v[0] - u[0] * v[2],
        u[0] * v[1] - u[1] * v[0],
      ];
      const length = Math.hypot(...n);
      // the faces one looks at: not the ends, the back or the base
      if (
        Math.abs(n[0]) / length > 0.01 ||
        n[1] / length > 0.01 ||
        n[2] / length < -0.01
      )
        continue;
      const tilt = (Math.acos(Math.min(1, n[2] / length)) * 180) / Math.PI;
      // the stepped ramp is the left one, four stripes of 10 mm
      if (p[o] - left <= 40 && p[o + 3] - left <= 40) {
        const colour = model.states[t];
        if (!stepped.has(colour)) stepped.set(colour, new Set());
        stepped.get(colour)!.add(Math.round(tilt * 10) / 10);
      } else curved.add(Math.round(tilt));
    }
    expect(stepped.size).toBe(4);
    for (const tilts of stepped.values())
      expect([...tilts].sort((a, b) => a - b)).toEqual([
        0, 15, 30, 45, 60, 75, 90,
      ]);
    expect(curved.size).toBeGreaterThan(25);
  });
});
