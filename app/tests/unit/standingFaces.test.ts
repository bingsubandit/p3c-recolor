// The faces a model can stand on (lib/standingFaces.ts) and the turn of the rings (lib/rotateGizmo.ts).
import {
  BoxGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  IcosahedronGeometry,
  PerspectiveCamera,
  Raycaster,
  Shape,
  SphereGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
} from 'three';
import { describe, expect, it } from 'vitest';
import { createRotateGizmo, snapDeg } from '../../src/lib/rotateGizmo';
import { flatPatch, standingFaces } from '../../src/lib/standingFaces';

const soup = (g: BufferGeometry) =>
  new Float32Array(
    (g.index ? g.toNonIndexed() : g).getAttribute('position').array,
  );
const normals = (g: BufferGeometry) =>
  standingFaces(soup(g))
    .faces.map((f) => f.normal.map((v) => Math.round(v * 100) / 100 + 0))
    .sort();

describe('faces to stand on', () => {
  it('a cube has its six sides, whole, however finely they are cut', () => {
    const { faces } = standingFaces(soup(new BoxGeometry(20, 20, 20, 8, 8, 8)));
    expect(faces).toHaveLength(6);
    for (const f of faces) {
      expect(Math.max(...f.normal.map(Math.abs))).toBeCloseTo(1, 6);
      // the outline is the square's
      let length = 0;
      for (let i = 0; i < f.rim.length; i += 6)
        length += Math.hypot(
          f.rim[i + 3] - f.rim[i],
          f.rim[i + 4] - f.rim[i + 1],
          f.rim[i + 5] - f.rim[i + 2],
        );
      expect(length).toBeCloseTo(80, 3);
    }
  });

  it('a cylinder stands on its two ends; its side is too narrow', () => {
    expect(normals(new CylinderGeometry(10, 10, 20, 96))).toEqual([
      [0, -1, 0],
      [0, 1, 0],
    ]);
  });

  it('an L shape: the faces of its hull, the slope over the notch too', () => {
    const s = new Shape();
    s.moveTo(0, 0);
    for (const [x, y] of [
      [30, 0],
      [30, 10],
      [10, 10],
      [10, 30],
      [0, 30],
    ])
      s.lineTo(x, y);
    const found = normals(
      new ExtrudeGeometry(s, { depth: 10, bevelEnabled: false }),
    );
    expect(found).toContainEqual([0, -1, 0]);
    expect(found).toContainEqual([-1, 0, 0]);
    expect(found).toContainEqual([0.71, 0.71, 0]);
    expect(found).toContainEqual([0, 0, 1]);
    expect(found).toContainEqual([0, 0, -1]);
    // not the two arm ends (the centre of mass is not over them: it would tip) and no face of the notch
    expect(found).toHaveLength(5);
  });

  it('a sphere has none, a coarse one its flat facets', () => {
    expect(
      standingFaces(soup(new SphereGeometry(20, 64, 48))).faces,
    ).toHaveLength(0);
    expect(
      standingFaces(soup(new IcosahedronGeometry(20, 0))).faces,
    ).toHaveLength(20);
  });

  it('a big model (sampled first) keeps its whole faces, a big sphere still has none', () => {
    const cube = standingFaces(
      soup(new BoxGeometry(20, 20, 20, 70, 70, 70)),
    ).faces;
    expect(cube).toHaveLength(6);
    for (const f of cube)
      for (const v of f.tris)
        expect(Math.abs(v)).toBeLessThanOrEqual(10 + 1e-5);
    expect(
      standingFaces(soup(new SphereGeometry(50, 220, 160))).faces,
    ).toHaveLength(0);
  });

  it('a flat model has no solid to stand: no faces, no error', () => {
    expect(
      standingFaces(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])).faces,
    ).toEqual([]);
  });

  it('the spot under the pointer is the flat patch around the triangle', () => {
    const p = soup(new BoxGeometry(20, 20, 20, 4, 4, 4));
    const { surface } = standingFaces(p);
    expect(flatPatch(p, surface, 0)).toHaveLength(32);
    const s = soup(new SphereGeometry(20, 32, 24));
    expect(
      flatPatch(s, standingFaces(s).surface, 400).length,
    ).toBeLessThanOrEqual(2);
  });
});

describe('rings', () => {
  it('snaps to 15 degrees unless free', () => {
    expect([7, 8, -22, -23, 359].map((d) => snapDeg(d, false))).toEqual([
      0, 15, -15, -30, 360,
    ]);
    expect(snapDeg(7.3, true)).toBe(7.3);
  });

  it('a ring turns by the angle the pointer travels around it', () => {
    const gizmo = createRotateGizmo();
    gizmo.group.visible = true;
    gizmo.place(new Vector3(), 10);
    const camera = new PerspectiveCamera(35, 1, 0.1, 1000);
    camera.position.set(0, -20, 60);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const ray = new Raycaster();
    const towards = (deg: number) => {
      const a = (deg * Math.PI) / 180;
      const q = new Vector3(10 * Math.cos(a), 10 * Math.sin(a), 0).project(
        camera,
      );
      ray.setFromCamera(new Vector2(q.x, q.y), camera);
      return ray;
    };
    const size = { width: 800, height: 800 };
    const drag = gizmo.begin(towards(-60), camera, size, 0, 0)!;
    expect(drag.axis).toBe('z');
    let got = 0;
    for (let d = -60; d <= 250; d += 10) got = drag.move(towards(d).ray, 0, 0);
    // counter-clockwise about +z, past half a turn without a jump
    expect(got).toBeCloseTo(310, 4);
  });
});
