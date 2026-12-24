// Three rotation rings about the bed's axes, as in slicers: grab a ring and the angle follows the pointer around
// it. A ring seen almost edge-on has no usable plane under the pointer; it is then turned like a wheel, by the
// screen distance travelled along the direction its near side moves.
import * as THREE from 'three';

export type Axis = 'x' | 'y' | 'z';
export const AXES: Axis[] = ['x', 'y', 'z'];
export const SNAP_DEG = 15;

/** The angle a drag stands for: whole snap steps, or as dragged while free. */
export const snapDeg = (deg: number, free: boolean): number =>
  free ? deg : Math.round(deg / SNAP_DEG) * SNAP_DEG || 0;

const UNIT: Record<Axis, THREE.Vector3> = {
  x: new THREE.Vector3(1, 0, 0),
  y: new THREE.Vector3(0, 1, 0),
  z: new THREE.Vector3(0, 0, 1),
};
/** the usual axis colours, data colours of the drawing */
const COLOUR: Record<Axis, number> = { x: 0xe0443a, y: 0x35a04f, z: 0x3577d8 };
const ACTIVE = 0xf2b400;
/** below this |ray . axis| the ring is edge-on (15 degrees) */
const EDGE_ON = 0.26;

export interface Drag {
  axis: Axis;
  /** how far the pointer has turned the ring, degrees (counter-clockwise about the axis), unsnapped */
  move(ray: THREE.Ray, x: number, y: number): number;
  /** the point of the ring that the grabbed point reaches after `deg` degrees */
  at(deg: number): THREE.Vector3;
}

export function createRotateGizmo() {
  const group = new THREE.Group();
  group.visible = false;
  const visible: Record<string, THREE.Mesh> = {};
  const pickers: THREE.Mesh[] = [];
  const hidden = new THREE.MeshBasicMaterial({ visible: false });
  for (const a of AXES) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1, 0.009, 8, 128),
      new THREE.MeshBasicMaterial({
        color: COLOUR[a],
        depthTest: false,
        depthWrite: false,
        transparent: true,
      }),
    );
    ring.renderOrder = 10;
    // wide enough for a finger: a tube of 0.08 ring radii is about 25 px across at the fitted view
    const picker = new THREE.Mesh(
      new THREE.TorusGeometry(1, 0.08, 6, 64),
      hidden,
    );
    picker.name = a;
    for (const m of [ring, picker]) {
      if (a === 'x') m.rotation.y = Math.PI / 2;
      if (a === 'y') m.rotation.x = Math.PI / 2;
      group.add(m);
    }
    visible[a] = ring;
    pickers.push(picker);
  }
  const spoke = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]),
    new THREE.LineBasicMaterial({
      color: ACTIVE,
      depthTest: false,
      transparent: true,
    }),
  );
  spoke.renderOrder = 11;
  spoke.visible = false;
  spoke.frustumCulled = false;
  group.add(spoke);

  const paint = (lit: Axis | null, only: boolean) => {
    for (const a of AXES) {
      const m = visible[a].material as THREE.MeshBasicMaterial;
      m.color.setHex(a === lit ? ACTIVE : COLOUR[a]);
      visible[a].visible = !only || a === lit;
    }
  };

  const pick = (
    ray: THREE.Raycaster,
  ): { axis: Axis; point: THREE.Vector3 } | null => {
    if (!group.visible) return null;
    group.updateMatrixWorld();
    const hit = ray.intersectObjects(pickers, false)[0];
    return hit ? { axis: hit.object.name as Axis, point: hit.point } : null;
  };

  return {
    group,
    pick,
    highlight: (axis: Axis | null) => paint(axis, false),
    place(centre: THREE.Vector3, radius: number) {
      group.position.copy(centre);
      group.scale.setScalar(radius);
    },
    begin(
      ray: THREE.Raycaster,
      camera: THREE.PerspectiveCamera,
      size: { width: number; height: number },
      x: number,
      y: number,
    ): Drag | null {
      const hit = pick(ray);
      if (!hit) return null;
      const axis = UNIT[hit.axis];
      const centre = group.position.clone();
      const radius = group.scale.x;
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
        axis,
        centre,
      );
      const onPlane = (r: THREE.Ray): THREE.Vector3 | null => {
        const p = r.intersectPlane(plane, new THREE.Vector3());
        return p ? p.sub(centre) : null;
      };
      const toScreen = (p: THREE.Vector3) => {
        const q = p.clone().project(camera);
        return new THREE.Vector2(
          ((q.x + 1) / 2) * size.width,
          ((1 - q.y) / 2) * size.height,
        );
      };
      const edgeOn = Math.abs(ray.ray.direction.dot(axis)) < EDGE_ON;
      const grabbed = (
        (!edgeOn && onPlane(ray.ray)) ||
        hit.point.clone().sub(centre).projectOnPlane(axis)
      ).setLength(radius);
      // the near side of the ring moves along axis x (towards the camera)
      const near = axis
        .clone()
        .cross(camera.position.clone().sub(centre).projectOnPlane(axis))
        .setLength(radius);
      const wheel = toScreen(centre.clone().add(near)).sub(toScreen(centre));
      let last = grabbed.clone();
      let total = 0;
      paint(hit.axis, true);
      spoke.visible = true;
      return {
        axis: hit.axis,
        move(r, px, py) {
          if (edgeOn)
            return THREE.MathUtils.radToDeg(
              ((px - x) * wheel.x + (py - y) * wheel.y) /
                Math.max(1, wheel.lengthSq()),
            );
          const v = onPlane(r);
          if (v && v.lengthSq() > 0) {
            total += Math.atan2(axis.dot(last.clone().cross(v)), last.dot(v));
            last = v;
          }
          return THREE.MathUtils.radToDeg(total);
        },
        at(deg) {
          const to = grabbed
            .clone()
            .applyAxisAngle(axis, THREE.MathUtils.degToRad(deg));
          const p = spoke.geometry.getAttribute('position');
          [grabbed, new THREE.Vector3(), to].forEach((v, i) =>
            p.setXYZ(i, v.x / radius, v.y / radius, v.z / radius),
          );
          p.needsUpdate = true;
          return to.add(centre);
        },
      };
    },
    end() {
      spoke.visible = false;
      paint(null, false);
    },
    dispose() {
      group.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Line) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
    },
  };
}
