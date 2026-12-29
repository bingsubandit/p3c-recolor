// The one pass that composes each pixel's crossings (viewerPeel.ts peels them). `composeLit` here is the whole rule
// and lib/peelLight.ts is the same in TypeScript (e2e/peel.spec.ts compares them on the GPU): a new rule replaces
// these two and nothing else.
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
 * What the rule has per crossing i < count, front to back: dist (along the ray, mm), part, row, front, cosine, light
 * (on the face, from outside its shell), solid, closed; per shell its mean chord, and uAround, the mean light around a
 * free part. Not given: anything about a shell away from this ray (its width, what lights its sides); that would take
 * data per shell in uParts (free per pixel) or more passes (not free). The rule is composeLit of lib/peelLight.ts
 * step for step; only the guard for n <= 1 and the bounds of loops are the shader's own.
 */
const COMPOSE = /* glsl */ `
vec4 nodes(int y, int x) {
  return texelFetch(uTable, ivec2(${SLAB_NODES} + x, y), 0);
}

vec3 look(int y, float mm) {
  float x = mm <= ${SLAB_T1} ? max(mm, 0.0) / ${SLAB_T1} : 1.0 + log(mm / ${SLAB_T1}) / log(${SLAB_RATIO});
  x = min(x, ${SLAB_NODES - 1}.0);
  int k = min(int(x), ${SLAB_NODES - 2});
  return mix(texelFetch(uTable, ivec2(k, y), 0).rgb, texelFetch(uTable, ivec2(k + 1, y), 0).rgb, x - float(k));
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

float insideCos(float c, float n) {
  return n > 1.0 ? sqrt(1.0 - (1.0 - c * c) / (n * n)) : c;
}

float fresnelAir(float n, float c) {
  if (n <= 1.0) return 0.0;
  float ci = clamp(c, 0.0, 1.0);
  float s = sqrt(1.0 - ci * ci) / n;
  float ct = sqrt(1.0 - s * s);
  float a = (ci - n * ct) / (ci + n * ct);
  float b = (n * ci - ct) / (n * ci + ct);
  return 0.5 * (a * a + b * b);
}

bool hollow(int p) {
  return p >= 0 && texelFetch(uParts, ivec2(p, 0), 0).x < 0.5;
}

// light in the hollow of part p, filled with row r: what the walls let in, kept by them, dimmed by the infill;
// times the same for the hollow it stands in, and so on out
vec3 lit(int p, int r) {
  vec3 f = vec3(1.0);
  for (int depth = 0; depth < N; depth++) {
    float chord = texelFetch(uParts, ivec2(p, 0), 0).w;
    vec3 q = exp(-nodes(r * 2, 0).rgb * (1.0 - nodes(r * 2, 1).rgb) * uInfill * chord);
    f *= q * nodes(r * 2 + 1, 1).rgb / (1.0 - q * nodes(r * 2, 2).rgb);
    int k = 0;
    while (k < count && part[k] != p) k++;
    if (k == count) break;
    int o = front[k] ? before[k] : after[k];
    if (!hollow(o)) break;
    r = front[k] ? beforeRow[k] : afterRow[k];
    p = o;
  }
  return uAround * f;
}

// share of light set free inside a body that leaves it
vec3 escape(vec3 mua, float chord, float ri) {
  return (1.0 - ri) / (1.0 - ri + mua * chord);
}

// unscattered light of a wall between the faces f1 and f2: d straight through, s back from the far face
void direct(vec3 mut, float mm, float f1, float f2, out vec3 d, out vec3 s) {
  vec3 q = exp(-mut * mm);
  vec3 e = (1.0 - f1) / (1.0 - f1 * f2 * q * q);
  d = e * (1.0 - f2) * q;
  s = e * (1.0 - f1) * f2 * q * q;
}

// what one wall gives of the light on its front and back
void shares(int r, float mm, float f1, float f2, out vec3 back, out vec3 on, out vec3 d) {
  vec4 m = nodes(r * 2, 0);
  float f0 = fresnelAir(m.a, 1.0);
  float enter = (1.0 - f1) / (1.0 - f0);
  vec3 d0, s0, s;
  direct(m.rgb, mm, f0, f0, d0, s0);
  direct(m.rgb, mm, f1, f2, d, s);
  back = s + enter * max(vec3(0.0), look(r * 2, mm) - s0);
  on = enter * max(vec3(0.0), look(r * 2 + 1, mm) - d0);
}

vec3 composeLit(vec3 behind) {
  vec3 color = vec3(0.0);
  vec3 through = vec3(1.0);
  for (int i = 0; i < count; i++) {
    int p = part[i];
    int r = row[i];
    int next = i + 1 < count ? i + 1 : -1;
    bool within = hollow(front[i] ? before[i] : after[i]);
    vec3 outerLight = within
      ? lit(front[i] ? before[i] : after[i], front[i] ? beforeRow[i] : afterRow[i])
      : vec3(light[i]);
    float n = nodes(r * 2, 0).a;
    float f1 = fresnelAir(n, cosine[i]);
    float gloss = i > 0 ? f1 : 0.0;
    vec3 source = vec3(0.0);
    vec3 pass = vec3(1.0);
    bool drawn = false;
    if (solid[i] && closed[i]) {
      if (front[i] && next >= 0) {
        // up to the next surface: its own exit, or the part that replaces it
        bool own = part[next] == p;
        float mm = dist[next] - dist[i];
        float f2 = own ? fresnelAir(n, cosine[next]) : 0.0;
        vec3 back = own && hollow(after[next]) ? lit(after[next], afterRow[next]) : vec3(light[next]);
        vec3 mean = within ? outerLight : vec3(uAround);
        vec3 sr, st;
        shares(r, mm, f1, f2, sr, st, pass);
        vec3 mut = nodes(r * 2, 0).rgb;
        vec4 a = nodes(r * 2, 1);
        vec3 mua = mut * (1.0 - a.rgb);
        vec3 q = exp(-mut * mm);
        vec3 kept = (1.0 - f1) * (a.rgb * (1.0 - q) + q * f2);
        float chord = texelFetch(uParts, ivec2(p, 0), 0).w;
        vec3 sides = kept * (escape(mua, chord, a.a) - escape(mua, 2.0 * mm, a.a));
        source = max(vec3(0.0), gloss * outerLight + sr * outerLight + st * back + sides * mean);
        drawn = true;
      }
    } else {
      float slant = uWall / max(insideCos(cosine[i], n), 1e-3);
      int mate = partner(i);
      float mm = mate >= 0 ? min(slant, abs(dist[mate] - dist[i]) * 0.5) : slant;
      vec3 inner = closed[i] ? lit(p, home[i]) : outerLight;
      vec3 ef = front[i] ? outerLight : inner;
      vec3 eb = front[i] ? inner : outerLight;
      vec3 sr, st;
      shares(r, mm, f1, f1, sr, st, pass);
      source = (gloss + sr) * ef + st * eb;
      drawn = true;
    }
    if (drawn) {
      source /= uWhite;
      // a highlighted row's others fade as the opaque regions do
      if (nodes(r * 2 + 1, 0).r > 0.5) {
        source = mix(source, uFadeTo, uFade);
        pass *= 1.0 - uFade;
      }
      color += through * source;
      through *= pass;
    }
    // the infill up to the next surface scatters the light of its hollow
    if (next >= 0 && hollow(after[i])) {
      int h = after[i];
      int hr = afterRow[i];
      vec4 hm = nodes(hr * 2, 0);
      float walls = 0.0;
      if (p == h) walls += uWall / max(insideCos(cosine[i], hm.a), 1e-3);
      if (part[next] == h) walls += uWall / max(insideCos(cosine[next], hm.a), 1e-3);
      vec3 q = exp(-hm.rgb * max(0.0, dist[next] - dist[i] - walls) * uInfill);
      color += through * nodes(hr * 2, 1).rgb * (1.0 - q) * lit(h, hr) / uWhite;
      through *= q;
    }
  }
  return color + through * behind;
}

// The part whose material fills a point is the highest of the open ones (a later part replaces an earlier one).
// Notes each crossing's surroundings, then drops those inside a later part: they are not printed.
void resolve() {
  int homes[N];
  for (int i = 0; i < count; i++) {
    int k = 0;
    while (part[k] != part[i]) k++;
    homes[i] = row[k];
  }
  int open[N];
  int opens = 0;
  int top = -1;
  for (int i = 0; i < count; i++) {
    int was = top;
    // close this part, then open it again where the ray enters a closed one
    int m = 0;
    for (int k = 0; k < opens; k++)
      if (part[open[k]] != part[i]) open[m++] = open[k];
    opens = m;
    if (closed[i] && front[i]) open[opens++] = i;
    top = -1;
    for (int k = 0; k < opens; k++)
      if (top < 0 || part[open[k]] > part[top]) top = open[k];
    before[i] = was < 0 ? -1 : part[was];
    after[i] = top < 0 ? -1 : part[top];
    beforeRow[i] = was < 0 ? 0 : homes[was];
    afterRow[i] = top < 0 ? 0 : homes[top];
    home[i] = homes[i];
  }
  int kept = 0;
  for (int i = 0; i < count; i++) {
    if (max(before[i], after[i]) > part[i]) continue;
    dist[kept] = dist[i];
    part[kept] = part[i];
    row[kept] = row[i];
    front[kept] = front[i];
    cosine[kept] = cosine[i];
    light[kept] = light[i];
    solid[kept] = solid[i];
    closed[kept] = closed[i];
    before[kept] = before[i];
    after[kept] = after[i];
    beforeRow[kept] = beforeRow[i];
    afterRow[kept] = afterRow[i];
    home[kept] = home[i];
    kept++;
  }
  count = kept;
}
`;

