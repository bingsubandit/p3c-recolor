// Everything about a model that costs time per triangle: what the viewer draws and what follows the print
// orientation. Run off the main thread (orient.worker.ts); the main thread only turns the mesh by the pose.
import {
  T_IDENT,
  isIdentityRot,
  orientTransform,
  transformPositions,
} from '../orientation';
import { triangleAreas } from '../palette';
import {
  sliceGeometry,
  type LayerGeometry,
  type Process,
} from '../printEstimate';
import { smoothNormals } from '../smoothNormals';
import { asExported, paintedBand, topFaceDecision } from '../topFaceRule';
import type { RepeatedMesh } from '../types';

export interface MeshInput {
  positions: Float32Array;
  states: Uint16Array;
  usedExtruders: number[];
}

/** The extruders a triangle can print with; `region` holds indices into this list. */
export const regionExtruders = (usedExtruders: readonly number[]): number[] => [
  ...new Set([...usedExtruders, usedExtruders[0] ?? 1]),
];

export interface Bounds {
  /** centre of the bounding box, radius of the sphere around it, lowest z */
  center: [number, number, number];
  radius: number;
  zMin: number;
}

/** What the viewer needs of a model as loaded; turning it changes none of this. */
export interface PreparedMesh {
  /** crease-aware vertex normals (lib/smoothNormals.ts): rotating them equals smoothing the rotated mesh */
  normals: Float32Array;
  /** the face's own unit normal per corner (4 numbers, the last unused; normalised shorts): the mixes' colours are read at
   * its angle, the smoothed normals are for shading */
  faces: Int16Array;
  /** per corner: index into `regionExtruders` */
  region: Float32Array;
  bounds: Bounds;
  /** area of every triangle: the colour shares are summed from it */
  areas: Float64Array;
}

export function boundsOf(positions: Float32Array): Bounds {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3)
    for (let j = 0; j < 3; j++) {
      const v = positions[i + j];
      if (v < lo[j]) lo[j] = v;
      if (v > hi[j]) hi[j] = v;
    }
  if (!Number.isFinite(lo[0])) return { center: [0, 0, 0], radius: 0, zMin: 0 };
  const c = [0, 1, 2].map((j) => (lo[j] + hi[j]) / 2) as Bounds['center'];
  let r2 = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i] - c[0],
      y = positions[i + 1] - c[1],
      z = positions[i + 2] - c[2];
    r2 = Math.max(r2, x * x + y * y + z * z);
  }
  return { center: c, radius: Math.sqrt(r2), zMin: lo[2] };
}

export function prepareMesh(m: MeshInput): PreparedMesh {
  const list = regionExtruders(m.usedExtruders);
  const index = new Map(list.map((e, i) => [e, i]));
  const fallback = m.usedExtruders[0] ?? 1;
  const region = new Float32Array(m.states.length * 3);
  for (let i = 0; i < m.states.length; i++)
    region.fill(index.get(m.states[i] || fallback) ?? 0, i * 3, i * 3 + 3);
  const smooth = smoothNormals(m.positions);
  return {
    normals: smooth.normals,
    faces: smooth.faces,
    region,
    bounds: boundsOf(m.positions),
    areas: triangleAreas(m.positions),
  };
}

export interface OrientInput extends MeshInput {
  rot: number[];
  process: Process;
  /** faces can take the top recipe (not a textured conversion) */
  tops: boolean;
  repeats?: RepeatedMesh[];
  /** extruder -> the mix it prints in; only read for meshes placed more than once */
  mixKeys: Record<number, string>;
}

/** Where the model lies; known before the rest of the job. */
export interface Pose {
  /** the 3MF transform (lib/orientation.ts) */
  t: number[];
  bounds: Bounds;
}

export interface Oriented extends Pose {
  rot: number[];
  /** the positions as they lie on the bed; undefined for the identity (the model as loaded) */
  positions?: Float32Array;
  /** the export's decision per triangle (lib/topFaceRule.ts) */
  topMask?: Uint8Array;
  /** per corner: the code of the band whose mix the face takes (topFaceRule.paintCode), else 0 */
  cornerTop: Uint8Array;
  /** the slicing the print estimate is made from */
  geometry: LayerGeometry;
}

export function orientJob(
  i: OrientInput,
  onPose?: (p: Pose) => void,
): Oriented {
  const identity = isIdentityRot(i.rot);
  const t = identity ? [...T_IDENT] : orientTransform(i.positions, i.rot);
  const positions = identity ? i.positions : transformPositions(i.positions, t);
  const pose = { t, bounds: boundsOf(positions) };
  onPose?.(pose);
  const topMask = i.tops
    ? asExported(
        topFaceDecision(positions, i.process),
        i.repeats,
        (e) => i.mixKeys[e] ?? String(e),
      )
    : undefined;
  const cornerTop = new Uint8Array(i.states.length * 3);
  if (topMask)
    for (let k = 0; k < topMask.length; k++)
      if (paintedBand(topMask[k]) !== undefined)
        cornerTop.fill(topMask[k], k * 3, k * 3 + 3);
  return {
    ...pose,
    rot: i.rot,
    positions: identity ? undefined : positions,
    topMask,
    cornerTop,
    geometry: sliceGeometry(
      positions,
      i.states,
      i.usedExtruders[0] ?? 1,
      i.process,
      topMask,
    ),
  };
}
