// WebGPU spike (not shipped): value-only port of runKernel (app/src/lib/lightmodel/v2/kernel.ts) for one channel and
// one geometry. Supported: face mode (any theta, psi), top and transmit modes, the backing chain (solid, cavity,
// infill) with mirror, escape or lambert terminal (roulette or weighted). Not ported: windows, z-cores, gradients.
// One invocation traces `per_thread` photons; each workgroup writes five partial sums, summed in f64 on the CPU.
// Same per-photon RNG stream as the CPU kernel (xoshiro128** reseeded by splitmix32 per photon, u32 arithmetic);
// random() keeps the top 24 bits so it is exact in f32 and never 1.0. EPS is a uniform: 1e-9 mm (the CPU value) is
// below f32 resolution at 1 mm, so the spike uses 1e-5 mm (see gpu-acceleration.md, f32 evidence).

const TWO_PI: f32 = 6.283185307179586;
const INF: f32 = 1e30;
const R_MAIN: u32 = 0u;
const R_FREE: u32 = 1u;
const R_SOLID: u32 = 2u;
const R_FAR: u32 = 3u;
const MAX_STEPS: u32 = 400000u;
const WG: u32 = 64u;

struct Params {
  n_photons: u32, base: u32, top: u32, trans: u32,
  n_stack: u32, n_far: u32, n_reg: u32, term: u32,
  P: f32, wst: f32, L: f32, nx: f32,
  nz: f32, tx: f32, tz: f32, cps: f32,
  sps: f32, ri: f32, mumax: f32, term_r: f32,
  sin2: f32, eps: f32, x_lo: f32, x_hi: f32,
  lam_weight: u32, per_thread: u32, n_threads: u32, _pad: u32,
}
struct Region { start: f32, stop: f32, scale: f32, kind: u32, mat: u32, _a: u32, _b: u32, _c: u32 }
struct Sub { z: f32, mat: u32 }

@group(0) @binding(0) var<uniform> prm: Params;
@group(0) @binding(1) var<storage, read> mats: array<vec4<f32>>; // mu_t, albedo, g, unused
@group(0) @binding(2) var<storage, read> regs: array<Region>;
@group(0) @binding(3) var<storage, read> stk: array<Sub>;
@group(0) @binding(4) var<storage, read> far: array<Sub>;
@group(0) @binding(5) var<storage, read_write> partial: array<f32>; // 5 per workgroup: tot, norm, sWW, sWG, sGG

var<private> rs: vec4<u32>;
var<private> fc: u32;
var<workgroup> red: array<array<f32, 5>, WG>;

fn reseed(seed: u32) {
  var x = seed;
  for (var i = 0u; i < 4u; i++) {
    x = x + 0x9e3779b9u;
    var z = x ^ (x >> 16u);
    z = z * 0x21f0aaadu;
    z = z ^ (z >> 15u);
    z = z * 0x735a2d97u;
    rs[i] = z ^ (z >> 15u);
  }
  if ((rs.x | rs.y | rs.z | rs.w) == 0u) { rs.x = 1u; }
}

fn rnd() -> f32 {
  let s1 = rs.y;
  var m = s1 * 5u;
  m = (m << 7u) | (m >> 25u);
  let r = m * 9u;
  let t = s1 << 9u;
  rs.z = rs.z ^ rs.x;
  rs.w = rs.w ^ s1;
  rs.y = rs.y ^ rs.z;
  rs.x = rs.x ^ rs.w;
  rs.z = rs.z ^ t;
  rs.w = (rs.w << 11u) | (rs.w >> 21u);
  return f32(r >> 8u) * (1.0 / 16777216.0);
}

fn region_of(d: f32) -> u32 {
  for (var k = 0u; k < prm.n_reg; k++) { if (d < regs[k].stop) { return k; } }
  return prm.n_reg;
}

fn mat_main(zz: f32) -> u32 {
  for (var k = 0u; k < prm.n_stack; k++) { if (zz < stk[k].z) { return stk[k].mat; } }
  return stk[prm.n_stack - 1u].mat;
}

