// The one pass that composes each pixel's crossings (viewerPeel.ts peels them). `composeLit` here is the whole rule
// and lib/peelLight.ts is the same in TypeScript (e2e/peel.spec.ts compares them on the GPU): a new rule replaces
// these two and nothing else.
import {
  SLAB_NODES,
  SLAB_RATIO,
  SLAB_T1,
} from '../lib/lightmodel/v2/slabNodes';
import {
  CONTACT,
  RIM_PROBES,
  RIM_REACH,
  TRACE_BOUNCES,
  TRACE_HALVINGS,
  TRACE_PER_CHORD,
  TRACE_STEPS,
} from '../lib/peelTrace';

/** Layers peeled: with the view at rest, and while it moves (at half resolution). */
export const PEEL_LAYERS = 8;
export const PEEL_LAYERS_MOVING = 4;
/** bits of the second channel of a layer: part, facing, recipe row; the third holds the normal */
export const PEEL_MAX_PARTS = 512;
export const PEEL_MAX_ROWS = 256;
/**
 * Steps of the depth a peel compares: half of what a 24-bit depth buffer holds, so that two neighbouring keys (two
 * faces that touch) are never rounded into one and a crossing lost.
 */
export const DEPTH_STEPS = 2 ** 23;

/** rows of uTable per recipe: R, T, and r0, a, b of the recipe on an opaque ground */
export const TABLE_ROWS = 5;

