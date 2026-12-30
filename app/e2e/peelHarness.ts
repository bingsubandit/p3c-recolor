// The peeled renderer on boxes, in a bare page (peel.spec.ts bundles this): what the GPU draws at one pixel against
// lib/peelLight.ts with the ways of lib/peelTrace.ts, both on crossings found by ray-triangle intersection through the
// middle of the same pixels.
import * as THREE from 'three';
import { markPrinted } from '../src/components/viewerPaint';
import { createPeel, type PeelFrame } from '../src/components/viewerPeel';
import {
  disposePeelGeometry,
  peelGeometry,
} from '../src/components/usePeelObject';
import { genericShared } from '../src/lib/genericOptics';
import { SLAB_NODES, slabThickness } from '../src/lib/lightmodel/v2/slabTable';
import { lightRow } from '../src/lib/lightmodel/v2/lightRow';
import { transparentOptics } from '../src/lib/lightmodel/v2/transparent';
import {
  composeLit,
  orderContacts,
  type LightCrossing,
  type LightRow,
} from '../src/lib/peelLight';
import { fresnelAir } from '../src/lib/internalReflectance';
import {
  along,
  dot,
  refractIn,
  rimPath,
  solidPath,
  type PeelView,
  type V3,
} from '../src/lib/peelTrace';
import { shellsOf } from '../src/lib/peelParts';
import type { LoadedModel } from '../src/lib/types';

type Vec = [number, number, number];
type RGB = [number, number, number];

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
  /** an opaque body of this colour, printed with the model */
  paint?: Vec;
  /** a cavity of this size in the middle of the box, of the same part */
  hole?: Vec;
  /** triangles along each side of the cavity, where it is not the box's own */
  holeCut?: number;
  /** turned about x then z, radians */
  turn?: [number, number];
  /** triangles along each side */
  cut?: number;
  /** a cylinder along z of diameter size[0] and height size[2] */
  round?: boolean;
}

export interface Scenario {
  boxes: Box[];
  /** an opaque box that is not part of the model; `printed`: it can end a way of light */
  opaque?: { at: Vec; size: Vec; color: Vec; printed?: boolean };
  moving?: boolean;
  /** follow the refracted ways while moving (always at rest) */
  trace?: boolean;
  /** samples per chord, where it is not the rule's own */
  per?: number;
  /** a wide-angle camera close by */
  near?: boolean;
  /** compare a grid of pixels, not the middle one */
  grid?: boolean;
  /** compare every pixel */
  every?: boolean;
  /** the view from this direction, not along y, and this much closer in */
  from?: Vec;
  zoom?: number;
  /** pixels of the picture's side */
  size?: number;
  /** rows with the tables of real optics instead of made-up ones */
  real?: boolean;
  dim?: number[];
  /** sky, ground and a light from the side, not the even light */
  lit?: boolean;
}

