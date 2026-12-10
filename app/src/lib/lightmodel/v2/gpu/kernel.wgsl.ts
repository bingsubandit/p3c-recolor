/**
 * WGSL port of the photon loop of wasm/kernel.rs (`trace`), the same physics step for step: Henyey-Greenstein
 * scattering, Fresnel at the outer surface, the staircase, gaps, interface planes, Lambert and mirror backings,
 * homogeneous tails, anchoring, and every tally of the Rust loop.
 *
 * Differences that are numerical only (no model change):
 *  - f32 instead of f64 (WGSL has no f64). The nudge EPS of the Rust loop (1e-9) is a header entry here, sized from the
 *    largest coordinate so that it exceeds one unit in the last place; it only keeps a photon on the right side of a
 *    boundary it just crossed. Tallies are summed per thread in f32 (a few dozen photons) and per run in f64 on the host.
 *  - infinity and NaN sentinels (not reliable under the shader compilers' fast math) are replaced: BIG for an infinite
 *    distance, flags for "has a split" and "has a z window", a 0 for the NaN one past the last region.
 *  - random numbers: the same xoshiro128** generator, seeded per photon by splitmix32 from (seed, photon index), which
 *    is a counter-based stream per photon (what Philox gives MCX) without a 32x32 -> 64 bit multiply that WGSL lacks.
 *    Uniforms have 24 bits instead of 32.
 *
 * Bindings: 0 `inp` (the input of the Rust loop as f32, header at 0..31), 1 `meta` (offsets, see kernelGpu.ts),
 * 2 `acc` (per-thread tallies, STRIDE floats each), 3 `ctl` (photons, threads).
 */