fn mat_far(zz: f32) -> u32 {
  for (var k = 0u; k < prm.n_far; k++) { if (zz < far[k].z) { return far[k].mat; } }
  return far[prm.n_far - 1u].mat;
}

// Henyey-Greenstein scatter of direction u.
fn hg(u: vec3<f32>, gg: f32) -> vec3<f32> {
  let xi = rnd();
  var ct: f32;
  if (abs(gg) < 1e-3) { ct = 2.0 * xi - 1.0; } else {
    let t = (1.0 - gg * gg) / (1.0 - gg + 2.0 * gg * xi);
    ct = (1.0 + gg * gg - t * t) / (2.0 * gg);
  }
  ct = clamp(ct, -1.0, 1.0);
  let st = sqrt(1.0 - ct * ct);
  let ph = TWO_PI * rnd();
  let cp = cos(ph);
  let sp = sin(ph);
  if (abs(u.z) > 0.99999) { return vec3<f32>(st * cp, st * sp, ct * sign(u.z)); }
  let d = sqrt(1.0 - u.z * u.z);
  return vec3<f32>(
    (st * (u.x * u.z * cp - u.y * sp)) / d + u.x * ct,
    (st * (u.y * u.z * cp + u.x * sp)) / d + u.y * ct,
    -st * cp * d + u.z * ct);
}

// Staircase solid/void change along the ray (kernel.ts firstChange). fc = 1 riser, 2 tread.
fn first_change(x: f32, z: f32, ux: f32, uz: f32, inside: bool, tmax: f32) -> f32 {
  let P = prm.P;
  let w = prm.wst;
  if (w == 0.0) {
    if ((inside && ux < 0.0) || (!inside && ux > 0.0)) {
      let tw = max(-x / ux, 0.0);
      if (tw <= tmax) { fc = 1u; return tw; }
    }
    return INF;
  }
  var t = 0.0;
  var cx = x;
  var cz = z;
  for (var g = 0; g < 600; g++) {
    let j = floor(cz / P);
    var tLay = INF;
    if (uz > 0.0) { tLay = ((j + 1.0) * P - cz) / uz; } else if (uz < 0.0) { tLay = (j * P - cz) / uz; }
    tLay = max(tLay, 0.0);
    var tw = INF;
    if (ux != 0.0) { tw = (j * w - cx) / ux; }
    if (inside) {
      if (ux < 0.0 && tw <= tLay) {
        let tt = t + max(tw, 0.0);
        if (tt > tmax) { return INF; }
        fc = 1u;
        return tt;
      }
      if (uz > 0.0 && cx + ux * tLay < (j + 1.0) * w) {
        let tt = t + tLay;
        if (tt > tmax) { return INF; }
        fc = 2u;
        return tt;
      }
    } else {
      if (ux > 0.0 && tw <= tLay) {
        let tt = t + max(tw, 0.0);
        if (tt > tmax) { return INF; }
        fc = 1u;
        return tt;
      }
      if (uz < 0.0 && cx + ux * tLay >= (j - 1.0) * w) {
        let tt = t + tLay;
        if (tt > tmax) { return INF; }
        fc = 2u;
        return tt;
      }
    }
    if (tLay >= INF || t + tLay > tmax) { return INF; }
    t += tLay;
    cx += ux * tLay;
    if (uz > 0.0) { cz += uz * tLay + prm.eps; } else { cz += uz * tLay - prm.eps; }
  }
  return INF;
}