let SIZE = 101;
const PIXEL = 50;
/** pixels of a `grid` scene */
const GRID = Array.from({ length: 17 }, (_, i) => 10 + 5 * i);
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
  const ground = (k0: number) =>
    Float32Array.from(
      { length: SLAB_NODES * 3 },
      (_, i) => k0 * r[i % 3] + 0.1,
    );
  return {
    table,
    contact: { r0: ground(0.5), a: ground(0.3), b: ground(0.2) },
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

/** extruder of the opaque body `i` */
const PAINT = 100;

/** A box of `size` where the part stands, or with `round` a cylinder, `k` segments per side (24 around). */
function shape(b: Box, size: Vec, k: number): THREE.BufferGeometry {
  const g = (
    b.round
      ? new THREE.CylinderGeometry(
          size[0] / 2,
          size[0] / 2,
          size[2],
          24 * k,
        ).rotateX(Math.PI / 2)
      : new THREE.BoxGeometry(...size, k, k, k)
  ).toNonIndexed();
  if (b.turn) g.rotateX(b.turn[0]).rotateZ(b.turn[1]);
  g.translate(...b.at);
  return g;
}

/** The boxes as one loaded model: a part per box, the extruder is the row + 1. */
function modelOf(boxes: Box[]): LoadedModel {
  const positions: number[] = [];
  const states: number[] = [];
  const partIds: number[] = [];
  boxes.forEach((b, i) => {
    const whole = shape(b, b.size, b.cut ?? 1);
    const p = whole.getAttribute('position').array;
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
      states.push(b.paint ? PAINT + i : (away ? (b.far ?? b.row) : b.row) + 1);
      partIds.push(i);
    }
    whole.dispose();
    if (b.hole) {
      const inner = shape(b, b.hole, b.holeCut ?? b.cut ?? 1);
      const q = inner.getAttribute('position').array;
      for (let t = 0; t < q.length; t += 9) {
        // wound the other way round: its normals point into the cavity
        positions.push(
          ...q.slice(t, t + 3),
          ...q.slice(t + 6, t + 9),
          ...q.slice(t + 3, t + 6),
        );
        states.push(b.row + 1);
        partIds.push(i);
      }
      inner.dispose();
    }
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
/** the telephoto view of the boxes, or a wide one from close by */
function aim(near: boolean, from?: Vec, zoom = 1) {
  camera.fov = near ? 45 : 2.4 / zoom;
  camera.near = near ? 1 : 500;
  camera.position.set(0, near ? -55 : -1000, 0);
  if (from) camera.position.fromArray(from).normalize().multiplyScalar(1000);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}
aim(false);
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
    (e) => s.boxes[e - PAINT].paint!,
  )!;
  const scene = new THREE.Scene();
  const walls: THREE.Mesh[] = [];
  /** the opaque surfaces, for the picture and for the rays of `expected` */
  const surfaces: { mesh: THREE.Mesh; color: Vec; printed: boolean }[] = [];
  const put = (
    geo: THREE.BufferGeometry,
    color: Vec,
    printed: boolean,
  ): THREE.Mesh => {
    const material = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(...color, THREE.LinearSRGBColorSpace),
    });
    if (printed) material.onBeforeCompile = markPrinted;
    material.customProgramCacheKey = () => `${printed}`;
    const wall = new THREE.Mesh(geo, material);
    scene.add(wall);
    walls.push(wall);
    surfaces.push({ mesh: wall, color, printed });
    return wall;
  };
  if (s.opaque) {
    put(
      new THREE.BoxGeometry(...s.opaque.size),
      s.opaque.color,
      !!s.opaque.printed,
    ).position.set(...s.opaque.at);
  }
  s.boxes.forEach((b) => {
    if (b.paint) put(shape(b, b.size, b.cut ?? 1), b.paint, true);
  });
  scene.updateMatrixWorld();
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
    perChord: s.per,
  };
  return { rows, model, frame, geometry, found, walls, surfaces };
}

