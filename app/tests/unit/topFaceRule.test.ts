// The shared decision of the top recipe: the preview (Viewer) and the export read the same function.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import {
  assignmentFor,
  predictedLin,
  predictedLinRegular,
  resetTable,
  setTopColumn,
} from '../../src/lib/optimizer';
import { shippedTopColumn } from '../../src/lib/topRecipe';
import {
  midplanesBetween,
  TOP_NONE,
  TOP_PAINT,
  TOP_THIN,
  topFaceDecision,
  takesTopRecipe,
} from '../../src/lib/topFaceRule';
import { exportP3C, type TopExportReport } from '../../src/lib/threemf/export';
import { load } from '../../src/lib/threemf/load';
import type { Recipe } from '../../src/lib/types';
import { fixtureBytes } from '../helpers';

const PROC = { layerHeight: 0.2, firstLayerHeight: 0.2, topColourLayers: 5 };
const R: Recipe = { slots: [1, 2, 4], ratios: [0.4, 0.25, 0.35] };

beforeAll(() => setTopColumn(shippedTopColumn()));
afterAll(() => {
  setTopColumn(null);
  resetTable();
});

describe('layer midplanes', () => {
  it('counts the midplanes strictly between two heights', () => {
    expect(midplanesBetween(0, 1, 0.2, 0.2)).toBe(5);
    expect(midplanesBetween(0, 0.8, 0.2, 0.2)).toBe(4);
    expect(midplanesBetween(0.3, 1, 0.2, 0.2)).toBe(4); // 0.5 .. 0.9 (0.3 is a layer top, 0.1 is gone)
    expect(midplanesBetween(0.1, 1, 0.2, 0.2)).toBe(4); // a surface on a midplane excludes it
    expect(midplanesBetween(0, 1, 0.1, 0.2)).toBe(1 + 8); // first layer 0.2, then 0.1 mm: 0.1, 0.25 .. 0.95
  });
});

async function cubeWorld(zScale: number, flipped = false) {
  const zip = await JSZip.loadAsync(fixtureBytes('unpainted_cube.3mf'));
  const t = await zip.file('3D/3dmodel.model')!.async('string');
  zip.file(
    '3D/3dmodel.model',
    t.replace(
      /(<item [^>]*transform=")[^"]*"/,
      `$11 0 0 0 1 0 0 0 ${flipped ? -zScale : zScale} 100 100 ${flipped ? 20 * zScale : 0}"`,
    ),
  );
  return load(await zip.generateAsync({ type: 'uint8array' }));
}

describe('topFaceDecision', () => {
  it('a cube: the two upward triangles are painted, the bottom and the walls are not', async () => {
    const m = await cubeWorld(1);
    const d = topFaceDecision(m.positions, PROC);
    expect(d).toHaveLength(12);
    expect([...d].filter((v) => v === TOP_PAINT)).toHaveLength(2);
    expect(d[0]).toBe(TOP_NONE); // bottom face: faces down, flat, never the top recipe
    expect(d[1]).toBe(TOP_NONE);
    expect(d[2]).toBe(TOP_PAINT);
  });

  it('a thin plate (3 layers) is a candidate kept in the regular recipe', async () => {
    const m = await cubeWorld(0.03);
    const d = topFaceDecision(m.positions, PROC);
    expect([...d].filter((v) => v === TOP_THIN)).toHaveLength(2);
    expect([...d].filter((v) => v === TOP_PAINT)).toHaveLength(0);
  });

  it('the same decision is what the export paints (preview = export)', async () => {
    for (const z of [1, 0.03, 0.05, 0.04]) {
      const m = await cubeWorld(z);
      const d = topFaceDecision(m.positions, PROC);
      let rep: TopExportReport | undefined;
      await exportP3C(await cubeWorld(z), [assignmentFor(1, R)], {
        topRecipe: true,
        onTopReport: (r) => (rep = r),
      });
      expect(rep!.repainted).toBe([...d].filter((v) => v === TOP_PAINT).length);
      expect(rep!.thin).toBe([...d].filter((v) => v === TOP_THIN).length);
    }
  });

  it('a model turned upside down: the old bottom is the top, the old top faces down', async () => {
    const m = await cubeWorld(1, true);
    const d = topFaceDecision(m.positions, PROC);
    expect([...d].filter((v) => v === TOP_PAINT)).toHaveLength(2);
    // the cube's own top triangles (2, 3) now face down
    expect(d[2]).toBe(TOP_NONE);
    expect(d[3]).toBe(TOP_NONE);
  });
});

describe('preview colour of a face the export keeps in the regular recipe', () => {
  it('differs from the top one on a flat face; a wall is the same either way', () => {
    setTopColumn(null);
    const before = predictedLin(R, 10);
    expect(predictedLinRegular(R, 10)).toEqual(before);
    setTopColumn(shippedTopColumn());
    expect(predictedLinRegular(R, 10)).toEqual(before);
    expect(predictedLin(R, 10)).not.toEqual(before);
    expect(predictedLinRegular(R, 90)).toEqual(predictedLin(R, 90));
  });
});

describe('the angle rule', () => {
  it('faces under 45 degrees take the top recipe, 45 and steeper do not', () => {
    expect(takesTopRecipe(0)).toBe(true);
    expect(takesTopRecipe(30)).toBe(true);
    expect(takesTopRecipe(44.8)).toBe(true);
    expect(takesTopRecipe(45 - 0.05)).toBe(false);
    expect(takesTopRecipe(45)).toBe(false);
    expect(takesTopRecipe(90)).toBe(false);
  });

  it('a 45 degree roof in float32 never splits, at any size, turn or place', () => {
    for (const size of [0.2, 1, 37])
      for (let turn = 0; turn < 360; turn += 7) {
        const c = Math.cos((turn * Math.PI) / 180);
        const s = Math.sin((turn * Math.PI) / 180);
        // a right triangle on the plane z = x, turned about z and moved to the far corner of a bed
        const soup = new Float32Array(
          [
            [0, 0, 0],
            [size, 0, size],
            [size, size, size],
          ].flatMap(([x, y, z]) => [
            x * c - y * s + 250,
            x * s + y * c + 250,
            z + 100,
          ]),
        );
        // counter-clockwise from above
        const up =
          (soup[3] - soup[0]) * (soup[7] - soup[1]) -
          (soup[4] - soup[1]) * (soup[6] - soup[0]);
        expect(up).not.toBe(0);
        if (up < 0) {
          const b = soup.slice(3, 6);
          soup.copyWithin(3, 6, 9);
          soup.set(b, 6);
        }
        expect(topFaceDecision(soup, PROC)[0], `${size} ${turn}`).toBe(
          TOP_NONE,
        );
      }
  });
});
