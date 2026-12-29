// The peeled renderer on boxes, in a bare page (peel.spec.ts bundles this): what the GPU draws at one pixel against
// lib/peelCompose.ts on the crossings of the same ray found by ray-triangle intersection.
import * as THREE from 'three';
import { createPeel, type PeelFrame } from '../src/components/viewerPeel';
import {
  disposePeelGeometry,
  peelGeometry,
} from '../src/components/usePeelObject';
import { genericShared } from '../src/lib/genericOptics';
import {
  lightRow,
  SLAB_NODES,
  slabThickness,
} from '../src/lib/lightmodel/v2/slabTable';
import { transparentOptics } from '../src/lib/lightmodel/v2/transparent';
import {
  composeLit,
  type LightCrossing,
  type LightRow,
} from '../src/lib/peelLight';
import { shellsOf } from '../src/lib/peelParts';
import type { LoadedModel } from '../src/lib/types';

type Vec = [number, number, number];

export interface Box {
  /** centre and size, mm; the camera looks along +y */
  at: Vec;
  size: Vec;
  row: number;
  solid?: boolean;
  /** the row of the face away from the camera (painted shell) */
  far?: number;
  /** without the face away from the camera */
  open?: boolean;
  /** wound inwards */
  inward?: boolean;
}

export interface Scenario {
  boxes: Box[];
  opaque?: { at: Vec; size: Vec; color: Vec };
  moving?: boolean;
  /** rows with the tables of real optics instead of made-up ones */
  real?: boolean;
  dim?: number[];
  /** sky, ground and a light from the side, not the even light */
  lit?: boolean;
}

const SIZE = 101;
const PIXEL = 50;
const BACKGROUND: Vec = [0.5, 0.45, 0.4];
const PRINT = { wall: 1.2, infill: 0.05 };
const EVEN = { ambient: 1, sky: 0, ground: 0, dirs: [] };
const SIDE = {
  ambient: 0.2,
  sky: 0.3,
  ground: 0.1,
  dirs: [{ dir: new THREE.Vector3(0.3, -0.6, 0.74).normalize(), i: 0.5 }],
};
const FADE = { to: [0.88, 0.87, 0.84] as Vec, share: 0.7 };

const ri = genericShared().ri;

function madeUp(r: Vec, mu: Vec): LightRow {
  const table = {
    r: new Float32Array(SLAB_NODES * 3),
    t: new Float32Array(SLAB_NODES * 3),
  };
  for (let k = 0; k < SLAB_NODES; k++)
    for (let c = 0; c < 3; c++) {
      table.r[k * 3 + c] = r[c];
      table.t[k * 3 + c] = Math.exp(-mu[c] * slabThickness(k));
    }
  return {
    table,
    mut: mu,
    alb: [0.6, 0.5, 0.4],
    n: 1.459,
    ri,
    td: mu.map((m) => 0.8 * Math.exp(-m)) as Vec,
    rd: r,
  };
}

const MADE: LightRow[] = [
  madeUp([0.3, 0.02, 0.02], [0.03, 0.3, 0.3]),
  madeUp([0.02, 0.25, 0.04], [0.3, 0.04, 0.3]),
  madeUp([0.04, 0.04, 0.35], [0.25, 0.2, 0.03]),
];

let real: LightRow[] | undefined;
function realRows(): LightRow[] {
  real ??= ['#0086d6', '#ec008c', '#f4ee2a'].map((hex) => {
    const o = transparentOptics({ kind: 'tinted' }, hex);
    const mut = Array.from(o.mut) as Vec;
    const alb = Array.from(o.alb) as Vec;
    return lightRow({ mut, alb, n: 1.459, ri }, PRINT.wall);
  });
  return real;
}