/** What lib/peelLight.ts and lib/peelTrace.ts give for the rays through the middles of pixels. */
function expected(s: Scenario, b: ReturnType<typeof build>) {
  const shells = shellsOf(b.model);
  const p = b.model.positions;
  const rig = b.frame.lights;
  const eye = camera.position;
  const cam: V3 = [eye.x, eye.y, eye.z];
  const moving = !!s.moving;
  const most = moving ? 4 : 8;
  // the peel while moving is drawn at half the size
  const size = moving ? Math.floor(SIZE / 2) : SIZE;
  const light = (n: V3): RGB => {
    const v =
      rig.ambient +
      rig.ground +
      (rig.sky - rig.ground) * (0.5 + 0.5 * n[2]) +
      rig.dirs.reduce(
        (sum, d) => sum + d.i * Math.max(0, dot(n, d.dir.toArray())),
        0,
      );
    return [v, v, v];
  };
  const all =
    rig.ambient +
    (rig.sky + rig.ground) / 2 +
    rig.dirs.reduce((sum, d) => sum + d.i / 4, 0);
  const around: RGB = [all, all, all];

  const tris = Array.from({ length: b.model.states.length }, (_, t) => {
    const v = [0, 1, 2].map((k) =>
      new THREE.Vector3().fromArray(p, t * 9 + k * 3),
    );
    const n = new THREE.Triangle(v[0], v[1], v[2]).getNormal(
      new THREE.Vector3(),
    );
    return { v, n, part: shells.of[t], e: b.model.states[t] };
  }).filter((t) => t.e < PAINT);
  const rayAt = (x: number, y: number, of: number) => {
    const caster = new THREE.Raycaster();
    caster.setFromCamera(
      new THREE.Vector2(((x + 0.5) / of) * 2 - 1, ((y + 0.5) / of) * 2 - 1),
      camera,
    );
    return caster;
  };
  type Pixel = {
    ray: THREE.Ray;
    ground: { dist: number; rgb: RGB; printed: boolean };
    layers: (LightCrossing & { n: V3; e: number; behind: boolean })[];
    total: number;
  };
  const seen = new Map<number, Pixel>();
  const cast = (caster: THREE.Raycaster): Pixel => {
    const ray = caster.ray;
    let ground = {
      dist: Infinity,
      rgb: BACKGROUND as RGB,
      printed: false,
    };
    for (const o of b.surfaces) {
      const h = caster.intersectObject(o.mesh)[0];
      if (h && h.distance < ground.dist)
        ground = { dist: h.distance, rgb: o.color, printed: o.printed };
    }
    const hit = new THREE.Vector3();
    const layers: Pixel['layers'] = [];
    for (const t of tris) {
      if (!ray.intersectTriangle(t.v[0], t.v[1], t.v[2], false, hit)) continue;
      const dist = hit.distanceTo(ray.origin);
      const behind = dist > ground.dist + 1e-3;
      const facing = t.n.dot(ray.direction);
      const front = facing < 0 !== shells.inward[t.part];
      // a ray through the edge of two triangles of one face
      if (
        layers.some(
          (l) =>
            l.part === t.part &&
            l.front === front &&
            Math.abs(l.dist - dist) < 1e-4,
        )
      )
        continue;
      // outward for a closed shell, the side seen for an open one
      const out = t.n
        .clone()
        .multiplyScalar(
          b.found.parts[t.part].closed
            ? shells.inward[t.part]
              ? -1
              : 1
            : facing < 0
              ? 1
              : -1,
        );
      const n: V3 = [out.x, out.y, out.z];
      layers.push({
        dist,
        part: t.part,
        front,
        cos: Math.abs(facing),
        light: light(n),
        row: b.rows[t.e - 1],
        n,
        e: t.e,
        behind,
      });
    }
    const step = (l: LightCrossing) => Math.round(l.dist * 100);
    layers.sort(
      (u, v) =>
        step(u) - step(v) || u.part * 2 + +u.front - v.part * 2 - +v.front,
    );
    const out = {
      ray,
      ground,
      layers: layers.slice(0, most),
      // in the picture: those in front of what is opaque
      total: layers.filter((l) => !l.behind).length,
    };
    return out;
  };
  const pixel = (x: number, y: number): Pixel => {
    const key = y * size + x;
    let had = seen.get(key);
    if (!had) seen.set(key, (had = cast(rayAt(x, y, size))));
    return had;
  };
  const at = (q: V3) => {
    const c = new THREE.Vector3(...q).project(camera);
    const clamp = (v: number) =>
      Math.min(size - 1, Math.max(0, Math.floor((v * 0.5 + 0.5) * size)));
    return pixel(clamp(c.x), clamp(c.y));
  };
  const range = (q: V3) =>
    Math.hypot(q[0] - cam[0], q[1] - cam[1], q[2] - cam[2]);
  const view: PeelView = {
    dir: (q) => {
      const d = range(q);
      return [(q[0] - cam[0]) / d, (q[1] - cam[1]) / d, (q[2] - cam[2]) / d];
    },
    depth: range,
    layers: (q) => at(q).layers,
    opaque: (q) => at(q).ground,
  };

  const parts = b.found.parts.map((x, k) => {
    const box = s.boxes[k];
    const [w, h, d] = box.size;
    // mean chord 4 V / S of a box, unless a core or a face changes it (peelGround.test.ts)
    const plain = !box.round && !box.hole && !s.boxes.some((q) => q.paint);
    return {
      ...x,
      row: b.rows[box.row],
      chord:
        x.closed && plain ? (2 * w * h * d) / (w * h + h * d + w * d) : x.chord,
    };
  });

  const of = (x: number, y: number) => {
    const here = pixel(x, y);
    const d = here.ray.direction.toArray() as V3;
    const shown = orderContacts(
      here.layers.filter((l) => !l.behind),
      parts,
    );
    const list: LightCrossing[] = shown.map((l) => ({ ...l }));
    let bent = 0;
    if (!moving || s.trace)
      shown.forEach((l, i) => {
        const q = parts[l.part];
        if (!l.front || !q.closed) return;
        const next = shown[i + 1];
        // a part that starts inside this one ends its light's way first
        if (
          q.solid &&
          next &&
          next.part !== l.part &&
          next.front &&
          next.part > l.part
        )
          return;
        const n = (l.row ?? q.row).n;
        const start = along(cam, d, l.dist);
        const t = refractIn(d, l.n, n);
        const way = q.solid
          ? solidPath(view, l.part, start, t, q.chord, n, s.per)
          : rimPath(view, l.part, start, l.n, t, PRINT.wall, q.chord, n, s.per);
        if (!way) return;
        const lost = q.solid && !way.n && !way.opaque && way.bounces === 0;
        if (way.bounces || way.opaque) bent++;
        list[i].path = lost
          ? {
              mm: Math.min(q.chord, here.ground.dist - l.dist),
              f: fresnelAir(n, l.cos),
              light: around,
              bent: false,
            }
          : {
              mm: way.mm,
              f: way.f,
              light: way.opaque ?? (way.n ? light(way.n) : around),
              bent: way.bounces > 0,
              opaque: way.opaque,
            };
      });
    const got = composeLit(
      list,
      parts,
      { ...PRINT, around, cut: shown.length === most },
      FADE,
    );
    const behind = here.ground.rgb;
    return {
      crossings: here.total,
      bent,
      lin: got.color.map((c, i) => c + got.through[i] * behind[i]),
    };
  };
  return of;
}