export const wgslSource = (nm: number): string => {
  const nb = 2 * nm + 1;
  const stride = 16 + 3 * nm + 3 * nb;
  return /* wgsl */ `
const NM: u32 = ${nm}u;
const NB: u32 = ${nb}u;
const STRIDE: u32 = ${stride}u;
const BIG: f32 = 1e30;
const TWO_PI: f32 = 6.283185307179586;
const PI: f32 = 3.141592653589793;
const MAX_STEPS: u32 = 400000u;
const R_MAIN: i32 = 0;
const R_FREE: i32 = 1;
const R_SOLID: i32 = 2;
const R_FAR: i32 = 3;

const F_TOP: u32 = 1u;
const F_TRANS: u32 = 2u;
const F_ANY: u32 = 4u;
const F_MUT: u32 = 8u;
const F_ALB: u32 = 16u;
const F_G: u32 = 32u;
const F_RI: u32 = 64u;
const F_RB: u32 = 128u;
const F_LAM: u32 = 256u;
const F_RL: u32 = 512u;
const F_RP: u32 = 1024u;
const F_LAMW: u32 = 2048u;
const F_LAY: u32 = 4096u;
const F_LOO: u32 = 8192u;
const F_ANC: u32 = 16384u;
const F_TAIL: u32 = 32768u;
const F_CV: u32 = 65536u;
const F_SAME: u32 = 131072u;

@group(0) @binding(0) var<storage, read> inp: array<f32>;
@group(0) @binding(1) var<storage, read> mta: array<u32>;
@group(0) @binding(2) var<storage, read_write> acc: array<f32>;
@group(0) @binding(3) var<uniform> ctl: vec4<u32>; // photons, threads, seed, 0

struct Lay {
  n: u32,
  term: i32,
  term_r: f32,
  term_flag: bool,
  o_start: u32,
  o_end: u32,
  o_kind: u32,
  o_mat: u32,
  o_scale: u32,
  o_loops: u32,
}
struct Stk { n: u32, o_mat: u32, o_zend: u32 }

var<private> s0: u32;
var<private> s1: u32;
var<private> s2: u32;
var<private> s3: u32;
var<private> lays: array<Lay, 2>;
var<private> ri: f32;
var<private> ri0: f32;
var<private> anc: bool;
var<private> lr: f32;
var<private> frf: f32;
var<private> eps: f32;

// nudge off a boundary: the header's eps, but at least a few units in the last place of the largest coordinate (a photon
// that has travelled far along a staircase would otherwise sit on the boundary, f32 not resolving the step)
fn ep(a: f32, b: f32) -> f32 { return max(eps, 5e-6 * max(abs(a), abs(b))); }

// layer index floor(c / p), made consistent with the products j * p used for the plane positions: a division that is
// not exactly rounded (Metal's fast math) must not put a point on the other side of a plane than j * p says
fn jl(c: f32, p: f32) -> f32 {
  var j = floor(c / p);
  if (j * p > c) { j -= 1.0; } else if ((j + 1.0) * p <= c) { j += 1.0; }
  return j;
}

fn rotl(x: u32, k: u32) -> u32 { return (x << k) | (x >> (32u - k)); }

fn reseed(seed: u32) {
  var x = seed;
  x = x + 0x9e3779b9u;
  var z = x ^ (x >> 16u);
  z = z * 0x21f0aaadu; z = z ^ (z >> 15u); z = z * 0x735a2d97u;
  s0 = z ^ (z >> 15u);
  x = x + 0x9e3779b9u;
  z = x ^ (x >> 16u);
  z = z * 0x21f0aaadu; z = z ^ (z >> 15u); z = z * 0x735a2d97u;
  s1 = z ^ (z >> 15u);
  x = x + 0x9e3779b9u;
  z = x ^ (x >> 16u);
  z = z * 0x21f0aaadu; z = z ^ (z >> 15u); z = z * 0x735a2d97u;
  s2 = z ^ (z >> 15u);
  x = x + 0x9e3779b9u;
  z = x ^ (x >> 16u);
  z = z * 0x21f0aaadu; z = z ^ (z >> 15u); z = z * 0x735a2d97u;
  s3 = z ^ (z >> 15u);
  if ((s0 | s1 | s2 | s3) == 0u) { s0 = 1u; }
}
fn next_u32() -> u32 {
  let a = s1;
  let r = rotl(a * 5u, 7u) * 9u;
  let t = a << 9u;
  s2 = s2 ^ s0;
  s3 = s3 ^ a;
  s1 = s1 ^ s2;
  s0 = s0 ^ s3;
  s2 = s2 ^ t;
  s3 = rotl(s3, 11u);
  return r;
}
// in [0, 1)
fn rnd() -> f32 { return f32(next_u32() >> 8u) * (1.0 / 16777216.0); }

fn ln_unit_neg() -> f32 { // -ln(1 - u), u in [0, 1): an exponential variate of mean 1
  return -log(1.0 - rnd());
}

fn lget(li: u32) -> Lay { return lays[li]; }
fn l_start(li: u32, k: u32) -> f32 { return inp[lays[li].o_start + k]; }
fn l_end(li: u32, k: u32) -> f32 { return inp[lays[li].o_end + k]; }
fn l_kind(li: u32, k: u32) -> i32 { return i32(inp[lays[li].o_kind + k]); }
fn l_mat(li: u32, k: u32) -> u32 { return u32(inp[lays[li].o_mat + k]); }
fn l_scale(li: u32, k: u32) -> f32 { return inp[lays[li].o_scale + k]; }
fn l_loops(li: u32, k: u32) -> f32 { return inp[lays[li].o_loops + k]; }
fn region_of(li: u32, d: f32) -> u32 {
  let n = lays[li].n;
  for (var k = 0u; k < n; k++) {
    if (d < inp[lays[li].o_end + k]) { return k; }
  }
  return n;
}
fn is_gap(li: u32, k: u32) -> bool { return k < lays[li].n && l_kind(li, k) == R_FREE; }

fn stack_mat(o_n: u32, zz: f32) -> u32 {
  let n = mta[o_n];
  let om = mta[o_n + 1u];
  let oz = mta[o_n + 2u];
  for (var k = 0u; k < n; k++) {
    if (zz < inp[oz + k]) { return u32(inp[om + k]); }
  }
  return u32(inp[om + n - 1u]);
}

struct GapHit { found: bool, t: f32, riser: bool }

fn gap_face(li: u32, x: f32, z: f32, ux: f32, uz: f32, void_side: bool, tmax: f32, p: f32, w: f32) -> GapHit {
  var j = jl(z, p);
  var ta = 0.0;
  let n = lays[li].n;
  for (var layer = 0; layer < 600; layer++) {
    var tb = BIG;
    if (uz > 0.0) { tb = ((j + 1.0) * p - z) / uz; }
    else if (uz < 0.0) { tb = (j * p - z) / uz; }
    if (layer > 0 && is_gap(li, region_of(li, x + ux * ta - j * w)) != void_side) {
      return GapHit(true, ta, false);
    }
    if (ux != 0.0) {
      let end = min(tb, tmax);
      for (var q = 0u; q < n; q++) {
        var i = q;
        if (ux <= 0.0) { i = n - 1u - q; }
        let t = (j * w + l_end(li, i) - x) / ux;
        var beyond = i;
        if (ux > 0.0) { beyond = i + 1u; }
        if (t > ta && t <= end && is_gap(li, beyond) != void_side) {
          return GapHit(true, t, true);
        }
      }
    }
    if (!(tb <= tmax)) { return GapHit(false, 0.0, false); }
    ta = tb;
    if (uz > 0.0) { j += 1.0; } else { j -= 1.0; }
  }
  return GapHit(false, 0.0, false);
}

// Slack for the tie between a tread (a layer plane of the staircase) and a flight that ends at that same plane: both
// are (plane - z) / uz, which a compiler that contracts multiply-adds or approximates the division (Metal) rounds
// differently at the two places. A tread within a few ulps of z beyond the flight end counts as reached, as it does on
// the CPU where the two values are bit-identical.
fn tie(z: f32, pl: f32, uz: f32) -> f32 { return 4.8e-7 * max(abs(z), abs(pl)) / abs(uz); }

struct FC { t: f32, riser: bool }

fn first_change(x: f32, z: f32, ux: f32, uz: f32, inside: bool, tmax: f32, p: f32, w: f32) -> FC {
  if (w == 0.0) {
    var c = ux > 0.0;
    if (inside) { c = ux < 0.0; }
    if (c) {
      var tw = -x / ux;
      if (tw < 0.0) { tw = 0.0; }
      if (tw <= tmax) { return FC(tw, true); }
    }
    return FC(BIG, false);
  }
  var t = 0.0;
  var cx = x;
  var cz = z;
  for (var i = 0; i < 600; i++) {
    let j = jl(cz, p);
    var t_lay = BIG;
    if (uz > 0.0) { t_lay = ((j + 1.0) * p - cz) / uz; }
    else if (uz < 0.0) { t_lay = (j * p - cz) / uz; }
    if (t_lay < 0.0) { t_lay = 0.0; }
    var tw = BIG;
    if (ux != 0.0) { tw = (j * w - cx) / ux; }
    if (inside) {
      if (ux < 0.0 && tw <= t_lay) {
        var tt = t;
        if (tw >= 0.0) { tt = t + tw; }
        if (tt > tmax) { return FC(BIG, false); }
        return FC(tt, true);
      }
      if (uz > 0.0 && cx + ux * t_lay < (j + 1.0) * w) {
        let tt = max(((j + 1.0) * p - z) / uz, 0.0);
        if (tt > tmax + tie(z, (j + 1.0) * p, uz)) { return FC(BIG, false); }
        return FC(tt, false);
      }
    } else {
      if (ux > 0.0 && tw <= t_lay) {
        var tt = t;
        if (tw >= 0.0) { tt = t + tw; }
        if (tt > tmax) { return FC(BIG, false); }
        return FC(tt, true);
      }
      if (uz < 0.0 && cx + ux * t_lay >= (j - 1.0) * w) {
        let tt = max((j * p - z) / uz, 0.0);
        if (tt > tmax + tie(z, j * p, uz)) { return FC(BIG, false); }
        return FC(tt, false);
      }
    }
    if (t_lay >= BIG || t + t_lay > tmax) { return FC(BIG, false); }
    t += t_lay;
    cx += ux * t_lay;
    cz += uz * t_lay;
    if (uz > 0.0) { cz += ep(cx, cz); } else { cz -= ep(cx, cz); }
  }
  return FC(BIG, false);
}

// Henyey-Greenstein: new direction (xyz) and the scattering cosine (w)
fn hg(ux: f32, uy: f32, uz: f32, gg: f32) -> vec4<f32> {
  let xi = rnd();
  var ct: f32;
  if (abs(gg) < 1e-3) {
    ct = 2.0 * xi - 1.0;
  } else {
    let t = (1.0 - gg * gg) / (1.0 - gg + 2.0 * gg * xi);
    ct = (1.0 + gg * gg - t * t) / (2.0 * gg);
  }
  ct = clamp(ct, -1.0, 1.0);
  let st = sqrt(max(1.0 - ct * ct, 0.0));
  let ph = TWO_PI * rnd() - PI;
  let sp = sin(ph);
  let cp = cos(ph);
  if (abs(uz) > 0.99999) {
    var sg = -1.0;
    if (uz > 0.0) { sg = 1.0; }
    return vec4<f32>(st * cp, st * sp, ct * sg, ct);
  }
  let d = sqrt(1.0 - uz * uz);
  return vec4<f32>(
    (st * (ux * uz * cp - uy * sp)) / d + ux * ct,
    (st * (uy * uz * cp + ux * sp)) / d + uy * ct,
    -st * cp * d + uz * ct,
    ct);
}

fn hg_score(ct: f32, g: f32) -> f32 {
  let den = 1.0 + g * g - 2.0 * g * ct;
  return (-2.0 * g) / (1.0 - g * g) - (3.0 * (g - ct)) / den;
}

fn layer_rem(a: f32, b: f32) -> f32 {
  let q = floor(a / b);
  var r = fma(-q, b, a);
  if (r < 0.0) { r += b; }
  if (r >= b) { r -= b; }
  return r;
}

fn fres() -> bool {
  if (!anc) { return rnd() < ri; }
  if (rnd() < ri0) { frf = ri / ri0; lr *= frf; return true; }
  frf = (1.0 - ri) / (1.0 - ri0);
  lr *= frf;
  return false;
}

fn tail_col(o_r: u32, nn: u32, i: u32, j0: u32, jn: u32, wt: array<f32, 4>) -> f32 {
  var v = 0.0;
  for (var a = 0u; a < jn; a++) { v += wt[a] * inp[o_r + i * nn + j0 + a]; }
  return v;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let tid = gid.x;
  let n_photons = ctl.x;
  let nthreads = ctl.y;
  if (tid >= nthreads) { return; }

  let seed = ctl.z;
  ri = inp[2];
  let mumax = inp[3];
  let p = inp[4];
  let cps = inp[5];
  let sps = inp[6];
  let split = inp[7];
  let x_lo = inp[8];
  let x_hi = inp[9];
  let z_lo = inp[10];
  let z_hi = inp[11];
  let wst = inp[12];
  let nx = inp[13];
  let nz = inp[14];
  let tx = inp[15];
  let tz = inp[16];
  let len = inp[17];
  let lw = inp[18];
  let r_lay = inp[19];
  let r_loo = inp[20];
  let flags = u32(inp[21]);
  let tk_a = i32(inp[23]);
  let tk_b = i32(inp[24]);
  ri0 = inp[25];
  let r0_lay = inp[26];
  let r0_loo = inp[27];
  let sin2 = inp[28];
  let has_split = inp[29] != 0.0;
  let has_z = inp[30] != 0.0;
  eps = inp[31];

  let o_mut = mta[1];
  let o_alb = mta[2];
  let o_gg = mta[3];
  let o_amut = mta[4];
  let o_stack = 5u;
  let o_far = 8u;
  for (var i = 0u; i < 2u; i++) {
    let b = 11u + 10u * i;
    lays[i] = Lay(mta[b], bitcast<i32>(mta[b + 1u]), inp[mta[b + 2u]], mta[b + 3u] != 0u,
      mta[b + 4u], mta[b + 5u], mta[b + 6u], mta[b + 7u], mta[b + 8u], mta[b + 9u]);
  }
  var o_tail = array<u32, 2>(31u, 37u);
  let o_ext = mta[43];
  let gap_a0 = inp[o_ext]; let gap_a1 = inp[o_ext + 1u];
  let gap_b0 = inp[o_ext + 2u]; let gap_b1 = inp[o_ext + 3u];

  let top_mode = (flags & F_TOP) != 0u;
  let trans = (flags & F_TRANS) != 0u;
  let want_any = (flags & F_ANY) != 0u;
  let want_mut = (flags & F_MUT) != 0u;
  let want_alb = (flags & F_ALB) != 0u;
  let want_g = (flags & F_G) != 0u;
  let want_ri = (flags & F_RI) != 0u;
  let want_rb = (flags & F_RB) != 0u;
  let want_lam = (flags & F_LAM) != 0u;
  let want_rl = (flags & F_RL) != 0u;
  let want_rp = (flags & F_RP) != 0u;
  let lam_weight = (flags & F_LAMW) != 0u;
  let lay_on = (flags & F_LAY) != 0u;
  let loo_on = (flags & F_LOO) != 0u;
  let any_plane = lay_on || loo_on;
  anc = (flags & (F_ANC)) != 0u;
  let tail_on = (flags & F_TAIL) != 0u;
  let cv = (flags & F_CV) != 0u;
  var upper = 1u;
  if ((flags & F_SAME) != 0u) { upper = 0u; }
  let stair_gap = !top_mode && wst > 0.0 && (gap_a0 < gap_a1 || gap_b0 < gap_b1);

  var t_mut: array<f32, NM>;
  var t_alb: array<f32, NM>;
  var t_g: array<f32, NM>;
  var cv_u: array<f32, NB>;
  var cv_a: array<f32, NB>;
  var cv_b: array<f32, NB>;
  var s_mut: array<f32, NM>;
  var s_alb: array<f32, NM>;
  var s_g: array<f32, NM>;
  for (var q = 0u; q < NM; q++) { t_mut[q] = 0.0; t_alb[q] = 0.0; t_g[q] = 0.0; }
  for (var q = 0u; q < NB; q++) { cv_u[q] = 0.0; cv_a[q] = 0.0; cv_b[q] = 0.0; }
  var s_ri = 0.0;
  var s_rb = 0.0;
  var s_lam = 0.0;
  var dw_l = 0.0;
  var dw_p = 0.0;
  var t_ri = 0.0;
  var t_rb = 0.0;
  var t_lam = 0.0;
  var t_rl = 0.0;
  var t_rp = 0.0;
  var tot = 0.0;
  var norm = 0.0;
  var s_ww = 0.0;
  var s_wg = 0.0;
  var s_gg = 0.0;
  var steps = 0u;
  var lr_s = 0.0;
  var lr_s2 = 0.0;
  var n_ent = 0u;

  reseed(seed);
  let base = next_u32();

  for (var it = tid; it < n_photons; it += nthreads) {
    reseed(base + (it + 1u) * 0x9e3779b1u);
    let s2v = sin2 * rnd();
    let c0 = sqrt(1.0 - s2v);
    let r0 = sqrt(s2v);
    let ph0 = TWO_PI * rnd() - PI;
    let sin0 = sin(ph0);
    let cos0 = cos(ph0);
    var ux: f32;
    var uy: f32;
    var uz: f32;
    var x: f32;
    var z: f32;
    var wgt: f32;
    var inside: bool;
    if (top_mode) {
      let ax = r0 * cos0;
      uy = r0 * sin0;
      ux = ax * cps + c0 * sps;
      uz = -ax * sps + c0 * cps;
      if (uz <= 1e-6) { continue; }
      wgt = uz / c0;
      x = x_lo + (x_hi - x_lo) * rnd();
      z = 0.0;
      inside = true;
    } else {
      let an = c0;
      let at = r0 * cos0;
      uy = r0 * sin0;
      let bn = an * cps - at * sps;
      let bt = an * sps + at * cps;
      if (bn <= 1e-6) { continue; }
      wgt = bn / c0;
      ux = -bn * nx + bt * tx;
      uz = -bn * nz + bt * tz;
      var sp0: f32;
      if (has_z) {
        sp0 = (z_lo + (z_hi - z_lo) * rnd() - p) / tz;
      } else if (has_split) {
        sp0 = (2.0 * split * rnd() - p) / tz;
      } else {
        sp0 = rnd() * len;
      }
      x = tx * sp0 + nx * 1e-4;
      z = p + tz * sp0 + nz * 1e-4;
      inside = false;
    }
    norm += wgt;
    var w = wgt;
    lr = 1.0;
    n_ent += 1u;
    var y = 0.0;
    if (top_mode && loo_on) { y = rnd() * lw; }
    if (want_any) {
      for (var q = 0u; q < NM; q++) { s_mut[q] = 0.0; s_alb[q] = 0.0; s_g[q] = 0.0; }
      s_ri = 0.0; s_rb = 0.0; s_lam = 0.0; dw_l = 0.0; dw_p = 0.0;
    }
    var escaped = false;
    for (var step_i = 0u; step_i < MAX_STEPS; step_i++) {
      steps += 1u;
      if (!inside) {
        let height = x * nx + (z - p) * nz;
        let dn = ux * nx + uz * nz;
        var tmax = 1e3;
        if (dn > 0.0) {
          if (height < 0.0) { tmax = -height / dn; } else { tmax = 0.0; }
        }
        let fcv = first_change(x, z, ux, uz, false, tmax, p, wst);
        if (fcv.t >= BIG) {
          if (dn > 0.0 && !trans) { escaped = true; }
          break;
        }
        x += ux * (fcv.t + ep(x, z));
        z += uz * (fcv.t + ep(x, z));
        y += uy * (fcv.t + ep(x, z));
        inside = true;
        continue;
      }
      var sel = z;
      if (top_mode) { sel = x; }
      var ci = upper;
      if (sel < split) { ci = 0u; }
      var d: f32;
      if (top_mode) { d = z; } else { d = x - jl(z, p) * wst; }
      let k = region_of(ci, d);
      let nci = lays[ci].n;
      if (stair_gap && is_gap(ci, k)) {
        let gh = gap_face(ci, x, z, ux, uz, true, 1e3, p, wst);
        if (!gh.found) { break; }
        x += ux * gh.t;
        z += uz * gh.t;
        y += uy * gh.t;
        if (gh.riser) {
          if (ux > 0.0) { x += ep(x, z); } else { x -= ep(x, z); }
        } else {
          if (uz > 0.0) { z += ep(x, z); } else { z -= ep(x, z); }
        }
        continue;
      }
      if (k < nci && l_kind(ci, k) == R_FREE) {
        var u = ux;
        if (top_mode) { u = uz; }
        if (u == 0.0) { break; }
        var bd = l_start(ci, k);
        if (u > 0.0) { bd = l_end(ci, k); }
        let t = (bd - d) / u;
        x += ux * t;
        z += uz * t;
        y += uy * t;
        if (u > 0.0) {
          if (top_mode) { z += ep(x, z); } else { x += ep(x, z); }
        } else {
          if (top_mode) { z -= ep(x, z); } else { x -= ep(x, z); }
        }
        continue;
      }
      var s = -log(1.0 - rnd()) / mumax;
      var plane = 0;
      var b_sel = false;
      var b_sign = 1.0;
      if (any_plane && k < nci) {
        let r0d = l_start(ci, k);
        let r1d = l_end(ci, k);
        let dd = d - r0d;
        var ud = ux;
        if (top_mode) { ud = uz; }
        if (ud > 0.0) {
          let t = (r1d - d) / ud;
          if (t < s) { s = t; plane = 3; b_sel = false; b_sign = 1.0; }
        } else if (ud < 0.0 && k > 0u) {
          let t = (r0d - d) / ud;
          if (t < s) { s = t; plane = 3; b_sel = false; b_sign = -1.0; }
        }
        if (has_split) {
          var sel1 = z;
          var us = uz;
          if (top_mode) { sel1 = x; us = ux; }
          var toward = us < 0.0;
          if (sel1 < split) { toward = us > 0.0; }
          if (us != 0.0 && toward) {
            let t = (split - sel1) / us;
            if (t < s) {
              s = t; plane = 3; b_sel = true;
              if (us > 0.0) { b_sign = 1.0; } else { b_sign = -1.0; }
            }
          }
        }
        if (lay_on || (loo_on && !top_mode && wst > 0.0)) {
          var c = z;
          if (top_mode) { c = dd; }
          let un = uz;
          if (un != 0.0) {
            let jj = jl(c, p);
            var pl = jj * p;
            if (un > 0.0) { pl = (jj + 1.0) * p; }
            let t = (pl - c) / un;
            var inreg: bool;
            if (top_mode) { inreg = pl > 0.0; } else { inreg = d + ud * t > r0d; }
            if (t > 0.0 && t < s && inreg) { s = t; plane = 1; }
          }
        }
        if (loo_on && l_loops(ci, k) == 1.0) {
          var c = dd;
          var un = ux;
          if (top_mode) { c = y; un = uy; }
          if (un != 0.0) {
            let m0 = c / lw;
            var pm = ceil(m0) - 1.0;
            if (un > 0.0) { pm = floor(m0) + 1.0; }
            // a plane at the very end of the region (a region depth that is a whole number of loops, as the wall's)
            // is the region boundary, not a plane: the margin keeps f32 rounding of m * lw from deciding that
            let t = (pm * lw - c) / un;
            if (t > 0.0 && t < s && (top_mode || (pm >= 1.0 && pm * lw < r1d - r0d - 1e-4))) {
              s = t; plane = 2;
            }
          }
        }
      }
      var x1: f32;
      var z1: f32;
      if (top_mode) {
        z1 = z + uz * s;
        if (z1 < 0.0) {
          let tt = -z / uz;
          x += ux * tt;
          y += uy * tt;
          z = 0.0;
          let reflect = fres();
          if (anc) { w *= frf; dw_l *= frf; dw_p *= frf; }
          if (reflect) {
            uz = -uz;
            if (want_ri) { s_ri += 1.0 / ri; }
            continue;
          }
          if (want_ri) { s_ri -= 1.0 / (1.0 - ri); }
          if (!trans) { escaped = true; }
          break;
        }
        x1 = x + ux * s;
      } else {
        var hit: bool;
        if (wst == 0.0) { hit = ux < 0.0 && x + ux * s < 0.0; }
        else { hit = x - s <= jl((z + s), p) * wst; }
        var outer = FC(BIG, false);
        if (hit) { outer = first_change(x, z, ux, uz, true, s, p, wst); }
        if (stair_gap) {
          let tmax = min(s + ep(x, z), outer.t);
          var gap0 = gap_b0;
          var gap1 = gap_b1;
          if (ci == 0u) { gap0 = gap_a0; gap1 = gap_a1; }
          let reach_in = x + max(ux, 0.0) * tmax - jl((z + min(uz, 0.0) * tmax), p) * wst;
          let reach_out = x + min(ux, 0.0) * tmax - jl((z + max(uz, 0.0) * tmax), p) * wst;
          var face = GapHit(false, 0.0, false);
          if (!(reach_in + ep(x, z) < gap0 || reach_out - ep(x, z) >= gap1)) {
            face = gap_face(ci, x, z, ux, uz, false, tmax, p, wst);
          }
          if (face.found) {
            x += ux * face.t;
            z += uz * face.t;
            y += uy * face.t;
            let reflect = fres();
            if (anc) { w *= frf; dw_l *= frf; dw_p *= frf; }
            if (reflect) {
              if (face.riser) { ux = -ux; } else { uz = -uz; }
              if (want_ri) { s_ri += 1.0 / ri; }
            } else if (want_ri) {
              s_ri -= 1.0 / (1.0 - ri);
            }
            if (face.riser) {
              if (ux > 0.0) { x += ep(x, z); } else { x -= ep(x, z); }
            } else {
              if (uz > 0.0) { z += ep(x, z); } else { z -= ep(x, z); }
            }
            continue;
          }
        }
        if (hit && outer.t < BIG) {
          x += ux * outer.t;
          z += uz * outer.t;
          y += uy * outer.t;
          let reflect = fres();
          if (anc) { w *= frf; dw_l *= frf; dw_p *= frf; }
          if (reflect) {
            if (outer.riser) { ux = -ux; x += ep(x, z); } else { uz = -uz; z -= ep(x, z); }
            if (want_ri) { s_ri += 1.0 / ri; }
            continue;
          }
          if (want_ri) { s_ri -= 1.0 / (1.0 - ri); }
          x += ux * ep(x, z);
          z += uz * ep(x, z);
          y += uy * ep(x, z);
          inside = false;
          continue;
        }
        x1 = x + ux * s;
        z1 = z + uz * s;
      }
      // end of the flight
      y += uy * s;
      var stair_pass = false;
      if (plane == 1 || plane == 2) {
        x = x1;
        z = z1;
        var rr = r_loo;
        var want_d = want_rp;
        if (plane == 1) { rr = r_lay; want_d = want_rl; }
        var reflected = false;
        if (anc) {
          var q = r0_loo;
          if (plane == 1) { q = r0_lay; }
          reflected = q > 0.0 && rnd() < q;
          var f = (1.0 - rr) / (1.0 - q);
          var dq = -1.0 / (1.0 - q);
          if (reflected) { f = rr / q; dq = 1.0 / q; }
          if (reflected) {
            if (plane == 1) { uz = -uz; } else if (top_mode) { uy = -uy; } else { ux = -ux; }
          }
          if (plane == 1) {
            var add = 0.0;
            if (want_rl) { add = w * dq; }
            dw_l = dw_l * f + add;
            dw_p *= f;
          } else {
            var add = 0.0;
            if (want_rp) { add = w * dq; }
            dw_p = dw_p * f + add;
            dw_l *= f;
          }
          w *= f;
          lr *= f;
        } else {
          reflected = rr > 0.0 && rnd() < rr;
          var dw = dw_p;
          if (plane == 1) { dw = dw_l; }
          if (reflected) {
            if (plane == 1) { uz = -uz; } else if (top_mode) { uy = -uy; } else { ux = -ux; }
            if (want_d) { dw += w / rr; }
          } else if (want_d) {
            dw -= w / (1.0 - rr);
          }
          if (plane == 1) { dw_l = dw; } else { dw_p = dw; }
        }
        if (plane == 1) {
          if (uz > 0.0) { z += ep(x, z); } else { z -= ep(x, z); }
        } else if (top_mode) {
          if (uy > 0.0) { y += ep(y, 0.0); } else { y -= ep(y, 0.0); }
        } else {
          if (ux > 0.0) { x += ep(x, z); } else { x -= ep(x, z); }
        }
        if (!(plane == 1 && !reflected && !top_mode && wst > 0.0)) { continue; }
        x1 = x;
        z1 = z;
        stair_pass = true;
      }
      let cut_b = plane == 3 || stair_pass;
      if (plane == 3) {
        if (b_sel == top_mode) { x1 += b_sign * ep(x1, z1); } else { z1 += b_sign * ep(x1, z1); }
      }
      var j1 = 0.0;
      var d1: f32;
      if (top_mode) { d1 = z1; } else { j1 = jl(z1, p); d1 = x1 - j1 * wst; }
      var sel_e = z1;
      if (top_mode) { sel_e = x1; }
      var li = upper;
      if (sel_e < split) { li = 0u; }
      var k1 = region_of(li, d1);
      var fx = x1;
      var fz = z1;
      var fd = d1;
      let n1 = lays[li].n;
      if (!stair_gap && k1 != k && li == ci && k1 < nci && l_kind(ci, k1) == R_FREE && l_kind(ci, k) != R_FREE) {
        let reflect = fres();
        if (anc) { w *= frf; dw_l *= frf; dw_p *= frf; }
        if (reflect) {
          var bd = l_start(ci, k);
          if (k1 > k) { bd = l_end(ci, k); }
          if (top_mode) {
            fz = 2.0 * bd - z1;
            uz = -uz;
          } else {
            fx = 2.0 * (j1 * wst + bd) - x1;
            ux = -ux;
          }
          if (top_mode) { fd = fz; } else { fd = fx - j1 * wst; }
          k1 = region_of(ci, fd);
          if (want_ri) { s_ri += 1.0 / ri; }
        } else if (want_ri) {
          s_ri -= 1.0 / (1.0 - ri);
        }
      }
      if (k1 >= n1) {
        let bd = l_end(li, n1 - 1u);
        if (trans) { escaped = true; break; }
        let term = lays[li].term;
        if (term == 1) { break; }
        let refl = lays[li].term_r;
        if (term == 2 && lam_weight) {
          if (refl <= 0.0) { break; }
          w *= refl; dw_l *= refl; dw_p *= refl;
          if (want_lam) { s_lam += 1.0 / refl; }
        } else {
          if (rnd() >= refl) { break; }
          if (term == 2 && want_lam) { s_lam += 1.0 / refl; }
        }
        if (term == 0) {
          if (lays[li].term_flag && want_rb) { s_rb += 1.0 / refl; }
          if (top_mode) {
            fz = 2.0 * bd - z1;
            uz = -uz;
            fd = fz;
          } else {
            fx = 2.0 * (j1 * wst + bd) - x1;
            ux = -ux;
            fd = fx - j1 * wst;
          }
        } else {
          let cc = sqrt(rnd());
          let ss = sqrt(1.0 - cc * cc);
          let ph = TWO_PI * rnd() - PI;
          let sin_p = sin(ph);
          let cos_p = cos(ph);
          if (top_mode) {
            fz = bd - ep(x1, z1);
            uz = -cc;
            ux = ss * cos_p;
          } else {
            fx = j1 * wst + bd - ep(x1, z1);
            ux = -cc;
            uz = ss * cos_p;
          }
          uy = ss * sin_p;
          x = fx;
          z = fz;
          continue;
        }
        k1 = region_of(li, fd);
        if (k1 >= n1) {
          x = fx;
          z = fz;
          continue;
        }
      }
      x = fx;
      z = fz;
      var tk = tk_b;
      if (li == 0u) { tk = tk_a; }
      if (tail_on && k1 != k && k1 >= 1u && l_kind(li, k1) == R_SOLID && i32(k1) == tk) {
        var ud0 = ux;
        if (top_mode) { ud0 = uz; }
        let o_tl = o_tail[li];
        let nn = mta[o_tl];
        if (nn > 0u && ud0 > 0.0) {
          let o_mu = mta[o_tl + 1u];
          let o_w = mta[o_tl + 2u];
          let o_edge = mta[o_tl + 3u];
          let o_cq = mta[o_tl + 4u];
          let o_r = mta[o_tl + 5u];
          let t0 = (fd - l_start(li, k1)) / ud0;
          x -= ux * t0;
          z -= uz * t0;
          y -= uy * t0;
          var j0 = 0u;
          while (j0 + 1u < nn && inp[o_mu + j0 + 1u] < ud0) { j0 += 1u; }
          var j0s = i32(j0) - 1;
          j0s = max(j0s, 0);
          j0s = min(j0s, max(i32(nn) - 4, 0));
          let jb = u32(j0s);
          let jn = min(nn, 4u);
          var wt = array<f32, 4>(0.0, 0.0, 0.0, 0.0);
          for (var a = 0u; a < jn; a++) {
            var lg = 1.0;
            for (var b = 0u; b < jn; b++) {
              if (b != a) {
                lg *= (ud0 - inp[o_mu + jb + b]) / (inp[o_mu + jb + a] - inp[o_mu + jb + b]);
              }
            }
            wt[a] = lg;
          }
          var rtot = 0.0;
          for (var i = 0u; i < nn; i++) { rtot += max(tail_col(o_r, nn, i, jb, jn, wt), 0.0); }
          if (!(rtot > 0.0)) { break; }
          let xi = rnd();
          var ii = 0u;
          while (ii < nn - 1u && xi >= inp[o_cq + ii]) { ii += 1u; }
          let qi = inp[o_w + ii];
          let f = max(tail_col(o_r, nn, ii, jb, jn, wt), 0.0) / qi;
          w *= f; dw_l *= f; dw_p *= f;
          if (!(w > 0.0)) { break; }
          let e0 = inp[o_edge + ii];
          let e1 = inp[o_edge + ii + 1u];
          let mo = e0 + rnd() * (e1 - e0);
          let sn = sqrt(max(1.0 - mo * mo, 0.0));
          let phh = TWO_PI * rnd() - PI;
          let sin_ph = sin(phh);
          let cos_ph = cos(phh);
          uy = sn * sin_ph;
          if (top_mode) {
            uz = -mo;
            ux = sn * cos_ph;
            z = l_start(li, k1) - ep(x, z);
          } else {
            ux = -mo;
            uz = sn * cos_ph;
            x = j1 * wst + l_start(li, k1) - ep(x, z);
            z = jl(z, p) * p + p * rnd();
          }
          continue;
        }
      }
      if (l_kind(li, k1) == R_FREE || cut_b) { continue; }
      var m: u32;
      var scale = 1.0;
      let ty = l_kind(li, k1);
      if (ty == R_SOLID) {
        m = l_mat(li, k1);
      } else {
        var o_st = o_far;
        if (ty == R_MAIN) { o_st = o_stack; }
        var zz: f32;
        if (top_mode) {
          var dd = fd - l_start(li, k1);
          if (ty == R_MAIN) { dd = fd; }
          zz = p - layer_rem(dd, p);
          if (zz >= p) { zz = p * 0.999999; }
        } else {
          zz = z - jl(z, p) * p;
        }
        m = stack_mat(o_st, zz);
        if (ty == R_FAR) { scale = l_scale(li, k1); }
      }
      let mue = scale * inp[o_mut + m];
      var mue0 = mue;
      if (anc) { mue0 = scale * inp[o_amut + m]; }
      if (rnd() * mumax > mue0) {
        if (anc) {
          let f = (mumax - mue) / (mumax - mue0);
          w *= f; lr *= f; dw_l *= f; dw_p *= f;
        }
        if (want_mut && mue > 0.0) { s_mut[m] -= scale / (mumax - mue); }
        continue;
      }
      if (anc) {
        let f = mue / mue0;
        w *= f; lr *= f; dw_l *= f; dw_p *= f;
      }
      if (want_mut) { s_mut[m] += 1.0 / inp[o_mut + m]; }
      let a = inp[o_alb + m];
      if (a <= 0.0) { break; }
      w *= a; dw_l *= a; dw_p *= a;
      if (want_alb) { s_alb[m] += 1.0 / a; }
      if (w < 1e-3 * wgt) {
        if (rnd() < 0.1) {
          w *= 10.0; dw_l *= 10.0; dw_p *= 10.0;
        } else {
          break;
        }
      }
      let gm = inp[o_gg + m];
      let v = hg(ux, uy, uz, gm);
      if (want_g) { s_g[m] += hg_score(v.w, gm); }
      // renormalised: f32 rounding (and the trig of some GPUs) would otherwise let the direction drift off the sphere
      let inv = inverseSqrt(v.x * v.x + v.y * v.y + v.z * v.z);
      ux = v.x * inv;
      uy = v.y * inv;
      uz = v.z * inv;
    }
    if (cv && want_any) {
      var we = 0.0;
      if (escaped) { we = w; }
      let wl = wgt * lr;
      for (var q = 0u; q < NB; q++) {
        var sc = s_ri;
        if (q < NM) { sc = s_mut[q]; } else if (q < 2u * NM) { sc = s_g[q - NM]; }
        if (sc == 0.0) { continue; }
        cv_u[q] += wl * sc;
        cv_a[q] += we * wl * sc * sc;
        cv_b[q] += wl * wl * sc * sc;
      }
    }
    lr_s += lr;
    lr_s2 += lr * lr;
    s_gg += wgt * wgt;
    if (escaped) {
      s_ww += w * w;
      s_wg += w * wgt;
      tot += w;
      if (want_any) {
        for (var q = 0u; q < NM; q++) {
          t_mut[q] += w * s_mut[q];
          t_alb[q] += w * s_alb[q];
          t_g[q] += w * s_g[q];
        }
        t_ri += w * s_ri;
        t_rb += w * s_rb;
        t_lam += w * s_lam;
        t_rl += dw_l;
        t_rp += dw_p;
      }
    }
  }
  let o = tid * STRIDE;
  acc[o] = tot; acc[o + 1u] = norm; acc[o + 2u] = s_ww; acc[o + 3u] = s_wg; acc[o + 4u] = s_gg;
  acc[o + 5u] = f32(steps); acc[o + 6u] = lr_s; acc[o + 7u] = lr_s2; acc[o + 8u] = f32(n_ent);
  acc[o + 9u] = t_ri; acc[o + 10u] = t_rb; acc[o + 11u] = t_lam; acc[o + 12u] = t_rl; acc[o + 13u] = t_rp;
  acc[o + 14u] = 0.0; acc[o + 15u] = 0.0;
  for (var q = 0u; q < NM; q++) {
    acc[o + 16u + q] = t_mut[q];
    acc[o + 16u + NM + q] = t_alb[q];
    acc[o + 16u + 2u * NM + q] = t_g[q];
  }
  for (var q = 0u; q < NB; q++) {
    acc[o + 16u + 3u * NM + q] = cv_u[q];
    acc[o + 16u + 3u * NM + NB + q] = cv_a[q];
    acc[o + 16u + 3u * NM + 2u * NB + q] = cv_b[q];
  }
}
`;
};

