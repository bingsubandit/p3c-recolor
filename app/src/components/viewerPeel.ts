// Depth peeling of the see-through parts (project/research/transparent-preview-2026-12.md): the opaque scene is drawn
// first, then the see-through triangles layer by layer front to back, and one pass composes each pixel's crossings
// with the wall tables (lib/peelCompose.ts is the same rule in TypeScript). Method as in the depth peeling demo of
// gkjohnson (MIT, https://github.com/gkjohnson/three-depthpeeling-demo); no code taken from it.
import * as THREE from 'three';
import { PRINTED_ALPHA, surfaceAlpha } from './viewerPaint';
import type { RGB } from '../lib/color';
import { SLAB_NODES } from '../lib/lightmodel/v2/slabNodes';
import type { PeelPrint } from '../lib/peelCompose';
import type { LightRow } from '../lib/peelLight';
import {
  composeFragment,
  DEPTH_STEPS,
  TABLE_ROWS,
  PEEL_LAYERS,
  PEEL_LAYERS_MOVING,
  BEHIND,
} from './peelShader';
import { TRACE_PER_CHORD } from '../lib/peelTrace';

export {
  PEEL_LAYERS,
  PEEL_LAYERS_MOVING,
  PEEL_MAX_PARTS,
  PEEL_MAX_ROWS,
} from './peelShader';

/** Jittered frames averaged at rest: the four positions of the usual 4x multisampling, which the opaque view has. */
const JITTER: readonly (readonly [number, number])[] = [
  [-0.125, -0.375],
  [0.375, -0.125],
  [-0.375, 0.125],
  [0.125, 0.375],
];
/** What an object hands over: its see-through triangles and what they are made of. */
export interface PeelObject {
  /** position, normal and aPeel (part, row) per corner; the index lists the see-through, not hidden triangles */
  geometry: THREE.BufferGeometry;
  /** the object's mesh: the peeled mesh lies where it lies */
  mesh: THREE.Mesh;
  rows: (LightRow & { dim: boolean })[];
  /** what draws these triangles in the scene while the peel cannot yet: hidden during a peeled frame */
  stand?: THREE.Material;
  /**
   * `flip`: the shell is wound inwards; `chord`: its mean chord 4 V / S, mm; `ground`: what opaque surfaces in it
   * take (lib/peelGround.ts)
   */
  parts: {
    solid: boolean;
    closed: boolean;
    flip: boolean;
    chord: number;
    ground?: RGB;
  }[];
}

/** The lights of the opaque view, as irradiance / pi (what a Lambert surface multiplies its colour by). */
export interface PeelLights {
  ambient: number;
  sky: number;
  ground: number;
  /** direction to the light (world) and irradiance / pi */
  dirs: { dir: THREE.Vector3; i: number }[];
}

export interface PeelFrame {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  objects: readonly PeelObject[];
  /** drawn on top of the result, over the depth of every part (rotate rings, lay-on-face patches) */
  overlays: readonly THREE.Object3D[];
  lights: PeelLights;
  print: PeelPrint;
  /** display value of a reflectance of 1 is 1 / white (optimizer's white level) */
  white: number;
  fadeTo: RGB;
  fade: number;
  /** bounding sphere of everything: the depth range the peel resolves */
  bounds: THREE.Sphere;
  /** samples of one search per mean chord, where it is not the rule's own */
  perChord?: number;
}

export interface PeelStats {
  layers: number;
  triangles: number;
  width: number;
  height: number;
}

/** Float render targets are needed; without them the view stays opaque. */
export const peelSupported = (renderer: THREE.WebGLRenderer): boolean =>
  renderer.extensions.has('EXT_color_buffer_float');

const PEEL_VERTEX = /* glsl */ `
in vec2 aPeel;
out vec3 vView;
out vec3 vWorldNormal;
flat out vec2 vPeel;
void main() {
  vPeel = aPeel;
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  vView = p.xyz;
  vWorldNormal = mat3(modelMatrix) * normal;
  gl_Position = projectionMatrix * p;
}
`;