function free(b: ReturnType<typeof build>) {
  disposePeelGeometry(b.found.geometry);
  b.geometry.dispose();
  for (const w of b.walls) {
    w.geometry.dispose();
    (w.material as THREE.Material).dispose();
  }
}

function paint(s: Scenario, b: ReturnType<typeof build>) {
  for (let i = 0; i < (s.moving ? 1 : peel.samples); i++)
    peel.draw(b.frame, { moving: !!s.moving, sample: i, trace: s.trace });
  const gl = renderer.getContext();
  const px = new Uint8Array(SIZE * SIZE * 4);
  renderer.setRenderTarget(null);
  gl.readPixels(0, 0, SIZE, SIZE, gl.RGBA, gl.UNSIGNED_BYTE, px);
  return (x: number, y: number) => {
    const o = (y * SIZE + x) * 4;
    return [px[o], px[o + 1], px[o + 2]];
  };
}

function run(s: Scenario) {
  aim(!!s.near, s.from, s.zoom);
  SIZE = s.size ?? 101;
  renderer.setSize(SIZE, SIZE, false);
  const b = build(s);
  const got = paint(s, b);
  const want = expected(s, b);
  const all = Array.from({ length: SIZE }, (_, i) => i);
  const pixels = s.every
    ? all.flatMap((y) => all.map((x) => [x, y]))
    : s.grid
      ? GRID.flatMap((y) => GRID.map((x) => [x, y]))
      : [[PIXEL, PIXEL]];
  // a moving picture is half the size: the middle of the four canvas pixels of one of its own
  // a moving picture is half the size, stretched over the canvas with linear filtering
  const half = Math.floor(SIZE / 2);
  const results = pixels.map(([x, y]) => {
    let w = want(x, y);
    if (s.moving) {
      const u = ((x + 0.5) / SIZE) * half - 0.5;
      const v = ((y + 0.5) / SIZE) * half - 0.5;
      const [i, j] = [Math.floor(u), Math.floor(v)];
      const four = [
        [i, j],
        [i + 1, j],
        [i, j + 1],
        [i + 1, j + 1],
      ].map(([a, b]) => want(a, b));
      const share = [
        (1 - u + i) * (1 - v + j),
        (u - i) * (1 - v + j),
        (1 - u + i) * (v - j),
        (u - i) * (v - j),
      ];
      // at the silhouette the stretched picture also mixes in what the scene's own pass put there
      w = {
        ...w,
        crossings: Math.min(...four.map((q) => q.crossings)),
        lin: [0, 1, 2].map((c) =>
          four.reduce((sum, q, k) => sum + share[k] * q.lin[c], 0),
        ),
      };
    }
    return {
      x,
      y,
      got: got(x, y),
      want: w.lin.map(srgb),
      crossings: w.crossings,
      bent: w.bent,
    };
  });
  const error = renderer.getContext().getError();
  free(b);
  const mid = results.length === 1 ? results[0] : results[results.length >> 1];
  return { ...mid, pixels: results, error };
}

/** The same picture after the context was lost and came back. */
async function lost(s: Scenario) {
  aim(!!s.near);
  const b = build(s);
  const before = paint(s, b)(PIXEL, PIXEL);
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
  const after = paint(s, b)(PIXEL, PIXEL);
  free(b);
  return { before, after };
}

/** GPU objects before a picture and after it was disposed of. */
function disposal(s: Scenario) {
  peel.dispose();
  peel = createPeel(renderer);
  const count = () => ({ ...renderer.info.memory });
  const before = count();
  aim(!!s.near);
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