/**
 * Sum over the threads of the partial tallies of one run (one workgroup per tally): each lane adds its strided share
 * with a two-sum compensation, lane 0 combines the 64 lanes the same way. The result is the pair (sum, error term),
 * which the host adds in doubles. Uniform: threads, stride, output offset (in tallies).
 */
export function reduceWgsl(): string {
  return `
@group(0) @binding(0) var<storage, read> acc: array<f32>;
@group(0) @binding(1) var<storage, read_write> outp: array<f32>;
@group(0) @binding(2) var<uniform> rc: vec4<u32>; // threads, stride, out offset, 0

var<workgroup> sh_hi: array<f32, 64>;
var<workgroup> sh_lo: array<f32, 64>;

@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) wg: vec3<u32>, @builtin(local_invocation_index) li: u32) {
  let i = wg.x;
  var hi = 0.0;
  var lo = 0.0;
  for (var t = li; t < rc.x; t += 64u) {
    let v = acc[t * rc.y + i];
    let s = hi + v;
    let bb = s - hi;
    lo += (hi - (s - bb)) + (v - bb);
    hi = s;
  }
  sh_hi[li] = hi;
  sh_lo[li] = lo;
  workgroupBarrier();
  if (li == 0u) {
    var h = 0.0;
    var l = 0.0;
    for (var k = 0u; k < 64u; k++) {
      let v = sh_hi[k];
      let s = h + v;
      let bb = s - h;
      l += (h - (s - bb)) + (v - bb) + sh_lo[k];
      h = s;
    }
    let o = (rc.z + i) * 2u;
    outp[o] = h;
    outp[o + 1u] = l;
  }
}
`;
}