/** The boxes as one loaded model: a part per box, the extruder is the row + 1. */
function modelOf(boxes: Box[]): LoadedModel {
  const positions: number[] = [];
  const states: number[] = [];
  const partIds: number[] = [];
  boxes.forEach((b, i) => {
    const g = new THREE.BoxGeometry(...b.size).toNonIndexed();
    g.translate(...b.at);
    const p = g.getAttribute('position').array;
    for (let t = 0; t < p.length; t += 9) {
      const tri = Array.from(p.slice(t, t + 9));
      if (b.open && tri[1] === tri[4] && tri[4] === tri[7])
        if (tri[1] > b.at[1]) continue;
      positions.push(
        ...(b.inward
          ? [...tri.slice(0, 3), ...tri.slice(6), ...tri.slice(3, 6)]
          : tri),
      );
      const away = tri[1] === tri[4] && tri[4] === tri[7] && tri[1] > b.at[1];
      states.push((away ? (b.far ?? b.row) : b.row) + 1);
      partIds.push(i);
    }
    g.dispose();
  });
  return {
    positions: Float32Array.from(positions),
    states: Uint16Array.from(states),
    partIds: Uint32Array.from(partIds),
    usedExtruders: [...new Set(states)],
  } as LoadedModel;
}

const canvas = document.createElement('canvas');
document.body.append(canvas);
const renderer = new THREE.WebGLRenderer({
  canvas,
  preserveDrawingBuffer: true,
});
renderer.setSize(SIZE, SIZE, false);
const background = () =>
  renderer.setClearColor(
    new THREE.Color().setRGB(...BACKGROUND, THREE.LinearSRGBColorSpace),
  );
background();
const camera = new THREE.PerspectiveCamera(2.4, 1, 500, 2000);
camera.up.set(0, 0, 1);
camera.position.set(0, -1000, 0);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld();
let peel = createPeel(renderer);

const srgb = (v: number) => {
  const c = Math.min(1, Math.max(0, v));
  return Math.round(
    255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055),
  );
};

function build(s: Scenario) {
  const rows = (s.real ? realRows() : MADE).map((r, i) => ({
    ...r,
    dim: !!s.dim?.includes(i),
  }));
  const model = modelOf(s.boxes);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(model.positions, 3),
  );
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry);
  mesh.updateMatrixWorld();
  const solid = s.boxes.filter((b) => b.solid).map((b) => b.row + 1);
  const found = peelGeometry(
    mesh,
    model,
    new Map(rows.map((_, i) => [i + 1, i])),
    new Set(),
    solid,
  )!;
  const scene = new THREE.Scene();
  let wall: THREE.Mesh | undefined;
  if (s.opaque) {
    wall = new THREE.Mesh(
      new THREE.BoxGeometry(...s.opaque.size),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color().setRGB(
          ...s.opaque.color,
          THREE.LinearSRGBColorSpace,
        ),
      }),
    );
    wall.position.set(...s.opaque.at);
    scene.add(wall);
  }
  const frame: PeelFrame = {
    scene,
    camera,
    objects: [{ ...found, rows }],
    overlays: [],
    lights: s.lit ? SIDE : EVEN,
    print: PRINT,
    white: 1,
    fadeTo: FADE.to,
    fade: FADE.share,
    bounds: new THREE.Sphere(new THREE.Vector3(), 60),
  };
  return { rows, model, frame, geometry, found, wall };
}