// One crossing: (depth key, part | facing | row, normal). The depth key orders by distance along the view
// axis and, within one step, by part and facing, so that touching faces are two layers in a fixed order.
const PEEL_FRAGMENT = /* glsl */ `
precision highp float;
precision highp int;
precision highp usampler2D;
uniform usampler2D uPrev;
uniform sampler2D uOpaque;
uniform sampler2D uParts;
uniform int uFirst;
uniform int uPartBase;
uniform int uRowBase;
uniform float uNear;
uniform float uRange;
uniform uint uKeys;
in vec3 vView;
in vec3 vWorldNormal;
flat in vec2 vPeel;
layout(location = 0) out uvec4 outLayer;
void main() {
  // behind an opaque surface (2^-20: a few steps of the depth, so that a face touching it still counts). Such a
  // crossing is not part of the picture, but the light can leave the part there: it is kept, marked. It comes after
  // all those in front, so it takes only layers they leave free
  bool behind = gl_FragCoord.z > texelFetch(uOpaque, ivec2(gl_FragCoord.xy), 0).x + 9.5e-7;
  int part = int(vPeel.x + 0.5) + uPartBase;
  vec4 shell = texelFetch(uParts, ivec2(part, 0), 0);
  bool flip = shell.z > 0.5;
  bool front = gl_FrontFacing != flip;
  uint key = uint(part * 2 + (front ? 1 : 0));
  float steps = floor(${DEPTH_STEPS}.0 / float(uKeys));
  float at = clamp((-vView.z - uNear) / uRange, 0.0, 1.0);
  uint depth = uint(floor(at * (steps - 1.0))) * uKeys + key + 1u;
  if (uFirst == 0) {
    uint prev = texelFetch(uPrev, ivec2(gl_FragCoord.xy), 0).x;
    if (prev == 0u || depth <= prev) discard;
  }
  gl_FragDepth = float(depth) / ${DEPTH_STEPS}.0;
  // the outward normal of a closed shell; an open shell's is the side seen, as the opaque view lights it
  float side = shell.y > 0.5 ? (flip ? -1.0 : 1.0) : (gl_FrontFacing ? 1.0 : -1.0);
  vec3 n = normalize(vWorldNormal) * side;
  // octahedral, 16 bits each
  vec2 e = n.xy / (abs(n.x) + abs(n.y) + abs(n.z));
  if (n.z < 0.0) e = (1.0 - abs(e.yx)) * vec2(e.x >= 0.0 ? 1.0 : -1.0, e.y >= 0.0 ? 1.0 : -1.0);
  uvec2 u = uvec2(clamp(e * 0.5 + 0.5, 0.0, 1.0) * 65535.0 + 0.5);
  uint row = uint(int(vPeel.y + 0.5) + uRowBase);
  outLayer = uvec4(depth, uint(part) | (front ? 512u : 0u) | (row << 10) | (behind ? ${BEHIND}u : 0u), u.x | (u.y << 16), 0u);
}
`;

const SCREEN_VERTEX = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const MIX_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uSum;
uniform sampler2D uNew;
uniform float uShare;
out vec4 outColor;
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  outColor = mix(texelFetch(uSum, px, 0), texelFetch(uNew, px, 0), uShare);
}
`;

const OUTPUT_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uImage;
uniform vec2 uSize;
out vec4 outColor;
void main() {
  vec3 c = clamp(texture(uImage, gl_FragCoord.xy / uSize).rgb, 0.0, 1.0);
  outColor = linearToOutputTexel(vec4(c, 1.0));
}
`;

interface Buffers {
  width: number;
  height: number;
  base: THREE.WebGLRenderTarget;
  layers: THREE.WebGLRenderTarget[];
  frame: THREE.WebGLRenderTarget;
  sum: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  dispose(): void;
}

function buffers(width: number, height: number, layers: number): Buffers {
  const near = {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  } as const;
  const colour = () =>
    new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
    });
  const base = new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType,
    depthTexture: new THREE.DepthTexture(width, height, THREE.FloatType),
  });
  const list = Array.from({ length: layers }, () => {
    const t = new THREE.WebGLRenderTarget(width, height, {
      ...near,
      type: THREE.UnsignedIntType,
      format: THREE.RGBAIntegerFormat,
      internalFormat: 'RGBA32UI',
      depthBuffer: true,
      stencilBuffer: false,
    });
    return t;
  });
  const frame = colour();
  const sum: Buffers['sum'] = [colour(), colour()];
  return {
    width,
    height,
    base,
    layers: list,
    frame,
    sum,
    dispose() {
      base.depthTexture?.dispose();
      for (const t of [base, ...list, frame, ...sum]) t.dispose();
    },
  };
}

function screen(fragmentShader: string, uniforms: Record<string, unknown>) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: SCREEN_VERTEX,
    fragmentShader,
    uniforms: Object.fromEntries(
      Object.entries(uniforms).map(([k, value]) => [k, { value }]),
    ),
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
  });
}

