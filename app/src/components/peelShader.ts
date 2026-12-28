// The one pass that composes each pixel's crossings (viewerPeel.ts peels them). `composeRay` is the whole rule and
// lib/peelCompose.ts is the same in TypeScript (e2e/peel.spec.ts compares them on the GPU): a new rule replaces these
// two and nothing else.
import {
  SLAB_NODES,
  SLAB_RATIO,
  SLAB_T1,
} from '../lib/lightmodel/v2/slabNodes';

/** Layers peeled: with the view at rest, and while it moves (at half resolution). */
export const PEEL_LAYERS = 8;
export const PEEL_LAYERS_MOVING = 4;
/** bits of the second channel of a layer: part, facing, recipe row, cosine, shade */
export const PEEL_MAX_PARTS = 512;
export const PEEL_MAX_ROWS = 256;
/** steps of the depth a peel compares: the integers a float depth buffer holds exactly */
export const DEPTH_STEPS = 2 ** 24;

/**
 * What a rule has per crossing i < count, front to back: dist (along the ray, mm), far (distance of its partner, the
 * other side of the same shell, or -1), part, row, front, cosine, shade, solid, closed. What lies behind the pixel:
 * the opaque picture's colour and its distance (the far plane where there is nothing). Not given: anything about a
 * shell away from this ray (its width, what lights its sides); that would take data per shell in uParts (free per
 * pixel) or more passes (not free).
 */
const COMPOSE_RAY = /* glsl */ `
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
  return far[i] < 0.0 ? slant : min(slant, abs(far[i] - dist[i]) * 0.5);
}

vec3 look(int y, float mm) {
  float x = mm <= ${SLAB_T1} ? max(mm, 0.0) / ${SLAB_T1} : 1.0 + log(mm / ${SLAB_T1}) / log(${SLAB_RATIO});
  x = min(x, ${SLAB_NODES - 1}.0);
  int k = min(int(x), ${SLAB_NODES - 2});
  return mix(texelFetch(uTable, ivec2(k, y), 0).rgb, texelFetch(uTable, ivec2(k + 1, y), 0).rgb, x - float(k));
}

vec3 composeRay(vec3 behind, float behindDist) {
  vec3 color = vec3(0.0);
  vec3 through = vec3(1.0);
  for (int i = 0; i < count; i++) {
    bool slab = solid[i] && far[i] >= 0.0;
    if (!(slab && !front[i])) {
      float mm = slab ? far[i] - dist[i] : wallPath(i);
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
  return color + through * behind;
}
`;

export const composeFragment = (layers: number) =>
  /* glsl */ `
precision highp float;
precision highp int;
precision highp usampler2D;
uniform usampler2D uLayer0, uLayer1, uLayer2, uLayer3${layers > 4 ? ', uLayer4, uLayer5, uLayer6, uLayer7' : ''};
uniform sampler2D uBase;
uniform sampler2D uDepth;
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
float far[N];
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
${COMPOSE_RAY}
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
  for (int i = 0; i < count; i++) {
    int k = partner(i);
    far[i] = k < 0 ? -1.0 : dist[k];
  }
  vec4 b = uUnproject * vec4(gl_FragCoord.xy / uSize * 2.0 - 1.0, texelFetch(uDepth, px, 0).x * 2.0 - 1.0, 1.0);
  outColor = vec4(composeRay(base, length(b.xyz / b.w)), 1.0);
}
`;
