// Depth peeling of the see-through parts (project/research/transparent-preview-2026-12.md): the opaque scene is drawn
// first, then the see-through triangles layer by layer front to back, and one pass composes each pixel's crossings
// with the wall tables (lib/peelCompose.ts is the same rule in TypeScript). Method as in the depth peeling demo of
// gkjohnson (MIT, https://github.com/gkjohnson/three-depthpeeling-demo); no code taken from it.
import * as THREE from 'three';
import type { RGB } from '../lib/color';
import {
  SLAB_NODES,
  SLAB_RATIO,
  SLAB_T1,
} from '../lib/lightmodel/v2/slabTable';
import type { PeelPart, PeelPrint, PeelRow } from '../lib/peelCompose';

/** Layers peeled: with the view at rest, and while it moves (at half resolution). */
export const PEEL_LAYERS = 8;
export const PEEL_LAYERS_MOVING = 4;
/** Jittered frames averaged at rest: the four positions of the usual 4x multisampling, which the opaque view has. */
const JITTER: readonly (readonly [number, number])[] = [
  [-0.125, -0.375],
  [0.375, -0.125],
  [-0.375, 0.125],
  [0.125, 0.375],
];
/** bits of the second channel of a layer: part, facing, recipe row, cosine, shade */
export const PEEL_MAX_PARTS = 512;
export const PEEL_MAX_ROWS = 256;
/** steps of the depth a peel compares: the integers a float depth buffer holds exactly */
const DEPTH_STEPS = 2 ** 24;