/** A data texture read with texelFetch. */
function data(
  values: Float32Array<ArrayBuffer>,
  width: number,
): THREE.DataTexture {
  const t = new THREE.DataTexture(
    values,
    width,
    values.length / (width * 4),
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  t.needsUpdate = true;
  return t;
}

/** the passes of a frame, for the warm-up */
const BASE = 0;
const LAYERS = 1;
const COMPOSE = 2;
const MIX = 3;
const OUTPUT = 4;

export function createPeel(renderer: THREE.WebGLRenderer) {
  let rest: Buffers | null = null;
  let moving: Buffers | null = null;
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const pass = (
    m: THREE.ShaderMaterial,
    to: THREE.WebGLRenderTarget | null,
  ) => {
    quad.material = m;
    renderer.setRenderTarget(to);
    renderer.render(quad, flat);
  };

  const empty = new THREE.DataTexture(
    new Uint32Array(4),
    1,
    1,
    THREE.RGBAIntegerFormat,
    THREE.UnsignedIntType,
  );
  empty.internalFormat = 'RGBA32UI';
  empty.needsUpdate = true;

  const shared = {
    uOpaque: { value: null as THREE.Texture | null },
    uPrev: { value: empty as THREE.Texture },
    uParts: { value: null as THREE.Texture | null },
    uFirst: { value: 1 },
    uNear: { value: 0 },
    uRange: { value: 1 },
    uKeys: { value: 2 },
  };
  const peelScene = new THREE.Scene();
  const meshes = new Map<THREE.BufferGeometry, THREE.Mesh>();

  const compose = (layers: number, trace: boolean) =>
    screen(composeFragment(layers, trace), {
      ...Object.fromEntries(
        Array.from({ length: layers }, (_, i) => [`uLayer${i}`, null]),
      ),
      uBase: null,
      uDepth: null,
      uTable: null,
      uParts: null,
      uMost: PEEL_LAYERS,
      uPer: TRACE_PER_CHORD,
      uUnproject: new THREE.Matrix4(),
      uViewProj: new THREE.Matrix4(),
      uCamWorld: new THREE.Matrix4(),
      uCam: new THREE.Vector3(),
      uAmbient: 1,
      uSky: 0,
      uGround: 0,
      uDir: [0, 1, 2].map(() => new THREE.Vector3(0, 0, 1)),
      uDirI: [0, 0, 0],
      uSize: new THREE.Vector2(),
      uNear: 0,
      uRange: 1,
      uKeys: 2,
      uWall: 1,
      uInfill: 0,
      uAround: 1,
      uWhite: 1,
      uFade: 0,
      uFadeTo: new THREE.Vector3(),
    });
  const composeRest = compose(PEEL_LAYERS, true);
  const composeMoving = compose(PEEL_LAYERS_MOVING, false);
  const mix = screen(MIX_FRAGMENT, { uSum: null, uNew: null, uShare: 1 });
  const output = screen(OUTPUT_FRAGMENT, {
    uImage: null,
    uSize: new THREE.Vector2(),
  });
  const depthOnly = new THREE.MeshBasicMaterial({
    colorWrite: false,
    side: THREE.DoubleSide,
  });

  // the wall tables and the parts, rebuilt when the objects hand over something else
  let table: THREE.DataTexture | null = null;
  let parts: THREE.DataTexture | null = null;
  let made: unknown[] = [];
  let bases: { part: number; row: number }[] = [];
  function textures(objects: readonly PeelObject[]) {
    const now = objects.flatMap((o) => [o.rows, o.parts]);
    if (now.length === made.length && now.every((x, i) => x === made[i]))
      return;
    made = now;
    table?.dispose();
    parts?.dispose();
    const rows: PeelObject['rows'] = [];
    const list: PeelObject['parts'] = [];
    bases = objects.map((o) => {
      const base = { part: list.length, row: rows.length };
      rows.push(...o.rows);
      list.push(...o.parts);
      return base;
    });
    // after the nodes: (mut, n) / dim, (alb, ri) / td, rd
    const w = SLAB_NODES + 3;
    const t = new Float32Array(Math.max(1, rows.length) * TABLE_ROWS * w * 4);
    rows.forEach((r, i) => {
      const y = i * TABLE_ROWS;
      const lines = [
        r.table.r,
        r.table.t,
        r.contact?.r0,
        r.contact?.a,
        r.contact?.b,
      ];
      lines.forEach((line, j) => {
        for (let k = 0; line && k < SLAB_NODES; k++)
          t.set(line.subarray(k * 3, k * 3 + 3), ((y + j) * w + k) * 4);
      });
      const at = (j: number, x: number) => ((y + j) * w + SLAB_NODES + x) * 4;
      t.set([...r.mut, r.n], at(0, 0));
      t[at(1, 0)] = r.dim ? 1 : 0;
      t.set([...r.alb, r.ri], at(0, 1));
      t.set(r.td, at(1, 1));
      t.set(r.rd, at(0, 2));
    });
    // two rows: the shell, and what opaque surfaces in it take
    const wide = Math.max(1, list.length);
    const p = new Float32Array(wide * 2 * 4);
    list.forEach((x, i) => {
      p.set(
        [x.solid ? 1 : 0, x.closed ? 1 : 0, x.flip ? 1 : 0, x.chord],
        i * 4,
      );
      p.set(x.ground ?? [0, 0, 0], (wide + i) * 4);
    });
    table = data(t, w);
    parts = data(p, wide);
  }

  function place(objects: readonly PeelObject[]) {
    for (const [geometry, mesh] of meshes)
      if (!objects.some((o) => o.geometry === geometry)) {
        peelScene.remove(mesh);
        (mesh.material as THREE.Material).dispose();
        meshes.delete(geometry);
      }
    objects.forEach((o, i) => {
      let mesh = meshes.get(o.geometry);
      if (!mesh) {
        const material = new THREE.ShaderMaterial({
          glslVersion: THREE.GLSL3,
          vertexShader: PEEL_VERTEX,
          fragmentShader: PEEL_FRAGMENT,
          side: THREE.DoubleSide,
          blending: THREE.NoBlending,
        });
        material.uniforms = {
          ...shared,
          uPartBase: { value: 0 },
          uRowBase: { value: 0 },
        };
        mesh = new THREE.Mesh(o.geometry, material);
        mesh.matrixAutoUpdate = false;
        mesh.matrixWorldAutoUpdate = false;
        meshes.set(o.geometry, mesh);
        peelScene.add(mesh);
      }
      mesh.matrixWorld.copy(o.mesh.matrixWorld);
      const u = (mesh.material as THREE.ShaderMaterial).uniforms;
      u.uPartBase.value = bases[i].part;
      u.uRowBase.value = bases[i].row;
    });
  }

  // First use: nothing is peeled before every program is linked and has drawn once. Linking is waited for with
  // compileAsync (KHR_parallel_shader_compile; without the extension it says ready at once and the first use
  // blocks). Some drivers compile again at the first draw: each pass therefore draws once into a tiny target, and
  // a fence says when the GPU is through it, so that no later call has to wait for it.
  let compiled = false;
  let waiting = false;
  /** a lost context or a disposed peel forgets the answer still on its way */
  let round = 0;
  /** the targets of the warm-up draws */
  let tiny: Buffers | null = null;

  function link(f: PeelFrame) {
    textures(f.objects);
    place(f.objects);
    const screens = new THREE.Scene();
    for (const m of [composeRest, composeMoving, mix])
      screens.add(new THREE.Mesh(quad.geometry, m));
    // a program differs between a render target (linear) and the canvas: compile each for where it draws
    const target = new THREE.WebGLRenderTarget(1, 1);
    renderer.setRenderTarget(target);
    const linked = [
      renderer.compileAsync(screens, flat),
      renderer.compileAsync(peelScene, f.camera),
      renderer.compileAsync(f.scene, f.camera),
    ];
    renderer.setRenderTarget(null);
    target.dispose();
    linked.push(
      renderer.compileAsync(new THREE.Mesh(quad.geometry, output), flat),
    );
    return Promise.all(linked);
  }

  /** Resolves once the GPU has done what it was given, asked between tasks without waiting. */
  function drawn() {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    return new Promise<void>((done) => {
      const look = () => {
        if (
          sync &&
          !gl.isContextLost() &&
          gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED
        )
          return void setTimeout(look, 10);
        gl.deleteSync(sync);
        done();
      };
      setTimeout(look, 0);
    });
  }

  /** false once this round is over or there is nothing left to peel */
  async function warmUp(frame: () => PeelFrame | null, asked: number) {
    const first = frame();
    if (!first) return false;
    await link(first);
    const passes = [
      { moving: false, warm: BASE },
      { moving: false, warm: LAYERS },
      { moving: false, warm: COMPOSE },
      { moving: true, warm: COMPOSE },
      { moving: false, warm: MIX },
      { moving: false, warm: OUTPUT },
    ];
    for (const p of passes) {
      const f = asked === round && frame();
      if (!f) return false;
      draw(f, { ...p, sample: 0 });
      await drawn();
    }
    return asked === round;
  }

  /** May a frame be peeled now? If not, `done` is called once it may. */
  function ready(frame: () => PeelFrame | null, done: () => void) {
    if (compiled || waiting) return compiled;
    waiting = true;
    const asked = round;
    void warmUp(frame, asked).then((warm) => {
      if (asked !== round) return;
      waiting = false;
      compiled = warm;
      tiny?.dispose();
      tiny = null;
      done();
    });
    return false;
  }

  /** the programs are gone (lost context): ask again */
  function forget() {
    round++;
    compiled = waiting = false;
    tiny?.dispose();
    tiny = null;
  }

  const size = new THREE.Vector2();
  const clear = new THREE.Color();
  const forward = new THREE.Vector3();
  const to = new THREE.Vector3();

  /**
   * One frame to the canvas. Moving: half resolution, fewer layers. At rest, `sample` 0 to 3 in turn: each adds a
   * jittered frame to the average shown.
   */
  function draw(
    f: PeelFrame,
    quality: {
      moving: boolean;
      sample: number;
      trace?: boolean;
      /** warm-up: draw this pass only, small and off the canvas */
      warm?: number;
    },
  ): PeelStats {
    const warm = quality.warm !== undefined;
    const run = (which: number, work: () => void) => {
      if (!warm || quality.warm === which) work();
    };
    renderer.getDrawingBufferSize(size);
    const scale = quality.moving ? 0.5 : 1;
    // not a power of two, as a canvas seldom is: a driver may compile another variant for one
    const width = warm ? 3 : Math.max(1, Math.floor(size.x * scale));
    const height = warm ? 3 : Math.max(1, Math.floor(size.y * scale));
    const layers = quality.moving ? PEEL_LAYERS_MOVING : PEEL_LAYERS;
    let b = warm ? tiny : quality.moving ? moving : rest;
    if (
      !b ||
      b.width !== width ||
      b.height !== height ||
      (warm && b.layers.length < layers)
    ) {
      b?.dispose();
      b = buffers(width, height, warm ? PEEL_LAYERS : layers);
      if (warm) tiny = b;
      else if (quality.moving) moving = b;
      else rest = b;
    }
    textures(f.objects);
    place(f.objects);

    const camera = f.camera;
    const view = camera.view;
    const at = view && { x: view.offsetX, y: view.offsetY };
    if (view && at && !quality.moving) {
      const [jx, jy] = JITTER[quality.sample];
      view.offsetX = at.x + (jx * view.width) / width;
      view.offsetY = at.y + (jy * view.height) / height;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
    camera.getWorldDirection(forward);
    const mid = to.copy(f.bounds.center).sub(camera.position).dot(forward);
    // the floor and plate reach past the parts; only the parts are peeled
    const near = Math.max(camera.near, mid - f.bounds.radius);
    const range = Math.max(1e-3, mid + f.bounds.radius - near);
    const count = f.objects.reduce((n, o) => n + o.parts.length, 0);

    for (const o of f.objects) if (o.stand) o.stand.visible = false;
    renderer.getClearColor(clear);
    const alpha = renderer.getClearAlpha();
    const seen = f.overlays.map((o) => o.visible);
    for (const o of f.overlays) o.visible = false;
    run(BASE, () => {
      renderer.setRenderTarget(b.base);
      surfaceAlpha.value = PRINTED_ALPHA;
      renderer.render(f.scene, camera);
      surfaceAlpha.value = 1;
    });

    shared.uNear.value = near;
    shared.uRange.value = range;
    shared.uKeys.value = Math.max(2, count * 2);
    shared.uParts.value = parts;
    shared.uOpaque.value = b.base.depthTexture;
    renderer.setClearColor(0x000000, 0);
    run(LAYERS, () => {
      for (let i = 0; i < layers; i++) {
        shared.uFirst.value = i ? 0 : 1;
        shared.uPrev.value = i ? b.layers[i - 1].texture : empty;
        renderer.setRenderTarget(b.layers[i]);
        renderer.render(peelScene, camera);
      }
    });
    renderer.setClearColor(clear, alpha);
    shared.uPrev.value = empty;
    shared.uOpaque.value = null;

    // traced while moving: the rest's program with the upper layers empty, so that one traced program is compiled
    const m = !quality.moving || quality.trace ? composeRest : composeMoving;
    const u = m.uniforms;
    const bound = m === composeRest ? PEEL_LAYERS : PEEL_LAYERS_MOVING;
    for (let i = 0; i < bound; i++)
      u[`uLayer${i}`].value = i < layers ? b.layers[i].texture : empty;
    u.uMost.value = layers;
    u.uPer.value = f.perChord ?? TRACE_PER_CHORD;
    u.uBase.value = b.base.texture;
    u.uDepth.value = b.base.depthTexture;
    u.uViewProj.value.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );
    u.uCamWorld.value.copy(camera.matrixWorld);
    u.uCam.value.setFromMatrixPosition(camera.matrixWorld);
    u.uAmbient.value = f.lights.ambient;
    u.uSky.value = f.lights.sky;
    u.uGround.value = f.lights.ground;
    for (let i = 0; i < 3; i++) {
      const d = f.lights.dirs[i];
      u.uDirI.value[i] = d?.i ?? 0;
      if (d) u.uDir.value[i].copy(d.dir);
    }
    u.uTable.value = table;
    u.uParts.value = parts;
    u.uUnproject.value.copy(camera.projectionMatrixInverse);
    u.uSize.value.set(width, height);
    u.uNear.value = near;
    u.uRange.value = range;
    u.uKeys.value = shared.uKeys.value;
    u.uWall.value = f.print.wall;
    u.uInfill.value = f.print.infill;
    u.uWhite.value = f.white;
    // the lights averaged over all directions: around a part that stands free
    u.uAround.value =
      f.lights.ambient +
      (f.lights.sky + f.lights.ground) / 2 +
      f.lights.dirs.reduce((sum, d) => sum + d.i / 4, 0);
    u.uFade.value = f.fade;
    u.uFadeTo.value.set(...f.fadeTo);
    run(COMPOSE, () => pass(m, b.frame));

    if (view && at && !quality.moving) {
      view.offsetX = at.x;
      view.offsetY = at.y;
      camera.updateProjectionMatrix();
    }
    let image = b.frame;
    if (!quality.moving) {
      const [from, into] =
        quality.sample % 2 ? [b.sum[0], b.sum[1]] : [b.sum[1], b.sum[0]];
      mix.uniforms.uSum.value = from.texture;
      mix.uniforms.uNew.value = b.frame.texture;
      mix.uniforms.uShare.value = 1 / (quality.sample + 1);
      run(MIX, () => pass(mix, into));
      image = into;
    }
    image.texture.magFilter = THREE.LinearFilter;
    output.uniforms.uImage.value = image.texture;
    output.uniforms.uSize.value.copy(size);
    // the canvas has its own program; in the warm-up the scene is drawn over it again before anyone sees it
    run(OUTPUT, () => pass(output, null));

    f.overlays.forEach((o, i) => (o.visible = seen[i]));
    const shown = warm ? [] : f.overlays.filter((o) => o.visible);
    if (shown.length) {
      const auto = renderer.autoClear;
      renderer.autoClear = false;
      renderer.clearDepth();
      // the depth of every part, so that the overlays are hidden where the opaque view hides them
      for (const o of f.overlays) o.visible = false;
      for (const s of [f.scene, peelScene]) {
        s.overrideMaterial = depthOnly;
        renderer.render(s, camera);
        s.overrideMaterial = null;
      }
      f.overlays.forEach((o, i) => (o.visible = seen[i]));
      for (const o of shown) renderer.render(o, camera);
      renderer.autoClear = auto;
    }
    for (const o of f.objects) if (o.stand) o.stand.visible = true;
    if (quality.warm === OUTPUT) renderer.render(f.scene, camera);
    if (warm) renderer.setRenderTarget(null);
    return {
      layers,
      triangles: f.objects.reduce(
        (n, o) => n + (o.geometry.index?.count ?? 0) / 3,
        0,
      ),
      width,
      height,
    };
  }

  return {
    ready,
    forget,
    draw,
    samples: JITTER.length,
    dispose() {
      forget();
      rest?.dispose();
      moving?.dispose();
      rest = moving = null;
      place([]);
      table?.dispose();
      parts?.dispose();
      table = parts = null;
      made = [];
      for (const m of [composeRest, composeMoving, mix, output, depthOnly])
        m.dispose();
      quad.geometry.dispose();
      empty.dispose();
    },
  };
}
export type Peel = ReturnType<typeof createPeel>;