/**
 * What the rule has per crossing i < count, front to back: dist (along the ray, mm), part, row, front, cosine, the
 * outward normal (which gives the light on the face), solid, closed; per shell its mean chord and what opaque surfaces
 * in it take, uAround (the mean light around a free part), and the opaque picture with its depth and its printed flag
 * (alpha 0.5). The rule is composeLit of lib/peelLight.ts and, with `trace`, the ways of lib/peelTrace.ts, step for
 * step; only the guard for n <= 1 and the bounds of loops are the shader's own.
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

float lightOf(vec3 n) {
  float l = uAmbient + mix(uGround, uSky, 0.5 * n.z + 0.5);
  for (int i = 0; i < 3; i++) l += uDirI[i] * max(0.0, dot(n, uDir[i]));
  return l;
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
    vec3 q = exp(-nodes(r * ${TABLE_ROWS}, 0).rgb * (1.0 - nodes(r * ${TABLE_ROWS}, 1).rgb) * uInfill * chord);
    f *= q * nodes(r * ${TABLE_ROWS} + 1, 1).rgb / (1.0 - q * nodes(r * ${TABLE_ROWS}, 2).rgb);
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
vec3 escape(vec3 mua, float chord, float ri, vec3 ground) {
  return (1.0 - ri) / (1.0 - ri + mua * chord + ground);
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
  vec4 m = nodes(r * ${TABLE_ROWS}, 0);
  float f0 = fresnelAir(m.a, 1.0);
  float enter = (1.0 - f1) / (1.0 - f0);
  vec3 d0, s0, s;
  direct(m.rgb, mm, f0, f0, d0, s0);
  direct(m.rgb, mm, f1, f2, d, s);
  back = s + enter * max(vec3(0.0), look(r * ${TABLE_ROWS}, mm) - s0);
  on = enter * max(vec3(0.0), look(r * ${TABLE_ROWS} + 1, mm) - d0);
}

vec3 color = vec3(0.0);
vec3 through = vec3(1.0);

// one face adds source and lets pass through; a highlighted row's others fade as the opaque regions do
void face(int r, vec3 source, vec3 pass) {
  source /= uWhite;
  if (nodes(r * ${TABLE_ROWS} + 1, 0).r > 0.5) {
    source = mix(source, uFadeTo, uFade);
    pass *= 1.0 - uFade;
  }
  color += through * source;
  through *= pass;
}

vec3 composeLit(vec3 behind, bool cut) {
  for (int i = 0; i < count; i++) {
    int p = part[i];
    int r = row[i];
    int next = i + 1 < count ? i + 1 : -1;
    bool within = hollow(front[i] ? before[i] : after[i]);
    vec3 outerLight = within
      ? lit(front[i] ? before[i] : after[i], front[i] ? beforeRow[i] : afterRow[i])
      : vec3(lightOf(normal[i]));
    float n = nodes(r * ${TABLE_ROWS}, 0).a;
    float f1 = fresnelAir(n, cosine[i]);
    float gloss = i > 0 && !joined[i] ? f1 : 0.0;
    vec3 mut = nodes(r * ${TABLE_ROWS}, 0).rgb;
    vec4 a = nodes(r * ${TABLE_ROWS}, 1);
    vec3 mua = mut * (1.0 - a.rgb);
    bool slab = solid[i] && closed[i];
    bool path = hasPath[i];
    if (path && pathBent[i] && !solid[i]) {
      // guided: what leaves at the end of the way, and what is set free on it, which gets out as from a wide wall
      vec3 mean = within ? outerLight : vec3(uAround);
      vec3 q = exp(-mut * pathMm[i]);
      vec3 pool = a.rgb * (1.0 - q) + q * pathF[i];
      vec3 around = (mean + lit(p, home[i])) / 2.0;
      face(r, gloss * outerLight + (1.0 - f1) * (q * (1.0 - pathF[i]) * pathLight[i] + pool * escape(mua, 2.0 * uWall, a.a, vec3(0.0)) * around), vec3(0.0));
    } else if (slab && path && pathOpaque[i]) {
      // the way ends on an opaque surface printed onto the part
      vec3 ground = pathLight[i];
      float mm = pathMm[i];
      float enter = (1.0 - f1) / (1.0 - fresnelAir(n, 1.0));
      vec3 rho = min(vec3(1.0), ground / uAround);
      vec3 q = exp(-mut * mm);
      float chord = texelFetch(uParts, ivec2(p, 0), 0).w;
      vec3 taken = texelFetch(uParts, ivec2(p, 1), 0).rgb;
      vec3 sides = (1.0 - f1) * (a.rgb * (1.0 - q) + q * rho) * (escape(mua, chord, a.a, taken) - escape(mua, 4.0 * mm, a.a, 1.0 - rho));
      vec3 r0 = look(r * ${TABLE_ROWS} + 2, mm);
      vec3 ka = look(r * ${TABLE_ROWS} + 3, mm);
      vec3 kb = look(r * ${TABLE_ROWS} + 4, mm);
      vec3 source = (gloss + enter * r0) * outerLight + (enter * ka * ground) / (1.0 - kb * rho) + sides * (within ? outerLight : vec3(uAround));
      face(r, max(vec3(0.0), source), vec3(0.0));
    } else if (slab) {
      if (front[i] && (next >= 0 || path)) {
        // up to the next surface: its own exit, or the part that replaces it
        bool own = next < 0 || part[next] == p;
        float mm = path ? pathMm[i] : dist[next] - dist[i];
        float f2 = own && !(next >= 0 && joined[next]) ? (path ? pathF[i] : fresnelAir(n, cosine[next])) : 0.0;
        vec3 back = own && next >= 0 && hollow(after[next])
          ? lit(after[next], afterRow[next])
          : (path ? pathLight[i] : vec3(lightOf(normal[next])));
        bool bent = path && pathBent[i];
        vec3 mean = within ? outerLight : vec3(uAround);
        vec3 sr, st, d;
        shares(r, mm, f1, f2, sr, st, d);
        vec3 q = exp(-mut * mm);
        vec3 kept = (1.0 - f1) * (a.rgb * (1.0 - q) + q * f2);
        float chord = texelFetch(uParts, ivec2(p, 0), 0).w;
        vec3 taken = texelFetch(uParts, ivec2(p, 1), 0).rgb;
        vec3 sides = kept * (escape(mua, chord, a.a, taken) - escape(mua, 2.0 * mm, a.a, vec3(0.0)));
        vec3 source = gloss * outerLight + sr * outerLight + (st + (bent ? d : vec3(0.0))) * back + sides * mean;
        face(r, max(vec3(0.0), source), bent ? vec3(0.0) : d);
      }
    } else {
      float slant = uWall / max(insideCos(cosine[i], n), 1e-3);
      int mate = partner(i);
      float mm = mate >= 0 ? min(slant, abs(dist[mate] - dist[i]) * 0.5) : slant;
      vec3 inner = closed[i] ? lit(p, home[i]) : outerLight;
      vec3 ef = front[i] ? outerLight : inner;
      vec3 eb = front[i] ? inner : outerLight;
      vec3 sr, st, d;
      shares(r, mm, f1, f1, sr, st, d);
      face(r, (gloss + sr) * ef + st * eb, d);
    }
    // the infill up to the next surface scatters the light of its hollow
    if (next >= 0 && hollow(after[i])) {
      int h = after[i];
      int hr = afterRow[i];
      vec4 hm = nodes(hr * ${TABLE_ROWS}, 0);
      float walls = 0.0;
      if (p == h) walls += uWall / max(insideCos(cosine[i], hm.a), 1e-3);
      if (part[next] == h) walls += uWall / max(insideCos(cosine[next], hm.a), 1e-3);
      vec3 q = exp(-hm.rgb * max(0.0, dist[next] - dist[i] - walls) * uInfill);
      color += through * nodes(hr * ${TABLE_ROWS}, 1).rgb * (1.0 - q) * lit(h, hr) / uWhite;
      through *= q;
    }
  }
  // an opaque surface in the hollow of a part has the light of that hollow, not the open one it was drawn in
  if (count > 0 && !cut && hollow(after[count - 1]))
    through *= lit(after[count - 1], afterRow[count - 1]) / uAround;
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
    normal[kept] = normal[i];
    hasPath[kept] = hasPath[i];
    pathMm[kept] = pathMm[i];
    pathF[kept] = pathF[i];
    pathLight[kept] = pathLight[i];
    pathBent[kept] = pathBent[i];
    pathOpaque[kept] = pathOpaque[i];
    solid[kept] = solid[i];
    closed[kept] = closed[i];
    joined[kept] = joined[i];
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

const TRACE = /* glsl */ `
// ---- where the light really comes from: lib/peelTrace.ts, step for step (image-space refraction) ----
// a looked-up pixel lies outside the picture: that way is not followed (the old rule)
bool offScreen = false;

ivec2 pixelOf(vec3 p) {
  vec4 c = uViewProj * vec4(p, 1.0);
  vec2 s = (c.xy / c.w * 0.5 + 0.5) * uSize;
  ivec2 q = ivec2(clamp(s, vec2(0.0), uSize - 1.0));
  // past the edge there is nothing of the parts, unless one reaches the border pixel
  if ((c.w <= 0.0 || any(lessThan(s, vec2(0.0))) || any(greaterThanEqual(s, uSize))) && layerAt(0, q).x != 0u) offScreen = true;
  return q;
}

// the opaque picture's surface in a pixel: distance along its ray, radiance, and whether it is printed
struct Ground {
  float dist;
  vec3 rgb;
  bool printed;
};

Ground groundAt(vec3 p) {
  ivec2 q = pixelOf(p);
  float z = texelFetch(uDepth, q, 0).x;
  vec4 b = texelFetch(uBase, q, 0);
  float d = 1e9;
  if (z < 1.0) {
    vec4 v = uUnproject * vec4((vec2(q) + 0.5) / uSize * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
    d = length(v.xyz / v.w);
  }
  return Ground(d, b.rgb * uWhite, abs(b.a - 0.5) < 0.25);
}

bool hidden(vec3 p) {
  Ground g = groundAt(p);
  return g.printed && distance(p, uCam) > g.dist;
}

// in the part 1, outside 0, in a later part 2
int insidePart(int which, vec3 p) {
  ivec2 q = pixelOf(p);
  float z = distance(p, uCam);
  float stretch = stretchAt(q);
  int open = 0;
  int later = 0;
  for (int k = 0; k < N; k++) {
    uvec4 v = layerAt(k, q);
    if (v.x == 0u || viewDepth(v.x) * stretch > z) break;
    int other = int(v.y & 511u);
    bool entry = (v.y & 512u) != 0u;
    if (other == which) open = entry ? 1 : 0;
    else if (other > which) later += entry ? 1 : -1;
  }
  return later > 0 ? 2 : open;
}

struct Hit {
  bool found;
  float mm;
  vec3 n;
  bool stops;
  vec3 rgb;
  bool other;
};

Hit traceExit(int which, vec3 p, vec3 t, float stp, int most) {
  Hit none = Hit(false, 0.0, vec3(0.0), false, vec3(0.0), false);
  float lo = 0.0;
  float hi = 0.0;
  bool was = hidden(p);
  // a bound no compiler unrolls: it follows the sample count
  for (int k = 1; k <= most; k++) {
    if (hi > 0.0) break;
    float s = float(k) * stp;
    vec3 here = p + t * s;
    bool now = hidden(here);
    if (now && !was) {
      // it goes behind an opaque surface: onto it, unless it passes behind its edge
      float a = lo;
      float b = s;
      for (int h = 0; h < ${TRACE_HALVINGS}; h++) {
        float mid = (a + b) / 2.0;
        if (hidden(p + t * mid)) b = mid;
        else a = mid;
      }
      vec3 q = p + t * b;
      Ground g = groundAt(q);
      if (distance(q, uCam) - g.dist <= b - a && insidePart(which, p + t * a) == 1)
        return Hit(true, b, vec3(0.0), true, g.rgb, false);
    }
    was = now;
    int is = insidePart(which, here);
    if (is == 2) return Hit(true, s, vec3(0.0), false, vec3(0.0), true);
    if (is == 1) lo = s;
    else hi = s;
  }
  if (hi == 0.0) return none;
  for (int k = 0; k < ${TRACE_HALVINGS}; k++) {
    float mid = (lo + hi) / 2.0;
    if (insidePart(which, p + t * mid) != 0) lo = mid;
    else hi = mid;
  }
  // the face nearest to the last point inside, among those the ray can leave through; then its plane
  vec3 q = p + t * lo;
  ivec2 px = pixelOf(q);
  float z = distance(q, uCam);
  float stretch = stretchAt(px);
  vec3 d = normalize(q - uCam);
  Hit best = none;
  float near = 1e9;
  float face = 0.0;
  for (int k = 0; k < N; k++) {
    uvec4 v = layerAt(k, px);
    if (v.x == 0u) break;
    if (int(v.y & 511u) != which) continue;
    vec3 n = unpackNormal(v.z);
    float leaving = dot(n, t);
    if (leaving <= 1e-3) continue;
    float gap = (viewDepth(v.x) * stretch - z) * dot(n, d);
    if (abs(gap) < near) {
      near = abs(gap);
      face = viewDepth(v.x) * stretch;
      best = Hit(true, max(0.0, lo + gap / leaving), n, false, vec3(0.0), false);
    }
  }
  // a printed surface on that face is fused to it: one interface. Both distances are read in the same pixel, so
  // that their difference is the gap alone, however steeply the face is seen; taken along the face's normal
  if (best.found) {
    Ground g = groundAt(q);
    if (g.printed && abs(g.dist - face) * abs(dot(best.n, d)) < ${CONTACT}) {
      best.stops = true;
      best.rgb = g.rgb;
    }
  }
  return best;
}

float fresnelInside(float n, float c) {
  if (n <= 1.0) return 0.0;
  float s = n * sqrt(max(0.0, 1.0 - c * c));
  return s >= 1.0 ? 1.0 : fresnelAir(n, sqrt(1.0 - s * s));
}

struct Way {
  bool found;
  float mm;
  float f;
  vec3 n;
  bool hasN;
  int bounces;
  bool stops;
  vec3 rgb;
};

// solidPath and rimPath of lib/peelTrace.ts, as one loop with one search in it: a compiler copies a function into
// every place that calls it, and the search is most of the shader. \`state\`: what the next search is for.
const int SEGMENT = 0;
const int OWN_WALL = 1;
const int PROBE = 2;
const int GUIDED = 3;

Way tracePath(bool body, int which, vec3 at, vec3 nrm, vec3 t, float wall, float chord, float n) {
  Way none = Way(false, 0.0, 0.0, vec3(0.0), false, 0, false, vec3(0.0));
  int state = body ? SEGMENT : OWN_WALL;
  int k = 0;
  vec3 start = at;
  vec3 dir = t;
  float mm = 0.0;
  // the rim: the refracted ray past its own wall, the neighbouring face found there
  float slant = body ? 0.0 : wall / -dot(t, nrm);
  vec3 q = at + t * slant;
  vec3 a = vec3(0.0);
  vec3 b = vec3(0.0);
  float near = wall;
  bool has = false;
  vec3 side = vec3(0.0);
  // one search per turn: ${TRACE_BOUNCES} + 1 segments, or the own wall, ${RIM_PROBES} probes, one turn to choose, the guided ones
  for (int turn = 0; turn < ${RIM_PROBES + TRACE_BOUNCES + 2}; turn++) {
    vec3 from = start;
    vec3 to = dir;
    float len = 1.0;
    float stp = chord / float(uPer);
    int most = uPer * ${TRACE_STEPS / TRACE_PER_CHORD};
    if (state == OWN_WALL) {
      stp = slant / 2.0;
      most = 2;
    } else if (state == PROBE) {
      if (k == ${RIM_PROBES}) {
        // the neighbouring wall is chosen: is it met beyond the critical angle?
        if (!has || fresnelInside(n, abs(dot(t, side))) < 1.0) return none;
        dir = t - dot(t, side) * side;
        state = GUIDED;
        k = 1;
        continue;
      }
      float w = 6.283185307179586 * float(k) / ${RIM_PROBES}.0;
      to = a * cos(w) + b * sin(w);
      k++;
      if (insidePart(which, q + to * (${RIM_REACH}.0 * wall)) != 0) continue;
      from = q;
      stp = ${RIM_REACH}.0 * wall;
      most = 1;
    } else if (state == GUIDED) {
      len = length(dir);
      to = dir / len;
    }
    Hit e = traceExit(which, from, to, stp, most);
    if (state == PROBE) {
      if (!e.found || e.stops || e.other) continue;
      float gap = e.mm * dot(to, e.n);
      if (gap < near) {
        near = gap;
        has = true;
        side = e.n;
        start = q + e.n * (gap - wall / 2.0);
      }
    } else if (state == OWN_WALL) {
      if (e.found && (e.stops || e.other)) return none;
      mm = slant;
      if (e.found && e.mm < slant) {
        has = true;
        side = e.n;
        mm = e.mm;
        start = at + t * e.mm - e.n * (wall / 2.0);
        k = ${RIM_PROBES};
      } else {
        a = normalize(abs(nrm.z) > 0.9 ? vec3(1.0, 0.0, 0.0) - nrm.x * nrm : vec3(0.0, 0.0, 1.0) - nrm.z * nrm);
        b = cross(nrm, a);
        k = 0;
      }
      state = PROBE;
    } else {
      if (!e.found) return Way(true, mm + chord, 1.0, vec3(0.0), false, k, false, vec3(0.0));
      if (e.other) return Way(state == GUIDED || k > 0, mm + e.mm / len, 1.0, vec3(0.0), false, k, false, vec3(0.0));
      mm += e.mm / len;
      if (e.stops) return Way(true, mm, 0.0, vec3(0.0), false, k, true, e.rgb);
      float c = dot(dir, e.n);
      float f = fresnelInside(n, min(1.0, c));
      if (f < 1.0) return Way(true, mm, f, e.n, true, k, false, vec3(0.0));
      start = start + (dir / len) * e.mm - e.n * (1e-3 * chord);
      dir = dir - 2.0 * c * e.n;
      k++;
      if (k > ${TRACE_BOUNCES}) break;
    }
  }
  return Way(true, mm, 1.0, vec3(0.0), false, ${TRACE_BOUNCES} + 1, false, vec3(0.0));
}

// the way of each entry's refracted ray, where it is not the straight one
void tracePaths(vec3 ray, float far) {
  for (int i = 0; i < count; i++) {
    if (!front[i] || !closed[i]) continue;
    int p = part[i];
    // a part that starts inside this one ends its light's way first
    if (solid[i] && i + 1 < count && part[i + 1] != p && front[i + 1] && part[i + 1] > p) continue;
    float n = nodes(row[i] * ${TABLE_ROWS}, 0).a;
    if (n <= 1.0) continue;
    vec3 nrm = normal[i];
    float ci = -dot(ray, nrm);
    float ct = sqrt(1.0 - (1.0 - ci * ci) / (n * n));
    vec3 t = normalize(ray / n + nrm * (ci / n - ct));
    vec3 at = uCam + ray * dist[i];
    float chord = texelFetch(uParts, ivec2(p, 0), 0).w;
    offScreen = false;
    Way w = tracePath(solid[i], p, at, nrm, t, uWall, chord, n);
    if (!w.found || offScreen) continue;
    hasPath[i] = true;
    if (solid[i] && !w.hasN && !w.stops && w.bounces == 0) {
      pathMm[i] = min(chord, far - dist[i]);
      pathF[i] = fresnelAir(n, cosine[i]);
      pathLight[i] = vec3(uAround);
    } else {
      pathMm[i] = w.mm;
      pathF[i] = w.f;
      pathLight[i] = w.stops ? w.rgb : vec3(w.hasN ? lightOf(w.n) : uAround);
      pathBent[i] = w.bounces > 0;
      pathOpaque[i] = w.stops;
    }
  }
}
`;