// One photon: returns (tally weight w if escaped else 0, entry weight wgt, entered 0/1).
fn photon(it: u32) -> vec3<f32> {
  let EPS = prm.eps;
  let P = prm.P;
  let wst = prm.wst;
  let top = prm.top == 1u;
  let trans = prm.trans == 1u;
  let nx = prm.nx;
  let nz = prm.nz;
  reseed(prm.base + (it + 1u) * 0x9e3779b1u);
  let s2 = prm.sin2 * rnd();
  let c0 = sqrt(1.0 - s2);
  let r0 = sqrt(s2);
  let ph0 = TWO_PI * rnd();
  var u: vec3<f32>;
  var x: f32;
  var z: f32;
  var wgt: f32;
  var inside: bool;
  if (top) {
    let ax = r0 * cos(ph0);
    u = vec3<f32>(ax * prm.cps + c0 * prm.sps, r0 * sin(ph0), -ax * prm.sps + c0 * prm.cps);
    if (u.z <= 1e-6) { return vec3<f32>(0.0, 0.0, 0.0); }
    wgt = u.z / c0;
    x = prm.x_lo + (prm.x_hi - prm.x_lo) * rnd();
    z = 0.0;
    inside = true;
  } else {
    let at = r0 * cos(ph0);
    let bn = c0 * prm.cps - at * prm.sps;
    let bt = c0 * prm.sps + at * prm.cps;
    if (bn <= 1e-6) { return vec3<f32>(0.0, 0.0, 0.0); }
    wgt = bn / c0;
    u = vec3<f32>(-bn * nx + bt * prm.tx, r0 * sin(ph0), -bn * nz + bt * prm.tz);
    let s0 = rnd() * prm.L;
    x = prm.tx * s0 + nx * 1e-4;
    z = P + prm.tz * s0 + nz * 1e-4;
    inside = false;
  }
  var w = wgt;
  var escaped = false;
  for (var step = 0u; step < MAX_STEPS; step++) {
    if (!inside) {
      let h = x * nx + (z - P) * nz;
      let dn = u.x * nx + u.z * nz;
      var tmax = 1e3;
      if (dn > 0.0) { tmax = select(0.0, -h / dn, h < 0.0); }
      let tc = first_change(x, z, u.x, u.z, false, tmax);
      if (tc >= INF) {
        if (dn > 0.0 && !trans) { escaped = true; }
        break;
      }
      x += u.x * (tc + EPS);
      z += u.z * (tc + EPS);
      inside = true;
      continue;
    }
    var d: f32;
    if (top) { d = z; } else { d = x - floor(z / P) * wst; }
    let k = region_of(d);
    if (k < prm.n_reg && regs[k].kind == R_FREE) {
      let uu = select(u.x, u.z, top);
      if (uu == 0.0) { break; }
      let bd = select(regs[k].start, regs[k].stop, uu > 0.0);
      let t = (bd - d) / uu;
      x += u.x * t;
      z += u.z * t;
      let e = select(-EPS, EPS, uu > 0.0);
      if (top) { z += e; } else { x += e; }
      continue;
    }
    let s = -log(1.0 - rnd()) / prm.mumax;
    var x1: f32;
    var z1: f32;
    if (top) {
      z1 = z + u.z * s;
      if (z1 < 0.0) {
        let tt = -z / u.z;
        x += u.x * tt;
        z = 0.0;
        if (rnd() < prm.ri) { u.z = -u.z; continue; }
        if (!trans) { escaped = true; }
        break;
      }
      x1 = x + u.x * s;
    } else {
      var hit = false;
      if (wst == 0.0) { hit = u.x < 0.0 && x + u.x * s < 0.0; } else { hit = x - s <= floor((z + s) / P) * wst; }
      if (hit) {
        let tc = first_change(x, z, u.x, u.z, true, s);
        if (tc < INF) {
          x += u.x * tc;
          z += u.z * tc;
          let riser = fc == 1u;
          if (rnd() < prm.ri) {
            if (riser) { u.x = -u.x; x += EPS; } else { u.z = -u.z; z -= EPS; }
            continue;
          }
          x += u.x * EPS;
          z += u.z * EPS;
          inside = false;
          continue;
        }
      }
      x1 = x + u.x * s;
      z1 = z + u.z * s;
    }
    var j1 = 0.0;
    var d1: f32;
    if (top) { d1 = z1; } else { j1 = floor(z1 / P); d1 = x1 - j1 * wst; }
    var k1 = region_of(d1);
    var fx = x1;
    var fz = z1;
    var fd = d1;
    if (k1 != k && k1 < prm.n_reg && regs[k1].kind == R_FREE && (k >= prm.n_reg || regs[k].kind != R_FREE)) {
      // medium -> free gap: Fresnel reflection at the boundary plane
      if (rnd() < prm.ri) {
        let bd = select(regs[k].start, regs[k].stop, k1 > k);
        if (top) { fz = 2.0 * bd - z1; u.z = -u.z; fd = fz; } else { fx = 2.0 * (j1 * wst + bd) - x1; u.x = -u.x; fd = fx - j1 * wst; }
        k1 = region_of(fd);
      }
    }
    if (k1 >= prm.n_reg) {
      let bd = regs[prm.n_reg - 1u].stop;
      if (trans) { escaped = true; break; }
      if (prm.term == 1u) { break; }
      let refl = prm.term_r;
      if (prm.term == 2u && prm.lam_weight == 1u) {
        if (refl <= 0.0) { break; }
        w *= refl;
      } else if (rnd() >= refl) { break; }
      if (prm.term == 0u) {
        if (top) { fz = 2.0 * bd - z1; u.z = -u.z; fd = fz; } else { fx = 2.0 * (j1 * wst + bd) - x1; u.x = -u.x; fd = fx - j1 * wst; }
      } else {
        let cc = sqrt(rnd());
        let ss = sqrt(1.0 - cc * cc);
        let pp = TWO_PI * rnd();
        if (top) { fz = bd - EPS; u.z = -cc; u.x = ss * cos(pp); } else { fx = j1 * wst + bd - EPS; u.x = -cc; u.z = ss * cos(pp); }
        u.y = ss * sin(pp);
        x = fx;
        z = fz;
        continue;
      }
      k1 = region_of(fd);
      if (k1 >= prm.n_reg) { x = fx; z = fz; continue; }
    }
    x = fx;
    z = fz;
    let ty = regs[k1].kind;
    if (ty == R_FREE) { continue; }
    var m: u32;
    var scale = 1.0;
    if (ty == R_SOLID) { m = regs[k1].mat; } else {
      var zz: f32;
      if (top) {
        let dd = select(fd - regs[k1].start, fd, ty == R_MAIN);
        zz = P - (dd % P);
        if (zz >= P) { zz = P * 0.999999; }
      } else { zz = z - floor(z / P) * P; }
      if (ty == R_MAIN) { m = mat_main(zz); } else { m = mat_far(zz); scale = regs[k1].scale; }
    }
    let mt = mats[m];
    let mue = scale * mt.x;
    if (rnd() * prm.mumax > mue) { continue; }
    let a = mt.y;
    if (a <= 0.0) { break; }
    w *= a;
    if (w < 1e-3 * wgt) {
      if (rnd() < 0.1) { w *= 10.0; } else { break; }
    }
    // renormalise: on SwiftShader the direction drifts off unit length over ~150 scatterings (skin_over_W read
    // 0.2 % low without this; with it the run matches the CPU kernel on the same random stream)
    u = normalize(hg(u, mt.z));
  }
  return vec3<f32>(select(0.0, w, escaped), wgt, 1.0);
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(local_invocation_index) li: u32,
        @builtin(workgroup_id) wid: vec3<u32>) {
  var acc = array<f32, 5>(0.0, 0.0, 0.0, 0.0, 0.0);
  for (var q = 0u; q < prm.per_thread; q++) {
    let it = gid.x + q * prm.n_threads;
    if (it >= prm.n_photons) { break; }
    let r = photon(it);
    if (r.z == 0.0) { continue; }
    acc[1] += r.y;
    acc[4] += r.y * r.y;
    if (r.x > 0.0) {
      acc[0] += r.x;
      acc[2] += r.x * r.x;
      acc[3] += r.x * r.y;
    }
  }
  for (var c = 0; c < 5; c++) { red[li][c] = acc[c]; }
  workgroupBarrier();
  for (var off = WG / 2u; off > 0u; off = off / 2u) {
    if (li < off) { for (var c = 0; c < 5; c++) { red[li][c] += red[li + off][c]; } }
    workgroupBarrier();
  }
  if (li == 0u) { for (var c = 0u; c < 5u; c++) { partial[wid.x * 5u + c] = red[0][c]; } }
}
