// What the rotate tool draws on the model: the faces it can stand on as light patches, and the flat spot of the
// surface under the pointer. Both are children of the model's mesh, so they turn with it.
import * as THREE from 'three';
import { T_IDENT, transformPositions } from './orientation';
import { flatPatch, type Standing, type Surface } from './standingFaces';

/** patches are drawn this much smaller than their face, so neighbouring faces read apart */
const INSET = 0.06;

export interface FaceOverlay {
  group: THREE.Group;
  /** the patch under the ray: its distance and outward normal (in the oriented model) */
  pick(
    ray: THREE.Raycaster,
  ): {
    index: number;
    distance: number;
    normal: [number, number, number];
  } | null;
  /** centre of each patch, in world coordinates */
  centres: { at: THREE.Vector3; normal: THREE.Vector3 }[];
  /** light up one patch, none for null */
  lit(index: number | null): void;
  /** light up the flat spot around a surface hit (null: none) */
  spot(
    hit: { tri: number; point: THREE.Vector3; normal: THREE.Vector3 } | null,
    surface: Surface,
  ): void;
  dispose(): void;
}

const see = (opacity: number, color: THREE.ColorRepresentation) =>
  new THREE.MeshBasicMaterial({
    color,
    opacity,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

export function faceOverlay(
  standing: Standing,
  positions: Float32Array,
  orient: number[] | undefined,
  radius: number,
  accent: string,
): FaceOverlay {
  const t = orient ?? T_IDENT;
  const lift = radius * 0.002;
  const group = new THREE.Group();
  const rest = see(0.32, 0xffffff);
  const hover = see(0.75, accent);
  const line = new THREE.LineBasicMaterial({
    color: 0x303030,
    transparent: true,
    opacity: 0.55,
  });
  const patches: THREE.Mesh[] = [];
  const centres: FaceOverlay['centres'] = [];
  const normals: [number, number, number][] = [];
  for (const f of standing.faces) {
    const [x, y, z] = f.normal;
    const n = new THREE.Vector3(
      x * t[0] + y * t[3] + z * t[6],
      x * t[1] + y * t[4] + z * t[7],
      x * t[2] + y * t[5] + z * t[8],
    ).normalize();
    const tris = transformPositions(f.tris, t);
    const centre = new THREE.Vector3();
    let area = 0;
    const tri = new THREE.Triangle();
    for (let i = 0; i < tris.length; i += 9) {
      tri.a.fromArray(tris, i);
      tri.b.fromArray(tris, i + 3);
      tri.c.fromArray(tris, i + 6);
      const a = tri.getArea();
      area += a;
      centre.addScaledVector(tri.getMidpoint(new THREE.Vector3()), a);
    }
    centre.divideScalar(area || 1);
    const inset = (p: Float32Array) => {
      const v = new THREE.Vector3();
      for (let i = 0; i < p.length; i += 3) {
        v.fromArray(p, i)
          .lerp(centre, INSET)
          .addScaledVector(n, lift)
          .toArray(p, i);
      }
      return new THREE.BufferGeometry().setAttribute(
        'position',
        new THREE.BufferAttribute(p, 3),
      );
    };
    const mesh = new THREE.Mesh(inset(tris), rest);
    patches.push(mesh);
    normals.push([n.x, n.y, n.z]);
    group.add(
      mesh,
      new THREE.LineSegments(inset(transformPositions(f.rim, t)), line),
    );
    centres.push({ at: centre, normal: n });
  }

  const spotFill = new THREE.Mesh(new THREE.BufferGeometry(), hover);
  const spotRing = new THREE.Mesh(
    new THREE.RingGeometry(radius * 0.035, radius * 0.05, 40),
    new THREE.MeshBasicMaterial({
      color: accent,
      side: THREE.DoubleSide,
      depthTest: false,
      transparent: true,
    }),
  );
  spotRing.renderOrder = 9;
  spotFill.visible = spotRing.visible = false;
  spotFill.frustumCulled = false;
  group.add(spotFill, spotRing);
  let spotted = -1;

  return {
    group,
    centres,
    pick(ray) {
      const hit = ray.intersectObjects(patches, false)[0];
      if (!hit) return null;
      const index = patches.indexOf(hit.object as THREE.Mesh);
      return { index, distance: hit.distance, normal: normals[index] };
    },
    lit(index) {
      patches.forEach((m, i) => (m.material = i === index ? hover : rest));
    },
    spot(hit, surface) {
      spotFill.visible = spotRing.visible = !!hit;
      if (!hit) return;
      spotRing.position.copy(hit.point).addScaledVector(hit.normal, lift * 2);
      spotRing.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 0, 1),
        hit.normal,
      );
      if (hit.tri === spotted) return;
      spotted = hit.tri;
      const region = flatPatch(positions, surface, hit.tri);
      const p = new Float32Array(region.length * 9);
      region.forEach((r, i) =>
        p.set(positions.subarray(r * 9, r * 9 + 9), i * 9),
      );
      spotFill.geometry.dispose();
      spotFill.geometry = new THREE.BufferGeometry().setAttribute(
        'position',
        new THREE.BufferAttribute(p, 3),
      );
    },
    dispose() {
      group.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments)
          o.geometry.dispose();
      });
      for (const m of [rest, hover, line, spotRing.material]) m.dispose();
    },
  };
}
