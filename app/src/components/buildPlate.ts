// A plain build plate under the model, for scale and orientation: a grid with a line every 10 mm (stronger every
// 50 mm) counted from the plate's origin, its outline, and a bar along the front edge (lowest y, the front in Bambu
// Studio). It only draws: nothing picks it, and it is left out when the camera is below it.
import * as THREE from 'three';

export interface PlateSpec {
  /** front left corner, in the model's (the export's) coordinates */
  origin: [number, number];
  /** width (x) and depth (y), mm */
  size: [number, number];
}

export const MINOR_MM = 10;
export const MAJOR_MM = 50;
/** depth of the front bar, outside the plate */
export const FRONT_MM = 6;
/** the plate lies this far under the model's lowest point, so the two faces never flicker */
const UNDER_MM = 0.05;

export interface PlateColours {
  fill: THREE.ColorRepresentation;
  line: THREE.ColorRepresentation;
  major: THREE.ColorRepresentation;
  front: THREE.ColorRepresentation;
}

/** Grid line positions across `length` mm: the multiples of MINOR_MM, as [minor, major]. */
export function gridLines(length: number): [number[], number[]] {
  const minor: number[] = [];
  const major: number[] = [];
  for (let at = MINOR_MM; at < length; at += MINOR_MM)
    (at % MAJOR_MM === 0 ? major : minor).push(at);
  return [minor, major];
}

export function createBuildPlate(
  { origin: [x0, y0], size: [w, d] }: PlateSpec,
  colours: PlateColours,
) {
  const group = new THREE.Group();
  const made: (THREE.BufferGeometry | THREE.Material)[] = [];
  const keep = <T extends THREE.BufferGeometry | THREE.Material>(t: T): T => {
    made.push(t);
    return t;
  };
  const flat = (color: THREE.ColorRepresentation, opacity: number) =>
    keep(
      new THREE.MeshBasicMaterial({
        color,
        opacity,
        transparent: true,
        depthWrite: false,
      }),
    );
  const quad = (
    name: string,
    width: number,
    depth: number,
    cx: number,
    cy: number,
    material: THREE.Material,
  ) => {
    const mesh = new THREE.Mesh(
      keep(new THREE.PlaneGeometry(width, depth)),
      material,
    );
    mesh.name = name;
    mesh.position.set(cx, cy, 0);
    group.add(mesh);
  };
  quad('plate', w, d, x0 + w / 2, y0 + d / 2, flat(colours.fill, 0.3));
  quad(
    'front',
    w,
    FRONT_MM,
    x0 + w / 2,
    y0 - FRONT_MM / 2,
    flat(colours.front, 0.85),
  );
  const lines = (
    name: 'minor' | 'major',
    points: number[],
    opacity: number,
  ) => {
    const g = keep(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    const seg = new THREE.LineSegments(
      g,
      keep(
        new THREE.LineBasicMaterial({
          color: name === 'major' ? colours.major : colours.line,
          opacity,
          transparent: true,
          depthWrite: false,
        }),
      ),
    );
    seg.name = name;
    group.add(seg);
  };
  const [minorX, majorX] = gridLines(w);
  const [minorY, majorY] = gridLines(d);
  // every line is drawn in pieces of one cell: a line that runs on behind the camera is clipped wrongly by software
  // renderers (Mesa drops it or leaves dark wedges over the view, SwiftShader drops it), a piece that does lies off
  // screen
  const cut = (len: number) => {
    const at = [0];
    while (at[at.length - 1] < len)
      at.push(Math.min(len, at[at.length - 1] + MINOR_MM));
    return at.slice(1).map((b, i) => [at[i], b]);
  };
  const along = (xs: number[], ys: number[]) => [
    ...xs.flatMap((x) =>
      cut(d).flatMap(([a, b]) => [x0 + x, y0 + a, 0, x0 + x, y0 + b, 0]),
    ),
    ...ys.flatMap((y) =>
      cut(w).flatMap(([a, b]) => [x0 + a, y0 + y, 0, x0 + b, y0 + y, 0]),
    ),
  ];
  lines('minor', along(minorX, minorY), 0.3);
  lines('major', along([0, ...majorX, w], [0, ...majorY, d]), 1);
  let z = 0;
  return {
    group,
    /** put the plate under a model whose lowest point is `zMin` */
    under(zMin: number) {
      z = zMin - UNDER_MM;
      group.position.z = z;
    },
    /** draw it only for a camera above it */
    seenFrom(cameraZ: number): boolean {
      group.visible = cameraZ > z;
      return group.visible;
    },
    dispose() {
      for (const m of made) m.dispose();
    },
  };
}