/** What an object hands over: its see-through triangles and what they are made of. */
export interface PeelObject {
  /** position, normal and aPeel (part, row) per corner; the index lists the see-through, not hidden triangles */
  geometry: THREE.BufferGeometry;
  /** the object's mesh: the peeled mesh lies where it lies */
  mesh: THREE.Mesh;
  rows: (PeelRow & { dim: boolean })[];
  /** `flip`: the shell is wound inwards */
  parts: (PeelPart & { flip: boolean })[];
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
out vec3 vNormal;
out vec3 vWorldNormal;
flat out vec2 vPeel;
void main() {
  vPeel = aPeel;
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  vView = p.xyz;
  vNormal = normalMatrix * normal;
  vWorldNormal = mat3(modelMatrix) * normal;
  gl_Position = projectionMatrix * p;
}
`;

// One crossing: (depth key, part | facing | row | cosine | shade). The depth key orders by distance along the view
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
uniform float uAmbient;
uniform float uSky;
uniform float uGround;
uniform vec3 uDir[3];
uniform float uDirI[3];
in vec3 vView;
in vec3 vNormal;
in vec3 vWorldNormal;
flat in vec2 vPeel;
layout(location = 0) out uvec4 outLayer;
void main() {
  // behind an opaque surface (2^-20: a few steps of the depth, so that a face touching it still counts)
  if (gl_FragCoord.z > texelFetch(uOpaque, ivec2(gl_FragCoord.xy), 0).x + 9.5e-7) discard;
  int part = int(vPeel.x + 0.5) + uPartBase;
  bool flip = texelFetch(uParts, ivec2(part, 0), 0).z > 0.5;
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
  float c = abs(dot(normalize(vNormal), normalize(vView)));
  // double sided, as the opaque view: the normal of the side seen
  vec3 n = normalize(vWorldNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  float light = uAmbient + mix(uGround, uSky, 0.5 * n.z + 0.5);
  for (int i = 0; i < 3; i++) light += uDirI[i] * max(0.0, dot(n, uDir[i]));
  uint row = uint(int(vPeel.y + 0.5) + uRowBase);
  outLayer = uvec4(
    depth,
    uint(part) | (front ? 512u : 0u) | (row << 10) |
      (uint(c * 127.0 + 0.5) << 18) | (uint(clamp(light, 0.0, 127.0 / 64.0) * 64.0 + 0.5) << 25),
    0u,
    0u
  );
}
`;

const SCREEN_VERTEX = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const composeFragment = (layers: number) => /* glsl */ `
precision highp float;
precision highp int;
precision highp usampler2D;
uniform usampler2D uLayer0, uLayer1, uLayer2, uLayer3${layers > 4 ? ', uLayer4, uLayer5, uLayer6, uLayer7' : ''};
uniform sampler2D uBase;
uniform sampler2D uTable;
uniform sampler2D uParts;
uniform mat4 uUnproject;
uniform vec2 uSize;
uniform float uNear;
uniform float uRange;
uniform uint uKeys;
uniform float uWall;
uniform float uInfill;
uniform float uWhite;
uniform float uFade;
uniform vec3 uFadeTo;
out vec4 outColor;
const int N = ${layers};
float dist[N];
int part[N];
int row[N];
bool front[N];
float cosine[N];
float shade[N];
bool solid[N];
bool closed[N];
int count = 0;

void take(int i, uvec4 v) {
  if (v.x == 0u || count != i) return;
  float steps = floor(${DEPTH_STEPS}.0 / float(uKeys));
  dist[i] = float((v.x - 1u) / uKeys) / (steps - 1.0) * uRange + uNear;
  part[i] = int(v.y & 511u);
  front[i] = (v.y & 512u) != 0u;
  row[i] = int((v.y >> 10) & 255u);
  cosine[i] = float((v.y >> 18) & 127u) / 127.0;
  shade[i] = float(v.y >> 25) / 64.0;
  vec4 p = texelFetch(uParts, ivec2(part[i], 0), 0);
  solid[i] = p.x > 0.5;
  closed[i] = p.y > 0.5;
  count = i + 1;
}

int partner(int i) {
  if (!closed[i]) return -1;
  if (front[i]) {
    for (int k = i + 1; k < count; k++) if (part[k] == part[i] && !front[k]) return k;
  } else {
    for (int k = i - 1; k >= 0; k--) if (part[k] == part[i] && front[k]) return k;
  }
  return -1;
}

float wallPath(int i) {
  float n = texelFetch(uTable, ivec2(${SLAB_NODES}, row[i] * 2), 0).a;
  float ct = n > 1.0 ? sqrt(1.0 - (1.0 - cosine[i] * cosine[i]) / (n * n)) : cosine[i];
  float slant = uWall / max(ct, 1e-3);
  int k = partner(i);
  return k < 0 ? slant : min(slant, abs(dist[k] - dist[i]) * 0.5);
}

vec3 look(int y, float mm) {
  float x = mm <= ${SLAB_T1} ? max(mm, 0.0) / ${SLAB_T1} : 1.0 + log(mm / ${SLAB_T1}) / log(${SLAB_RATIO});
  x = min(x, ${SLAB_NODES - 1}.0);
  int k = min(int(x), ${SLAB_NODES - 2});
  return mix(texelFetch(uTable, ivec2(k, y), 0).rgb, texelFetch(uTable, ivec2(k + 1, y), 0).rgb, x - float(k));
}

void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  take(0, texelFetch(uLayer0, px, 0));
  take(1, texelFetch(uLayer1, px, 0));
  take(2, texelFetch(uLayer2, px, 0));
  take(3, texelFetch(uLayer3, px, 0));
${
  layers > 4
    ? `  take(4, texelFetch(uLayer4, px, 0));
  take(5, texelFetch(uLayer5, px, 0));
  take(6, texelFetch(uLayer6, px, 0));
  take(7, texelFetch(uLayer7, px, 0));`
    : ''
}
  vec3 base = texelFetch(uBase, px, 0).rgb;
  if (count == 0) {
    outColor = vec4(base, 1.0);
    return;
  }
  // view-axis depth to distance along this pixel's ray
  vec4 v = uUnproject * vec4(gl_FragCoord.xy / uSize * 2.0 - 1.0, 1.0, 1.0);
  float stretch = length(v.xyz) / -v.z;
  // faces that touch can fall on two sides of a depth step: put them back in the order of their keys
  for (int i = 0; i + 1 < count; i++) {
    int a = part[i] * 2 + int(front[i]);
    int b = part[i + 1] * 2 + int(front[i + 1]);
    if (dist[i + 1] - dist[i] <= dist[i] * 4e-6 + uRange * float(uKeys) / ${DEPTH_STEPS}.0 && b < a) {
      float f = dist[i]; dist[i] = dist[i + 1]; dist[i + 1] = f;
      int q = part[i]; part[i] = part[i + 1]; part[i + 1] = q;
      q = row[i]; row[i] = row[i + 1]; row[i + 1] = q;
      bool w = front[i]; front[i] = front[i + 1]; front[i + 1] = w;
      w = solid[i]; solid[i] = solid[i + 1]; solid[i + 1] = w;
      w = closed[i]; closed[i] = closed[i + 1]; closed[i + 1] = w;
      f = cosine[i]; cosine[i] = cosine[i + 1]; cosine[i + 1] = f;
      f = shade[i]; shade[i] = shade[i + 1]; shade[i + 1] = f;
    }
  }
  for (int i = 0; i < count; i++) dist[i] *= stretch;
  vec3 color = vec3(0.0);
  vec3 through = vec3(1.0);
  for (int i = 0; i < count; i++) {
    int k = partner(i);
    if (!(solid[i] && k >= 0 && !front[i])) {
      float mm = solid[i] && k >= 0 ? dist[k] - dist[i] : wallPath(i);
      vec3 r = min(look(row[i] * 2, mm) / uWhite, vec3(1.0)) * shade[i];
      vec3 t = look(row[i] * 2 + 1, mm);
      // a highlighted row's others fade as the opaque regions do (equal to them where nothing passes)
      if (texelFetch(uTable, ivec2(${SLAB_NODES}, row[i] * 2 + 1), 0).r > 0.5) {
        r = mix(r, uFadeTo, uFade);
        t *= 1.0 - uFade;
      }
      color += through * r;
      through *= t;
    }
    if (i + 1 >= count) break;
    for (int j = i; j >= 0; j--) {
      if (!front[j]) continue;
      int e = partner(j);
      if (e <= i) continue;
      if (!solid[j]) {
        float from = max(dist[i], dist[j] + wallPath(j));
        float to = min(dist[i + 1], dist[e] - wallPath(e));
        if (to > from)
          through *= exp(-texelFetch(uTable, ivec2(${SLAB_NODES}, row[j] * 2), 0).rgb * (to - from) * uInfill);
      }
      break;
    }
  }
  outColor = vec4(color + through * base, 1.0);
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
      format: THREE.RGIntegerFormat,
      internalFormat: 'RG32UI',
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

export function createPeel(renderer: THREE.WebGLRenderer) {
  let rest: Buffers | null = null;
  let moving: Buffers | null = null;
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const pass = (m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) => {
    quad.material = m;
    renderer.setRenderTarget(to);
    renderer.render(quad, flat);
  };

  const empty = new THREE.DataTexture(
    new Uint32Array(2),
    1,
    1,
    THREE.RGIntegerFormat,
    THREE.UnsignedIntType,
  );
  empty.internalFormat = 'RG32UI';
  empty.needsUpdate = true;

  const shared = {
    uOpaque: { value: null as THREE.Texture | null },
    uPrev: { value: empty as THREE.Texture },
    uParts: { value: null as THREE.Texture | null },
    uFirst: { value: 1 },
    uNear: { value: 0 },
    uRange: { value: 1 },
    uKeys: { value: 2 },
    uAmbient: { value: 1 },
    uSky: { value: 0 },
    uGround: { value: 0 },
    uDir: { value: [0, 1, 2].map(() => new THREE.Vector3(0, 0, 1)) },
    uDirI: { value: [0, 0, 0] },
  };
  const peelScene = new THREE.Scene();
  const meshes = new Map<THREE.BufferGeometry, THREE.Mesh>();

  const compose = (layers: number) =>
    screen(composeFragment(layers), {
      ...Object.fromEntries(
        Array.from({ length: layers }, (_, i) => [`uLayer${i}`, null]),
      ),
      uBase: null,
      uTable: null,
      uParts: null,
      uUnproject: new THREE.Matrix4(),
      uSize: new THREE.Vector2(),
      uNear: 0,
      uRange: 1,
      uKeys: 2,
      uWall: 1,
      uInfill: 0,
      uWhite: 1,
      uFade: 0,
      uFadeTo: new THREE.Vector3(),
    });
  const composeRest = compose(PEEL_LAYERS);
  const composeMoving = compose(PEEL_LAYERS_MOVING);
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
    if (now.length === made.length && now.every((x, i) => x === made[i])) return;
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
    const w = SLAB_NODES + 1;
    const t = new Float32Array(Math.max(1, rows.length) * 2 * w * 4);
    rows.forEach((r, i) => {
      for (let k = 0; k < SLAB_NODES; k++) {
        t.set(r.table.r.subarray(k * 3, k * 3 + 3), (2 * i * w + k) * 4);
        t.set(r.table.t.subarray(k * 3, k * 3 + 3), ((2 * i + 1) * w + k) * 4);
      }
      t.set([...r.mua, r.n], (2 * i * w + SLAB_NODES) * 4);
      t[((2 * i + 1) * w + SLAB_NODES) * 4] = r.dim ? 1 : 0;
    });
    const p = new Float32Array(Math.max(1, list.length) * 4);
    list.forEach((x, i) =>
      p.set([x.solid ? 1 : 0, x.closed ? 1 : 0, x.flip ? 1 : 0, 0], i * 4),
    );
    table = data(t, w);
    parts = data(p, p.length / 4);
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
    quality: { moving: boolean; sample: number },
  ): PeelStats {
    renderer.getDrawingBufferSize(size);
    const scale = quality.moving ? 0.5 : 1;
    const width = Math.max(1, Math.floor(size.x * scale));
    const height = Math.max(1, Math.floor(size.y * scale));
    const layers = quality.moving ? PEEL_LAYERS_MOVING : PEEL_LAYERS;
    let b = quality.moving ? moving : rest;
    if (!b || b.width !== width || b.height !== height) {
      b?.dispose();
      b = buffers(width, height, layers);
      if (quality.moving) moving = b;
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

    renderer.getClearColor(clear);
    const alpha = renderer.getClearAlpha();
    const seen = f.overlays.map((o) => o.visible);
    for (const o of f.overlays) o.visible = false;
    renderer.setRenderTarget(b.base);
    renderer.render(f.scene, camera);

    shared.uNear.value = near;
    shared.uRange.value = range;
    shared.uKeys.value = Math.max(2, count * 2);
    shared.uParts.value = parts;
    shared.uOpaque.value = b.base.depthTexture;
    shared.uAmbient.value = f.lights.ambient;
    shared.uSky.value = f.lights.sky;
    shared.uGround.value = f.lights.ground;
    for (let i = 0; i < 3; i++) {
      const d = f.lights.dirs[i];
      shared.uDirI.value[i] = d?.i ?? 0;
      if (d) shared.uDir.value[i].copy(d.dir);
    }
    renderer.setClearColor(0x000000, 0);
    for (let i = 0; i < layers; i++) {
      shared.uFirst.value = i ? 0 : 1;
      shared.uPrev.value = i ? b.layers[i - 1].texture : empty;
      renderer.setRenderTarget(b.layers[i]);
      renderer.render(peelScene, camera);
    }
    renderer.setClearColor(clear, alpha);
    shared.uPrev.value = empty;
    shared.uOpaque.value = null;

    const m = quality.moving ? composeMoving : composeRest;
    const u = m.uniforms;
    b.layers.forEach((l, i) => (u[`uLayer${i}`].value = l.texture));
    u.uBase.value = b.base.texture;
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
    u.uFade.value = f.fade;
    u.uFadeTo.value.set(...f.fadeTo);
    pass(m, b.frame);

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
      pass(mix, into);
      image = into;
    }
    image.texture.magFilter = THREE.LinearFilter;
    output.uniforms.uImage.value = image.texture;
    output.uniforms.uSize.value.copy(size);
    pass(output, null);

    f.overlays.forEach((o, i) => (o.visible = seen[i]));
    const shown = f.overlays.filter((o) => o.visible);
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
    draw,
    samples: JITTER.length,
    dispose() {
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
