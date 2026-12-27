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
  BAND_EDGES_DEG,
  BAND_TOP,
  BAND_WALL,
  bandOf,
  bandOfSlice,
  DESIGN_ANGLES,
  nearestKept,
  PAINT_SLICES,
  midplanesBetween,
  TOP_NONE,
  paintCode,
  TOP_THIN,
  topFaceDecision,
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
    expect([...d].filter((v) => v === paintCode(BAND_TOP))).toHaveLength(2);
    expect(d[0]).toBe(TOP_NONE); // bottom face: faces down, flat, never the top recipe
    expect(d[1]).toBe(TOP_NONE);
    expect(d[2]).toBe(paintCode(BAND_TOP));
  });

  it('a thin plate (3 layers) is a candidate kept in the regular recipe', async () => {
    const m = await cubeWorld(0.03);
    const d = topFaceDecision(m.positions, PROC);
    expect([...d].filter((v) => v === TOP_THIN)).toHaveLength(2);
    expect([...d].filter((v) => v === paintCode(BAND_TOP))).toHaveLength(0);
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
      expect(rep!.repainted).toBe(
        [...d].filter((v) => v === paintCode(BAND_TOP)).length,
      );
      expect(rep!.thin).toBe([...d].filter((v) => v === TOP_THIN).length);
    }
  });

  it('a model turned upside down: the old bottom is the top, the old top faces down', async () => {
    const m = await cubeWorld(1, true);
    const d = topFaceDecision(m.positions, PROC);
    expect([...d].filter((v) => v === paintCode(BAND_TOP))).toHaveLength(2);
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

/** One triangle at `deg` from horizontal in float32, turned about z and moved to the far corner of a bed. */
function roof(deg: number, size: number, turn: number): Float32Array {
  const c = Math.cos((turn * Math.PI) / 180);
  const s = Math.sin((turn * Math.PI) / 180);
  const rise = size * Math.tan((deg * Math.PI) / 180);
  const soup = new Float32Array(
    [
      [0, 0, 0],
      [size, 0, rise],
      [size, size, rise],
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
  return soup;
}

describe('the angle rule', () => {
  it('takes the mix of the nearest design angle, an edge the one above', () => {
    expect(BAND_EDGES_DEG).toEqual([11.25, 33.75, 56.25, 78.75]);
    for (const [deg, band] of [
      [0, BAND_TOP],
      [11.1, BAND_TOP],
      [11.2, 1],
      [11.25, 1],
      [22.5, 1],
      [33.6, 1],
      [33.69, 2],
      [33.75, 2],
      [45, 2],
      [56.1, 2],
      [56.25, 3],
      [67.5, 3],
      [78.6, 3],
      [78.7, BAND_WALL],
      [78.75, BAND_WALL],
      [90, BAND_WALL],
    ])
      expect(bandOf(deg), `${deg}`).toBe(band);
  });

  it('a float32 roof on an edge or a design angle never splits, at any size, turn or place', () => {
    for (const [deg, want] of [
      [11.25, paintCode(1)],
      [22.5, paintCode(2)],
      [33.75, paintCode(3)],
      [45, paintCode(4)],
      [56.25, paintCode(5)],
      [67.5, paintCode(6)],
      [78.75, TOP_NONE],
    ])
      for (const size of [0.2, 1, 37])
        for (let turn = 0; turn < 360; turn += 7)
          expect(
            topFaceDecision(roof(deg, size, turn), PROC)[0],
            `${deg} ${size} ${turn}`,
          ).toBe(want);
  });

  it('an 8:12 roof (33.69 degrees, 0.06 under an edge) takes one mix on a facet of 1 mm or more', () => {
    const deg = (Math.atan(8 / 12) * 180) / Math.PI;
    for (const size of [1, 4, 37])
      for (let turn = 0; turn < 360; turn += 7)
        expect(topFaceDecision(roof(deg, size, turn), PROC)[0]).toBe(
          paintCode(3),
        );
  });

  it('the noise the tolerance allows splits no facet at any of the four edges', () => {
    // vertices moved by up to 1e-4 mm on a 2 mm facet tilt it by about 0.006 degrees
    let seed = 1;
    const rnd = () =>
      ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    for (const edge of BAND_EDGES_DEG)
      for (const off of [-0.05, 0, 0.05]) {
        const codes = new Set<number>();
        for (let k = 0; k < 200; k++) {
          const soup = roof(edge + off, 2, 17).map((v) => v + 1e-4 * rnd());
          codes.add(topFaceDecision(soup, PROC)[0]);
        }
        expect(codes.size, `${edge + off}`).toBe(1);
      }
  });
});

/** A 10 x 10 slope at `deg` with its low edge on a flat floor, as two soups' worth of triangles. */
function slopeOnFloor(deg: number, floorZ = 0): number[] {
  const h = 10 * Math.tan((deg * Math.PI) / 180);
  return [
    // the slope, counter-clockwise from above
    ...[0, 0, floorZ, 10, 0, floorZ + h, 10, 10, floorZ + h],
    // the floor under it, facing down
    ...[0, 0, 0, 10, 10, 0, 10, 0, 0],
  ];
}

describe('slices', () => {
  it('a band is its two slices, and a slice takes the nearest design angle left', () => {
    const slices = Array.from({ length: PAINT_SLICES }, (_, i) => i);
    expect(slices.map(bandOfSlice)).toEqual([0, 1, 1, 2, 2, 3, 3]);
    expect(slices.map((i) => nearestKept(i, DESIGN_ANGLES))).toEqual(
      slices.map((i) => DESIGN_ANGLES[bandOfSlice(i)]),
    );
    // without the mixes of 22.5 and 67.5 degrees: the edges of the three-mix rule, 22.5 and 67.5
    expect(slices.map((i) => nearestKept(i, [0, 45, 90]))).toEqual([
      0, 0, 45, 45, 45, 45, 90,
    ]);
  });
});

describe('thin roof under a slope', () => {
  it('a sloped face with its lower corner on a rim is judged at the centroid and painted', () => {
    expect(topFaceDecision(slopeOnFloor(45), PROC)[0]).toBe(paintCode(4));
    expect(topFaceDecision(slopeOnFloor(60), PROC)[0]).toBe(paintCode(5));
  });

  it('a flat-band face on the same rim is still judged at its corners', () => {
    // 10 degrees: the low corner has 0.3 mm under it (2 layers), the centroid more than the top shell
    expect(topFaceDecision(slopeOnFloor(10, 0.3), PROC)[0]).toBe(TOP_THIN);
  });

  it('a slope with too little under its centroid keeps the wall mix', () => {
    // 30 degrees, 0.3 mm high at the low edge of a floor that slopes up with it: a thin shell everywhere
    const soup = slopeOnFloor(30);
    const under = soup.slice(0, 9).map((v, i) => (i % 3 === 2 ? v - 0.6 : v));
    const thin = [
      ...soup.slice(0, 9),
      ...under.slice(0, 3),
      ...under.slice(6, 9),
      ...under.slice(3, 6),
    ];
    expect(topFaceDecision(thin, PROC)[0]).toBe(TOP_THIN);
  });
});