/** A crossing behind an opaque surface, in a layer's second channel. */
export const BEHIND = 1 << 18;

export const composeFragment = (layers: number, trace: boolean) => {
  const names = Array.from({ length: layers }, (_, i) => i);
  return /* glsl */ `
precision highp float;
precision highp int;
precision highp usampler2D;
uniform usampler2D ${names.map((i) => `uLayer${i}`).join(', ')};
uniform sampler2D uBase;
uniform sampler2D uDepth;
uniform sampler2D uTable;
uniform sampler2D uParts;
uniform mat4 uUnproject;
uniform mat4 uViewProj;
uniform mat4 uCamWorld;
uniform vec3 uCam;
uniform vec2 uSize;
uniform float uNear;
uniform float uRange;
uniform uint uKeys;
uniform float uWall;
uniform float uInfill;
uniform float uWhite;
uniform float uAround;
// layers peeled: the ones above are empty
uniform int uMost;
// samples of one search per mean chord
uniform int uPer;
uniform float uAmbient;
uniform float uSky;
uniform float uGround;
uniform vec3 uDir[3];
uniform float uDirI[3];
uniform float uFade;
uniform vec3 uFadeTo;
out vec4 outColor;
const int N = ${layers};
float dist[N];
int part[N];
int row[N];
bool front[N];
float cosine[N];
vec3 normal[N];
bool solid[N];
bool closed[N];
bool joined[N];
// after resolve(): the part around the crossing before and after it (-1: none), the rows that fill those and itself
int before[N];
int after[N];
int beforeRow[N];
int afterRow[N];
int home[N];
// the way of the refracted ray where it was followed
bool hasPath[N];
float pathMm[N];
float pathF[N];
vec3 pathLight[N];
bool pathBent[N];
bool pathOpaque[N];
int count = 0;

uvec4 layerAt(int k, ivec2 q) {
${names
  .slice(0, -1)
  .map((i) => `  if (k == ${i}) return texelFetch(uLayer${i}, q, 0);`)
  .join('\n')}
  return texelFetch(uLayer${layers - 1}, q, 0);
}

float viewDepth(uint key) {
  float steps = floor(${DEPTH_STEPS}.0 / float(uKeys));
  return float((key - 1u) / uKeys) / (steps - 1.0) * uRange + uNear;
}

// view-axis depth to distance along a pixel's ray
float stretchAt(ivec2 q) {
  vec4 v = uUnproject * vec4((vec2(q) + 0.5) / uSize * 2.0 - 1.0, 1.0, 1.0);
  return length(v.xyz / v.w) / -(v.z / v.w);
}

vec3 unpackNormal(uint v) {
  vec2 e = vec2(float(v & 65535u), float(v >> 16)) / 65535.0 * 2.0 - 1.0;
  vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y));
  if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0);
  return normalize(n);
}

// the crossings of the picture: those in front of what is opaque. The search reads the textures, and so all of them
void take(uvec4 v) {
  if (v.x == 0u || (v.y & ${BEHIND}u) != 0u) return;
  int i = count;
  dist[i] = viewDepth(v.x);
  part[i] = int(v.y & 511u);
  front[i] = (v.y & 512u) != 0u;
  row[i] = int((v.y >> 10) & 255u);
  normal[i] = unpackNormal(v.z);
  vec4 p = texelFetch(uParts, ivec2(part[i], 0), 0);
  solid[i] = p.x > 0.5;
  closed[i] = p.y > 0.5;
  hasPath[i] = false;
  pathBent[i] = false;
  pathOpaque[i] = false;
  joined[i] = false;
  count = i + 1;
}
${COMPOSE}
${trace ? TRACE : ''}
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
${names.map((i) => `  take(layerAt(${i}, px));`).join('\n')}
  vec3 base = texelFetch(uBase, px, 0).rgb;
  if (count == 0) {
    outColor = vec4(base, 1.0);
    return;
  }
  float stretch = stretchAt(px);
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
      vec3 m = normal[i]; normal[i] = normal[i + 1]; normal[i + 1] = m;
    }
  }
  vec4 v = uUnproject * vec4(gl_FragCoord.xy / uSize * 2.0 - 1.0, 1.0, 1.0);
  vec3 ray = normalize(mat3(uCamWorld) * (v.xyz / v.w));
  for (int i = 0; i < count; i++) {
    dist[i] *= stretch;
    cosine[i] = min(1.0, abs(dot(ray, normal[i])));
  }
  // orderContacts of lib/peelLight.ts: touching faces of solids are one interface, ordered by the solids
  for (int i = 0; i + 1 < count; i++) {
    int k = i + 1;
    if (part[i] == part[k] || abs(dist[k] - dist[i]) > ${CONTACT} || !(solid[i] && closed[i] && solid[k] && closed[k])) continue;
    if (front[i] != front[k]) joined[i] = joined[k] = true;
    bool later = part[k] > part[i];
    bool swap = !front[i] && !front[k] ? !later : later;
    if (!swap) continue;
    float f = dist[i]; dist[i] = dist[k]; dist[k] = f;
    f = cosine[i]; cosine[i] = cosine[k]; cosine[k] = f;
    int q = part[i]; part[i] = part[k]; part[k] = q;
    q = row[i]; row[i] = row[k]; row[k] = q;
    bool w = front[i]; front[i] = front[k]; front[k] = w;
    w = joined[i]; joined[i] = joined[k]; joined[k] = w;
    vec3 m = normal[i]; normal[i] = normal[k]; normal[k] = m;
  }
  bool cut = count == uMost;
${
  trace
    ? `  float z = texelFetch(uDepth, px, 0).x;
  vec4 g = uUnproject * vec4(gl_FragCoord.xy / uSize * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
  tracePaths(ray, z < 1.0 ? length(g.xyz / g.w) : 1e9);`
    : ''
}
  resolve();
  outColor = vec4(composeLit(base, cut), 1.0);
}
`;
};