export const composeFragment = (layers: number) =>
  /* glsl */ `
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
uniform float uAround;
uniform float uFade;
uniform vec3 uFadeTo;
out vec4 outColor;
const int N = ${layers};
float dist[N];
int part[N];
int row[N];
bool front[N];
float cosine[N];
float light[N];
bool solid[N];
bool closed[N];
// after resolve(): the part around the crossing before and after it (-1: none), the rows that fill those and itself
int before[N];
int after[N];
int beforeRow[N];
int afterRow[N];
int home[N];
int count = 0;

void take(int i, uvec4 v) {
  if (v.x == 0u || count != i) return;
  float steps = floor(${DEPTH_STEPS}.0 / float(uKeys));
  dist[i] = float((v.x - 1u) / uKeys) / (steps - 1.0) * uRange + uNear;
  part[i] = int(v.y & 511u);
  front[i] = (v.y & 512u) != 0u;
  row[i] = int((v.y >> 10) & 255u);
  cosine[i] = float((v.y >> 18) & 127u) / 127.0;
  light[i] = float(v.y >> 25) / 64.0;
  vec4 p = texelFetch(uParts, ivec2(part[i], 0), 0);
  solid[i] = p.x > 0.5;
  closed[i] = p.y > 0.5;
  count = i + 1;
}
${COMPOSE}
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
      f = light[i]; light[i] = light[i + 1]; light[i + 1] = f;
    }
  }
  for (int i = 0; i < count; i++) dist[i] *= stretch;
  resolve();
  outColor = vec4(composeLit(base), 1.0);
}
`;