/** The colour lib/peelLight.ts gives for the ray through the middle of the canvas. */
function expected(s: Scenario, b: ReturnType<typeof build>) {
  const ray = new THREE.Ray(
    camera.position.clone(),
    new THREE.Vector3(0, 1, 0),
  );
  const shells = shellsOf(b.model);
  const p = b.model.positions;
  const v = [0, 1, 2].map(() => new THREE.Vector3());
  const layers: LightCrossing[] = [];
  const hit = new THREE.Vector3();
  const stop = s.opaque
    ? s.opaque.at[1] - s.opaque.size[1] / 2 - camera.position.y
    : Infinity;
  const rig = b.frame.lights;
  for (let t = 0; t < b.model.states.length; t++) {
    v.forEach((x, k) => x.fromArray(p, t * 9 + k * 3));
    if (!ray.intersectTriangle(v[0], v[1], v[2], false, hit)) continue;
    const n = new THREE.Triangle(v[0], v[1], v[2]).getNormal(
      new THREE.Vector3(),
    );
    const dist = hit.distanceTo(ray.origin);
    const part = shells.of[t];
    if (dist > stop + 1e-3) continue;
    const facing = n.dot(ray.direction);
    // outward for a closed shell, the side seen for an open one
    const out = n
      .clone()
      .multiplyScalar(
        b.found.parts[part].closed
          ? shells.inward[part]
            ? -1
            : 1
          : facing < 0
            ? 1
            : -1,
      );
    const light =
      rig.ambient +
      rig.ground +
      (rig.sky - rig.ground) * (0.5 + 0.5 * out.z) +
      rig.dirs.reduce((sum, d) => sum + d.i * Math.max(0, out.dot(d.dir)), 0);
    layers.push({
      dist,
      part,
      front: facing < 0 !== shells.inward[part],
      cos: Math.abs(facing),
      light: [light, light, light],
      row: b.rows[b.model.states[t] - 1],
    });
  }
  const step = (l: LightCrossing) => Math.round(l.dist * 100);
  layers.sort(
    (x, y) =>
      step(x) - step(y) || x.part * 2 + +x.front - y.part * 2 - +y.front,
  );
  const around =
    rig.ambient +
    (rig.sky + rig.ground) / 2 +
    rig.dirs.reduce((sum, d) => sum + d.i / 4, 0);
  const parts = b.found.parts.map((x, k) => {
    // mean chord 4 V / S of the box
    const [w, h, d] = s.boxes[k].size;
    return {
      ...x,
      row: b.rows[s.boxes[k].row],
      chord: x.closed ? (2 * w * h * d) / (w * h + h * d + w * d) : 0,
    };
  });
  const got = composeLit(
    layers.slice(0, s.moving ? 4 : 8),
    parts,
    { ...PRINT, around: [around, around, around] },
    FADE,
  );
  const behind = s.opaque?.color ?? BACKGROUND;
  return {
    crossings: layers.length,
    rgb: got.color.map((c, i) => srgb(c + got.through[i] * behind[i])),
  };
}

function free(b: ReturnType<typeof build>) {
  disposePeelGeometry(b.found.geometry);
  b.geometry.dispose();
  b.wall?.geometry.dispose();
  (b.wall?.material as THREE.Material | undefined)?.dispose();
}

function paint(s: Scenario, b: ReturnType<typeof build>) {
  for (let i = 0; i < (s.moving ? 1 : peel.samples); i++)
    peel.draw(b.frame, { moving: !!s.moving, sample: i });
  const gl = renderer.getContext();
  const px = new Uint8Array(4);
  renderer.setRenderTarget(null);
  gl.readPixels(PIXEL, PIXEL, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  return [px[0], px[1], px[2]];
}

function run(s: Scenario) {
  const b = build(s);
  const got = paint(s, b);
  const want = expected(s, b);
  const error = renderer.getContext().getError();
  free(b);
  return { got, want: want.rgb, crossings: want.crossings, error };
}

/** The same picture after the context was lost and came back. */
async function lost(s: Scenario) {
  const b = build(s);
  const before = paint(s, b);
  const gl = renderer.getContext();
  const lose = gl.getExtension('WEBGL_lose_context')!;
  const event = (name: string) =>
    new Promise((done) => canvas.addEventListener(name, done, { once: true }));
  const gone = event('webglcontextlost');
  lose.loseContext();
  await gone;
  const back = event('webglcontextrestored');
  await new Promise((done) => setTimeout(done, 50));
  lose.restoreContext();
  await back;
  // three forgets the clear colour with the context (the app sets its preset again, Viewer.tsx)
  background();
  const after = paint(s, b);
  free(b);
  return { before, after };
}

/** GPU objects before a picture and after it was disposed of. */
function disposal(s: Scenario) {
  peel.dispose();
  peel = createPeel(renderer);
  const count = () => ({ ...renderer.info.memory });
  const before = count();
  const b = build(s);
  paint(s, b);
  paint({ ...s, moving: true }, b);
  const during = count();
  peel.dispose();
  free(b);
  const after = count();
  peel = createPeel(renderer);
  return { before, during, after };
}

declare global {
  interface Window {
    peelHarness: {
      run: typeof run;
      lost: typeof lost;
      disposal: typeof disposal;
      supported: boolean;
    };
  }
}
window.peelHarness = {
  run,
  lost,
  disposal,
  supported: renderer.extensions.has('EXT_color_buffer_float'),
};
