//! Photon loop of the reciprocal Monte Carlo kernel v2. The physics, geometry and estimators are described in
//! src/lib/lightmodel/v2/kernel.ts, which prepares the input and turns the tallies into the result. Build with
//! `node wasm/build.mjs` (from app/).
//!
//! Memory contract with kernel.ts: `arena(len)` returns room for `len` doubles; the caller writes the input
//! (header, then the arrays, in the order `trace` reads them) and calls `run()`, which returns the address of the
//! tallies.

#![allow(static_mut_refs)]

const TWO_PI: f64 = std::f64::consts::PI * 2.0;
const EPS: f64 = 1e-9;
const MAX_STEPS: u32 = 400_000;

const R_FREE: i32 = 1;
const R_SOLID: i32 = 2;
const R_MAIN: i32 = 0;
const R_FAR: i32 = 3;

const HEADER: usize = 32;

// flag bits (kernel.ts, same order)
const TOP: u32 = 1;
const TRANS: u32 = 1 << 1;
const W_ANY: u32 = 1 << 2;
const W_MUT: u32 = 1 << 3;
const W_ALB: u32 = 1 << 4;
const W_G: u32 = 1 << 5;
const W_RI: u32 = 1 << 6;
const W_RB: u32 = 1 << 7;
const W_LAM: u32 = 1 << 8;
const W_RL: u32 = 1 << 9;
const W_RP: u32 = 1 << 10;
const LAM_WEIGHT: u32 = 1 << 11;
const LAY_ON: u32 = 1 << 12;
const LOO_ON: u32 = 1 << 13;
const ANCHOR: u32 = 1 << 14;
const TAIL_ON: u32 = 1 << 15;
const CV: u32 = 1 << 16;
const SAME_LAYOUT: u32 = 1 << 17;
/// Opt-in refracting surface (KernelInput.surface): Snell entry, angle-resolved Fresnel at the faces. Top mode only.
const SURF: u32 = 1 << 18;

/// xoshiro128** seeded via splitmix32, as `Rng` in ../src/lib/lightmodel/mc.ts.
struct Rng {
    s0: u32,
    s1: u32,
    s2: u32,
    s3: u32,
}
impl Rng {
    #[inline(always)]
    fn reseed(&mut self, seed: u32) {
        let mut x = seed;
        let mut sm = || {
            x = x.wrapping_add(0x9e37_79b9);
            let mut z = x ^ (x >> 16);
            z = z.wrapping_mul(0x21f0_aaad);
            z ^= z >> 15;
            z = z.wrapping_mul(0x735a_2d97);
            z ^ (z >> 15)
        };
        self.s0 = sm();
        self.s1 = sm();
        self.s2 = sm();
        self.s3 = sm();
        if (self.s0 | self.s1 | self.s2 | self.s3) == 0 {
            self.s0 = 1;
        }
    }
    /// in [0, 1)
    #[inline(always)]
    fn random(&mut self) -> f64 {
        let s1 = self.s1;
        let r = s1.wrapping_mul(5).rotate_left(7).wrapping_mul(9);
        let t = s1 << 9;
        self.s2 ^= self.s0;
        self.s3 ^= s1;
        self.s1 ^= self.s2;
        self.s0 ^= self.s3;
        self.s2 ^= t;
        self.s3 = self.s3.rotate_left(11);
        r as f64 / 4_294_967_296.0
    }
}

/// (sin, cos) of 2 pi u for u in [0, 1). The quadrant comes straight from u, so there is no argument reduction by pi
/// (a third of the time of the white-core rows in the library sin and cos); the polynomials are fdlibm's kernels on
/// [-pi/4, pi/4], good to one unit in the last place.
#[inline(always)]
fn sin_cos_turn(u: f64) -> (f64, f64) {
    let q = (4.0 * u + 0.5) as u32;
    let r = (u - f64::from(q) * 0.25) * TWO_PI;
    let z = r * r;
    let s = r + r
        * z
        * (-1.666_666_666_666_663_2e-1
            + z * (8.333_333_333_322_49e-3
                + z * (-1.984_126_982_985_795e-4
                    + z * (2.755_731_370_707_006_8e-6
                        + z * (-2.505_076_025_340_686_3e-8 + z * 1.589_690_995_211_55e-10)))));
    let c = 1.0 - 0.5 * z
        + z * z
            * (4.166_666_666_666_66e-2
                + z * (-1.388_888_888_887_411e-3
                    + z * (2.480_158_728_947_673e-5
                        + z * (-2.755_731_435_139_066_3e-7
                            + z * (2.087_572_321_298_175e-9 + z * -1.135_964_755_778_819_5e-11)))));
    match q & 3 {
        0 => (s, c),
        1 => (c, -s),
        2 => (-s, -c),
        _ => (-c, s),
    }
}

/// `a % b` (fmod, exact) without the library's bit-by-bit loop, which WebAssembly has no instruction to replace
/// (12-15 % of the top-view rows). The quotient is truncated, `q b` is formed without rounding error (Veltkamp and
/// Dekker's split, as there is no fused multiply-add), and a quotient rounded up to the next integer is corrected.
#[inline(always)]
fn layer_rem(a: f64, b: f64) -> f64 {
    let q = (a / b).trunc();
    // the split is exact for quotients far beyond any part's layer count
    if !(a >= 0.0 && q < 1e7) {
        return a % b;
    }
    let split = |v: f64| {
        let c = v * 134_217_729.0;
        let high = c - (c - v);
        (high, v - high)
    };
    let (qh, ql) = split(q);
    let (bh, bl) = split(b);
    let qb = q * b;
    let err = ((qh * bh - qb) + qh * bl + ql * bh) + ql * bl;
    let r = (a - qb) - err;
    if r < 0.0 {
        r + b
    } else {
        r
    }
}

/// Natural logarithm of x in (0, 1]: fdlibm's polynomial without the special cases (zero, subnormal, infinity) that
/// 1 - random() cannot produce. No faster than the library's when that is inlined, but with several copies of the
/// loop the compiler stopped inlining it (10 % of a top row), and this one always is.
#[inline(always)]
fn ln_unit(x: f64) -> f64 {
    let bits = x.to_bits();
    let high = (bits >> 32) as u32 & 0x000f_ffff;
    // halve the mantissa when it is above sqrt(2), so that it lies around 1
    let i = high.wrapping_add(0x95f64) & 0x10_0000;
    let k = ((bits >> 52) as i32 - 1023) + (i >> 20) as i32;
    let y = f64::from_bits((u64::from(high | (i ^ 0x3ff0_0000)) << 32) | (bits & 0xffff_ffff));
    let f = y - 1.0;
    let s = f / (2.0 + f);
    let z = s * s;
    let r = z
        * (6.666_666_666_666_735e-1
            + z * (3.999_999_999_940_942e-1
                + z * (2.857_142_874_366_239e-1
                    + z * (2.222_219_843_214_978_4e-1
                        + z * (1.818_357_216_161_805e-1
                            + z * (1.531_383_769_920_937_3e-1 + z * 1.479_819_860_511_658_6e-1))))));
    let half = 0.5 * f * f;
    f64::from(k) * std::f64::consts::LN_2 - (half - s * (half + r) - f)
}

/// JavaScript's ToInt32 for the non-negative values below 2^53 used here.
fn to_u32(x: f64) -> u32 {
    x as u64 as u32
}

/// Math.max(x, 0): NaN stays NaN.
#[inline(always)]
fn at_least_zero(x: f64) -> f64 {
    if x > 0.0 || x.is_nan() {
        x
    } else {
        0.0
    }
}

/// Unpolarised Fresnel reflectance of light inside a medium of index `n` meeting its surface to air at the inside
/// cosine `c` (> 0): total internal reflection (1) beyond the critical angle. Exactly 0 for n = 1.
fn fresnel_in(c: f64, n: f64) -> f64 {
    if n == 1.0 {
        return 0.0;
    }
    let s2 = (1.0 - c * c) * n * n;
    if s2 >= 1.0 {
        return 1.0;
    }
    let ct = (1.0 - s2).sqrt();
    let rs = (n * c - ct) / (n * c + ct);
    let rp = (c - n * ct) / (c + n * ct);
    0.5 * (rs * rs + rp * rp)
}

/// The same from air at the air-side cosine `ca`: equal to `fresnel_in` at the refracted inside cosine (reciprocity).
fn fresnel_air(ca: f64, n: f64) -> f64 {
    if n == 1.0 {
        return 0.0;
    }
    let ci = (1.0 - (1.0 - ca * ca) / (n * n)).sqrt();
    fresnel_in(ci, n)
}

struct Reader<'a> {
    data: &'a [f64],
    pos: usize,
}
impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> &'a [f64] {
        let s = &self.data[self.pos..self.pos + n];
        self.pos += n;
        s
    }
    fn one(&mut self) -> f64 {
        self.take(1)[0]
    }
}

struct Stack<'a> {
    mat: &'a [f64],
    zend: &'a [f64],
}
impl<'a> Stack<'a> {
    fn read(r: &mut Reader<'a>) -> Self {
        let n = r.one() as usize;
        Stack {
            mat: r.take(n),
            zend: r.take(n),
        }
    }
    #[inline(always)]
    fn mat_at(&self, zz: f64) -> usize {
        let n = self.mat.len();
        for k in 0..n {
            if zz < self.zend[k] {
                return self.mat[k] as usize;
            }
        }
        self.mat[n - 1] as usize
    }
}

/// One backing layout. `start` and `kind` have an extra entry at index `n` (NaN and -1): the TypeScript code can
/// look one past the last region, where a typed array reads `undefined`.
struct Layout<'a> {
    n: usize,
    term: i32,
    term_r: f64,
    term_flag: bool,
    /// terminal 4 (diffuser): share of the specular round trip that lands on the diffuser again (1: unbounded gap)
    term_x: f64,
    start: &'a [f64],
    end: &'a [f64],
    kind: &'a [f64],
    mat: &'a [f64],
    scale: &'a [f64],
    loops: &'a [f64],
}
impl<'a> Layout<'a> {
    fn read(r: &mut Reader<'a>) -> Self {
        let n = r.one() as usize;
        let term = r.one() as i32;
        let term_r = r.one();
        let term_x = r.one();
        Layout {
            n,
            term,
            term_r,
            term_flag: term_x != 0.0,
            term_x,
            start: r.take(n + 1),
            end: r.take(n),
            kind: r.take(n + 1),
            mat: r.take(n),
            scale: r.take(n),
            loops: r.take(n),
        }
    }
    #[inline(always)]
    fn region_of(&self, d: f64) -> usize {
        for k in 0..self.n {
            if d < self.end[k] {
                return k;
            }
        }
        self.n
    }
    #[inline(always)]
    fn kind(&self, k: usize) -> i32 {
        self.kind[k] as i32
    }
    /// Is region `k` a free gap? False past the last region.
    #[inline(always)]
    fn is_gap(&self, k: usize) -> bool {
        k < self.n && self.kind(k) == R_FREE
    }
    fn has_gap(&self) -> bool {
        (0..self.n).any(|k| self.is_gap(k))
    }
    /// The depth range that holds every gap; (infinity, -infinity) without one.
    fn gap_span(&self) -> (f64, f64) {
        (0..self.n)
            .filter(|&k| self.is_gap(k))
            .fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), k| {
                (a.min(self.start[k]), b.max(self.end[k]))
            })
    }
}

/// Staircase (theta < 90): every region boundary is a sawtooth like the outer surface. Layer j, z in [jP, (j+1)P),
/// holds depth d = x - j w, so a gap's faces are risers (normal along x) and the undersides and tops of the blocks
/// next to it (layer boundaries, normal along z). Returns the distance to the first face within `tmax` at which the
/// ray passes between a gap and anything else (`void` says which side it starts on), and true for a riser. Regions
/// with d < 0 count as not-gap: the outer surface is `first_change`'s.
#[allow(clippy::too_many_arguments)]
fn gap_face(
    l: &Layout,
    x: f64,
    z: f64,
    ux: f64,
    uz: f64,
    void: bool,
    tmax: f64,
    p: f64,
    w: f64,
) -> Option<(f64, bool)> {
    let mut j = (z / p).floor();
    let mut ta = 0.0;
    for layer in 0..600 {
        let tb = if uz > 0.0 {
            ((j + 1.0) * p - z) / uz
        } else if uz < 0.0 {
            (j * p - z) / uz
        } else {
            f64::INFINITY
        };
        // entering a layer shifts the depth frame by w: a face if the other side of the boundary differs
        if layer > 0 && l.is_gap(l.region_of(x + ux * ta - j * w)) != void {
            return Some((ta, false));
        }
        // the region edges crossed inside this layer, in the order of travel
        if ux != 0.0 {
            let end = tb.min(tmax);
            for q in 0..l.n {
                let i = if ux > 0.0 { q } else { l.n - 1 - q };
                let t = (j * w + l.end[i] - x) / ux;
                let beyond = if ux > 0.0 { i + 1 } else { i };
                if t > ta && t <= end && l.is_gap(beyond) != void {
                    return Some((t, true));
                }
            }
        }
        if !(tb <= tmax) {
            return None;
        }
        ta = tb;
        j += if uz > 0.0 { 1.0 } else { -1.0 };
    }
    None
}

/// Staircase mirror backing (theta < 90): the back of layer j is the riser x = j w + e (e: the end of the last region)
/// and the underside of the layer above, so the whole backing is the same sawtooth as the outer surface, offset by e. A
/// ray that starts in front of it meets either a back riser (normal along x) or, going down, a back tread (the
/// underside of the layer above, normal along z). Returns the distance to the first such face within `tmax` and true
/// for a riser. Depths d < 0 count as in front: the outer surface is `first_change`'s.
#[allow(clippy::too_many_arguments)]
fn back_face(
    e: f64,
    x: f64,
    z: f64,
    ux: f64,
    uz: f64,
    tmax: f64,
    p: f64,
    w: f64,
) -> Option<(f64, bool)> {
    let mut j = (z / p).floor();
    let mut ta = 0.0;
    for layer in 0..600 {
        let tb = if uz > 0.0 {
            ((j + 1.0) * p - z) / uz
        } else if uz < 0.0 {
            (j * p - z) / uz
        } else {
            f64::INFINITY
        };
        // entering a layer shifts the depth frame by w: a back tread if the new frame puts the point behind
        if layer > 0 && x + ux * ta - j * w >= e {
            return Some((ta, false));
        }
        // the back riser of this layer, crossed going deeper
        if ux > 0.0 {
            let t = (j * w + e - x) / ux;
            if t > ta && t <= tb.min(tmax) {
                return Some((t, true));
            }
        }
        if !(tb <= tmax) {
            return None;
        }
        ta = tb;
        j += if uz > 0.0 { 1.0 } else { -1.0 };
    }
    None
}

struct Tail<'a> {
    n: usize,
    mu: &'a [f64],
    w: &'a [f64],
    edge: &'a [f64],
    cq: &'a [f64],
    r: &'a [f64],
}
impl<'a> Tail<'a> {
    fn read(rd: &mut Reader<'a>) -> Option<Self> {
        let n = rd.one() as usize;
        if n == 0 {
            return None;
        }
        Some(Tail {
            n,
            mu: rd.take(n),
            w: rd.take(n),
            edge: rd.take(n + 1),
            cq: rd.take(n),
            r: rd.take(n * n),
        })
    }
}

/// Henyey-Greenstein scatter: the new direction and the scattering cosine.
#[inline(always)]
fn hg(ux: f64, uy: f64, uz: f64, gg: f64, rng: &mut Rng) -> (f64, f64, f64, f64) {
    let xi = rng.random();
    let mut ct = if gg.abs() < 1e-3 {
        2.0 * xi - 1.0
    } else {
        let t = (1.0 - gg * gg) / (1.0 - gg + 2.0 * gg * xi);
        (1.0 + gg * gg - t * t) / (2.0 * gg)
    };
    if ct > 1.0 {
        ct = 1.0;
    }
    if ct < -1.0 {
        ct = -1.0;
    }
    let st = (1.0 - ct * ct).sqrt();
    let (sp, cp) = sin_cos_turn(rng.random());
    if uz.abs() > 0.99999 {
        (st * cp, st * sp, ct * if uz > 0.0 { 1.0 } else { -1.0 }, ct)
    } else {
        let d = (1.0 - uz * uz).sqrt();
        (
            (st * (ux * uz * cp - uy * sp)) / d + ux * ct,
            (st * (uy * uz * cp + ux * sp)) / d + uy * ct,
            -st * cp * d + uz * ct,
            ct,
        )
    }
}

/// d log p_HG(ct; g) / dg.
fn hg_score(ct: f64, g: f64) -> f64 {
    let den = 1.0 + g * g - 2.0 * g * ct;
    (-2.0 * g) / (1.0 - g * g) - (3.0 * (g - ct)) / den
}

/// Distance along the ray to the next change between solid and void of the staircase (solid iff
/// x >= floor(z/P)*w), or infinity if none within tmax; true for a riser (normal along x), false for a tread.
#[allow(clippy::too_many_arguments)]
fn first_change(
    x: f64,
    z: f64,
    ux: f64,
    uz: f64,
    inside: bool,
    tmax: f64,
    p: f64,
    w: f64,
) -> (f64, bool) {
    const NONE: (f64, bool) = (f64::INFINITY, false);
    if w == 0.0 {
        if if inside { ux < 0.0 } else { ux > 0.0 } {
            let mut tw = -x / ux;
            if tw < 0.0 {
                tw = 0.0;
            }
            if tw <= tmax {
                return (tw, true);
            }
        }
        return NONE;
    }
    let mut t = 0.0;
    let mut cx = x;
    let mut cz = z;
    for _ in 0..600 {
        let j = (cz / p).floor();
        let mut t_lay = if uz > 0.0 {
            ((j + 1.0) * p - cz) / uz
        } else if uz < 0.0 {
            (j * p - cz) / uz
        } else {
            f64::INFINITY
        };
        if t_lay < 0.0 {
            t_lay = 0.0;
        }
        let tw = if ux != 0.0 {
            (j * w - cx) / ux
        } else {
            f64::INFINITY
        };
        if inside {
            if ux < 0.0 && tw <= t_lay {
                let tt = t + if tw < 0.0 { 0.0 } else { tw };
                return if tt > tmax { NONE } else { (tt, true) };
            }
            if uz > 0.0 && cx + ux * t_lay < (j + 1.0) * w {
                // from the start point: `t` lacks the EPS steps of the layers already crossed, and a short
                // distance would leave the photon on the near side of the boundary
                let tt = (((j + 1.0) * p - z) / uz).max(0.0);
                return if tt > tmax { NONE } else { (tt, false) };
            }
        } else {
            if ux > 0.0 && tw <= t_lay {
                let tt = t + if tw < 0.0 { 0.0 } else { tw };
                return if tt > tmax { NONE } else { (tt, true) };
            }
            if uz < 0.0 && cx + ux * t_lay >= (j - 1.0) * w {
                let tt = ((j * p - z) / uz).max(0.0);
                return if tt > tmax { NONE } else { (tt, false) };
            }
        }
        if t_lay == f64::INFINITY || t + t_lay > tmax {
            return NONE;
        }
        t += t_lay;
        cx += ux * t_lay;
        cz += uz * t_lay + if uz > 0.0 { EPS } else { -EPS };
    }
    NONE
}

static mut INPUT: Vec<f64> = Vec::new();
static mut OUTPUT: Vec<f64> = Vec::new();

/// Room for `len` doubles of input.
#[no_mangle]
pub extern "C" fn arena(len: usize) -> *mut f64 {
    unsafe {
        INPUT.clear();
        INPUT.resize(len, 0.0);
        INPUT.as_mut_ptr()
    }
}

/// Run the photons of the input in the arena; returns the tallies.
#[no_mangle]
pub extern "C" fn run() -> *const f64 {
    unsafe {
        // one copy of the loop per case, so that a feature that is off costs no branches
        let flags = INPUT[21] as u32;
        if flags & (LAY_ON | LOO_ON | ANCHOR) != 0 {
            trace::<false, true>(&INPUT, &mut OUTPUT);
        } else if flags & TOP == 0 {
            trace::<true, false>(&INPUT, &mut OUTPUT);
        } else {
            trace::<false, false>(&INPUT, &mut OUTPUT);
        }
        OUTPUT.as_ptr()
    }
}

/// `FACE_ONLY`: the input is known not to be a top; `EXTRAS`: interface planes or anchoring may be on.
fn trace<const FACE_ONLY: bool, const EXTRAS: bool>(input: &[f64], out: &mut Vec<f64>) {
    let mut rd = Reader {
        data: input,
        pos: 0,
    };
    let h = rd.take(HEADER);
    let n_photons = h[0] as u32;
    // the seed is `seed | 0` of the caller
    let seed = h[1] as i32 as u32;
    let ri = h[2];
    let mumax = h[3];
    let p = h[4];
    let cps = h[5];
    let sps = h[6];
    let split = h[7];
    let x_lo = h[8];
    let x_hi = h[9];
    let z_lo = h[10];
    let z_hi = h[11];
    let wst = h[12];
    let nx = h[13];
    let nz = h[14];
    let tx = h[15];
    let tz = h[16];
    let len = h[17];
    let lw = h[18];
    let r_lay = h[19];
    let r_loo = h[20];
    let flags = h[21] as u32;
    let nm = h[22] as usize;
    let tk_a = h[23] as i32;
    let tk_b = h[24] as i32;
    let ri0 = h[25];
    let r0_lay = h[26];
    let r0_loo = h[27];
    let sin2 = h[28];
    let nref = h[29];

    let mutt = rd.take(nm);
    let alb = rd.take(nm);
    let gg = rd.take(nm);
    let anc_mut = rd.take(nm);
    let stack = Stack::read(&mut rd);
    let far_stack = Stack::read(&mut rd);
    let lay_a = Layout::read(&mut rd);
    let lay_b = Layout::read(&mut rd);
    let tail_a = Tail::read(&mut rd);
    let tail_b = Tail::read(&mut rd);

    let has = |f: u32| flags & f != 0;
    let top_mode = !FACE_ONLY && has(TOP);
    let trans = has(TRANS);
    let want_any = has(W_ANY);
    let want_mut = has(W_MUT);
    let want_alb = has(W_ALB);
    let want_g = has(W_G);
    let want_ri = has(W_RI);
    let want_rb = has(W_RB);
    let want_lam = has(W_LAM);
    let want_rl = has(W_RL);
    let want_rp = has(W_RP);
    let lam_weight = has(LAM_WEIGHT);
    let lay_on = EXTRAS && has(LAY_ON);
    let loo_on = EXTRAS && has(LOO_ON);
    let any_plane = lay_on || loo_on;
    let anc = EXTRAS && has(ANCHOR);
    let tail_on = has(TAIL_ON);
    let cv = has(CV);
    let surf = top_mode && has(SURF);
    // a diffuser terminal (transmit): every arrival at the back scores, so the score is not the final weight
    let diff = trans && (lay_a.term == 4 || lay_b.term == 4);
    // index of the layout above the split: 0 when both selectors are the very same layout
    let upper: usize = if has(SAME_LAYOUT) { 0 } else { 1 };
    let layouts = [&lay_a, &lay_b];
    let layout_at = |sel: f64| -> usize {
        if sel < split {
            0
        } else {
            upper
        }
    };

    // sloped faces with a cavity: the gap's faces are traced exactly (gap_face)
    let stair_gap = !top_mode && wst > 0.0 && (lay_a.has_gap() || lay_b.has_gap());
    let gap_span = [lay_a.gap_span(), lay_b.gap_span()];
    // sloped faces with a mirror backing: the back riser and the back treads are traced exactly (back_face), so the
    // forward and the reciprocal estimators see the same geometry; the flat-wall fold below is exact only at wst = 0
    let back_e = [
        if lay_a.term == 0 && lay_a.n > 0 { lay_a.end[lay_a.n - 1] } else { f64::INFINITY },
        if lay_b.term == 0 && lay_b.n > 0 { lay_b.end[lay_b.n - 1] } else { f64::INFINITY },
    ];
    let stair_back = !top_mode && !trans && wst > 0.0 && (back_e[0].is_finite() || back_e[1].is_finite());

    let nb = 2 * nm + 1;
    out.clear();
    out.resize(16 + 3 * nm + 3 * nb + 8, 0.0);
    let (scalars, rest) = out.split_at_mut(16);
    let (t_mut, rest) = rest.split_at_mut(nm);
    let (t_alb, rest) = rest.split_at_mut(nm);
    let (t_g, rest) = rest.split_at_mut(nm);
    let (cv_u, rest) = rest.split_at_mut(nb);
    let (cv_a, rest) = rest.split_at_mut(nb);
    let (cv_b, dtally) = rest.split_at_mut(nb);

    // per-photon scores
    let mut s_mut = vec![0.0f64; nm];
    let mut s_alb = vec![0.0f64; nm];
    let mut s_g = vec![0.0f64; nm];
    let mut s_ri = 0.0;
    let mut s_rb = 0.0;
    let mut s_lam = 0.0;
    // pathwise derivatives of the photon weight w.r.t. rLayer / rLoop
    let mut dw_l = 0.0;
    let mut dw_p = 0.0;

    let mut t_ri = 0.0;
    let mut t_rb = 0.0;
    let mut t_lam = 0.0;
    let mut t_rl = 0.0;
    let mut t_rp = 0.0;
    let mut tot = 0.0;
    let mut norm = 0.0;
    let mut s_ww = 0.0;
    let mut s_wg = 0.0;
    let mut s_gg = 0.0;
    let mut steps = 0u64;
    let mut lr_s = 0.0;
    let mut lr_s2 = 0.0;
    let mut n_ent = 0u32;
    // diffuser terminal: arrivals' weights of the photon, the first one, and the sums for (T_s, R_s)
    let mut acc;
    let mut a1;
    let mut arrived;
    let mut dt = [0.0f64; 6];

    let mut rng = Rng {
        s0: 0,
        s1: 0,
        s2: 0,
        s3: 0,
    };
    rng.reseed(seed);
    let base = to_u32(rng.random() * 4_294_967_296.0);

    // likelihood-ratio part of the weight, and the factor of the last Fresnel draw
    let mut lr;
    let mut frf = 1.0;
    // Fresnel reflect (true) or transmit draw
    macro_rules! fres {
        () => {
            if !anc {
                rng.random() < ri
            } else if rng.random() < ri0 {
                frf = ri / ri0;
                lr *= frf;
                true
            } else {
                frf = (1.0 - ri) / (1.0 - ri0);
                lr *= frf;
                false
            }
        };
    }

    for it in 0..n_photons {
        rng.reseed(base.wrapping_add((it + 1).wrapping_mul(0x9e37_79b1)));
        let s2 = sin2 * rng.random();
        let c0 = (1.0 - s2).sqrt();
        let r0 = s2.sqrt();
        let (sin0, cos0) = sin_cos_turn(rng.random());
        let mut ux;
        let mut uy;
        let mut uz;
        let mut x;
        let mut z;
        let wgt;
        let mut inside;
        // entry transmission of a refracting surface (1 without it)
        let mut entry = 1.0;
        if top_mode {
            let ax = r0 * cos0;
            uy = r0 * sin0;
            ux = ax * cps + c0 * sps;
            uz = -ax * sps + c0 * cps;
            if uz <= 1e-6 {
                continue;
            }
            wgt = uz / c0;
            x = x_lo + (x_hi - x_lo) * rng.random();
            z = 0.0;
            inside = true;
            if surf && nref != 1.0 {
                // Snell: the camera ray in air continues inside at sin(inside) = sin(air) / n; it enters with 1 - R
                entry = 1.0 - fresnel_air(uz, nref);
                ux /= nref;
                uy /= nref;
                uz = (1.0 - (ux * ux + uy * uy)).sqrt();
            }
        } else {
            let an = c0;
            let at = r0 * cos0;
            uy = r0 * sin0;
            let bn = an * cps - at * sps;
            let bt = an * sps + at * cps;
            if bn <= 1e-6 {
                continue;
            }
            wgt = bn / c0;
            ux = -bn * nx + bt * tx;
            uz = -bn * nz + bt * tz;
            let s0 = if !z_lo.is_nan() {
                (z_lo + (z_hi - z_lo) * rng.random() - p) / tz
            } else if split.is_finite() {
                (2.0 * split * rng.random() - p) / tz
            } else {
                rng.random() * len
            };
            x = tx * s0 + nx * 1e-4;
            z = p + tz * s0 + nz * 1e-4;
            inside = false;
        }
        norm += wgt;
        let mut w = wgt * entry;
        acc = 0.0;
        a1 = 0.0;
        arrived = false;
        lr = 1.0;
        n_ent += 1;
        // lateral coordinate for the top-mode loop planes (no rng draw unless loop planes are on)
        let mut y = if top_mode && loo_on {
            rng.random() * lw
        } else {
            0.0
        };
        if want_any {
            s_mut.fill(0.0);
            s_alb.fill(0.0);
            s_g.fill(0.0);
            s_ri = 0.0;
            s_rb = 0.0;
            s_lam = 0.0;
            dw_l = 0.0;
            dw_p = 0.0;
        }
        let mut escaped = false;
        'steps: for _step in 0..MAX_STEPS {
            steps += 1;
            if !inside {
                // void flight after leaving the solid through a facet (face mode only)
                let height = x * nx + (z - p) * nz;
                let dn = ux * nx + uz * nz;
                let tmax = if dn > 0.0 {
                    if height < 0.0 {
                        -height / dn
                    } else {
                        0.0
                    }
                } else {
                    1e3
                };
                let (tc, riser) = first_change(x, z, ux, uz, false, tmax, p, wst);
                if tc == f64::INFINITY {
                    if dn > 0.0 && !trans {
                        escaped = true;
                    }
                    break;
                }
                if stair_back && !riser {
                    // A tread of the outer surface at the layer boundary zt. Behind x = (j - 1) w + e (e: the back
                    // plane of the layer below) it is the mirror backing's underside, not the outer surface: with
                    // e < w the part of the backing between the layer below and the next outer riser is open to the
                    // air, and a ray there meets the mirror from the air side.
                    let zt = z + uz * tc;
                    let j = (zt / p).round();
                    let lb = layout_at(zt - EPS);
                    if back_e[lb].is_finite() && x + ux * tc - (j - 1.0) * wst >= back_e[lb] {
                        if rng.random() >= layouts[lb].term_r {
                            break;
                        }
                        if layouts[lb].term_flag && want_rb {
                            s_rb += 1.0 / layouts[lb].term_r;
                        }
                        x += ux * tc;
                        y += uy * tc;
                        uz = -uz;
                        z = zt + if uz > 0.0 { EPS } else { -EPS };
                        continue;
                    }
                }
                x += ux * (tc + EPS);
                z += uz * (tc + EPS);
                y += uy * (tc + EPS);
                inside = true;
                continue;
            }
            // current region and layout
            let ci = layout_at(if top_mode { x } else { z });
            let lc = layouts[ci];
            let d = if top_mode {
                z
            } else {
                x - (z / p).floor() * wst
            };
            let k = lc.region_of(d);
            if stair_gap && lc.is_gap(k) {
                // free gap of a staircase: fly to the first face of the surrounding solid; entry is free
                let Some((t, riser)) = gap_face(lc, x, z, ux, uz, true, 1e3, p, wst) else {
                    break;
                };
                x += ux * t;
                z += uz * t;
                y += uy * t;
                if riser {
                    x += if ux > 0.0 { EPS } else { -EPS };
                } else {
                    z += if uz > 0.0 { EPS } else { -EPS };
                }
                continue;
            }
            if k < lc.n && lc.kind(k) == R_FREE {
                // free gap: fly straight to its boundary
                let u = if top_mode { uz } else { ux };
                if u == 0.0 {
                    break;
                }
                let bd = if u > 0.0 { lc.end[k] } else { lc.start[k] };
                let t = (bd - d) / u;
                x += ux * t;
                z += uz * t;
                y += uy * t;
                if u > 0.0 {
                    if top_mode {
                        z += EPS;
                    } else {
                        x += EPS;
                    }
                } else if top_mode {
                    z -= EPS;
                } else {
                    x -= EPS;
                }
                continue;
            }
            let mut s = -ln_unit(1.0 - rng.random()) / mumax;
            // Interface planes: stop the flight at the nearest boundary of any kind (see the header of kernel.ts): a layer
            // plane, a loop plane, the end of the current printed region, or the change of layout at the K|W split.
            let mut plane = 0; // 0 none, 1 layer plane, 2 loop plane, 3 region or layout boundary
            let mut b_sel = false; // plane 3: the boundary is the layout split, not a region end
            let mut b_sign = 1.0; // plane 3: direction of travel across the boundary
            if any_plane && k < lc.n {
                let r0d = lc.start[k];
                let r1d = lc.end[k];
                let dd = d - r0d;
                let ud = if top_mode { uz } else { ux };
                // end of the current printed region along the depth axis (the outer surface is handled elsewhere)
                if ud > 0.0 {
                    let t = (r1d - d) / ud;
                    if t < s {
                        s = t;
                        plane = 3;
                        b_sel = false;
                        b_sign = 1.0;
                    }
                } else if ud < 0.0 && k > 0 {
                    let t = (r0d - d) / ud;
                    if t < s {
                        s = t;
                        plane = 3;
                        b_sel = false;
                        b_sign = -1.0;
                    }
                }
                // change of layout at the split
                if split.is_finite() {
                    let sel1 = if top_mode { x } else { z };
                    let us = if top_mode { ux } else { uz };
                    if us != 0.0 && (if sel1 < split { us > 0.0 } else { us < 0.0 }) {
                        let t = (split - sel1) / us;
                        if t < s {
                            s = t;
                            plane = 3;
                            b_sel = true;
                            b_sign = if us > 0.0 { 1.0 } else { -1.0 };
                        }
                    }
                }
                if lay_on || (loo_on && !top_mode && wst > 0.0) {
                    // layer planes: horizontal, multiples of P (z in face mode, depth from the region start in top mode)
                    let c = if top_mode { dd } else { z };
                    let un = uz;
                    if un != 0.0 {
                        let jj = (c / p).floor();
                        let pl = if un > 0.0 { (jj + 1.0) * p } else { jj * p };
                        let t = (pl - c) / un;
                        // the crossing must lie inside the region: the depth axis is bounded above by the boundary stop,
                        // below by the outer surface (top mode: the plane at depth 0 is the surface, not a plane)
                        if t > 0.0 && t < s && (if top_mode { pl > 0.0 } else { d + ud * t > r0d })
                        {
                            s = t;
                            plane = 1;
                        }
                    }
                }
                if loo_on && lc.loops[k] == 1.0 {
                    let c = if top_mode { y } else { dd };
                    let un = if top_mode { uy } else { ux };
                    if un != 0.0 {
                        let m0 = c / lw;
                        let pm = if un > 0.0 {
                            m0.floor() + 1.0
                        } else {
                            m0.ceil() - 1.0
                        };
                        let t = (pm * lw - c) / un;
                        // face mode: planes at depth m*lw with 0 < m*lw < region depth; top mode: any lateral plane
                        if t > 0.0
                            && t < s
                            && (top_mode || (pm >= 1.0 && pm * lw < r1d - r0d))
                        {
                            s = t;
                            plane = 2;
                        }
                    }
                }
            }
            let mut x1;
            let mut z1;
            if top_mode {
                z1 = z + uz * s;
                if z1 < 0.0 {
                    let tt = -z / uz;
                    x += ux * tt;
                    y += uy * tt;
                    z = 0.0;
                    let reflect = if surf {
                        rng.random() < fresnel_in(-uz, nref)
                    } else {
                        fres!()
                    };
                    if anc {
                        w *= frf;
                        dw_l *= frf;
                        dw_p *= frf;
                    }
                    if reflect {
                        uz = -uz;
                        if want_ri && !surf {
                            s_ri += 1.0 / ri;
                        }
                        continue;
                    }
                    if want_ri && !surf {
                        s_ri -= 1.0 / (1.0 - ri);
                    }
                    if !trans {
                        escaped = true;
                    }
                    break;
                }
                x1 = x + ux * s;
            } else {
                // facet test (outer staircase surface)
                let hit = if wst == 0.0 {
                    ux < 0.0 && x + ux * s < 0.0
                } else {
                    x - s <= ((z + s) / p).floor() * wst
                };
                let outer = if hit {
                    first_change(x, z, ux, uz, true, s, p, wst)
                } else {
                    (f64::INFINITY, false)
                };
                if stair_back && back_e[ci].is_finite() {
                    // solid -> mirror backing before the flight ends and before the outer surface (and before a gap
                    // face, which is nearer if the gap lies in front of the back): reflect with probability r_back
                    // about the face's normal (a riser flips ux, a back tread flips uz), otherwise absorb
                    let tmax = (s + EPS).min(outer.0);
                    let e = back_e[ci];
                    let reach_in = x + ux.max(0.0) * tmax - ((z + uz.min(0.0) * tmax) / p).floor() * wst;
                    let face = if reach_in + EPS < e {
                        None
                    } else {
                        back_face(e, x, z, ux, uz, tmax, p, wst)
                    };
                    let gap_t = if stair_gap {
                        let (gap0, gap1) = gap_span[ci];
                        let reach_out = x + ux.min(0.0) * tmax - ((z + uz.max(0.0) * tmax) / p).floor() * wst;
                        if reach_in + EPS < gap0 || reach_out - EPS >= gap1 {
                            f64::INFINITY
                        } else {
                            gap_face(lc, x, z, ux, uz, false, tmax, p, wst).map_or(f64::INFINITY, |f| f.0)
                        }
                    } else {
                        f64::INFINITY
                    };
                    if let Some((t, riser)) = face {
                        if t < gap_t {
                            x += ux * t;
                            z += uz * t;
                            y += uy * t;
                            let refl = lc.term_r;
                            if rng.random() >= refl {
                                break;
                            }
                            if lc.term_flag && want_rb {
                                s_rb += 1.0 / refl;
                            }
                            if riser {
                                ux = -ux;
                                x += if ux > 0.0 { EPS } else { -EPS };
                            } else {
                                uz = -uz;
                                z += if uz > 0.0 { EPS } else { -EPS };
                            }
                            continue;
                        }
                    }
                }
                if stair_gap {
                    // solid -> gap before the flight ends and before the outer surface: Fresnel at that face, flipping
                    // the component normal to it; the flight is cut there (memoryless). EPS covers a face that
                    // coincides with a plane or region stop at s.
                    let tmax = (s + EPS).min(outer.0);
                    // most flights are short: skip the search when no depth the flight can have lies in a gap.
                    // Depth is x - floor(z / p) w, bounded with |ux|, |uz| <= 1; EPS covers the rounding.
                    let (gap0, gap1) = gap_span[ci];
                    let reach_in = x + ux.max(0.0) * tmax - ((z + uz.min(0.0) * tmax) / p).floor() * wst;
                    let reach_out = x + ux.min(0.0) * tmax - ((z + uz.max(0.0) * tmax) / p).floor() * wst;
                    let face = if reach_in + EPS < gap0 || reach_out - EPS >= gap1 {
                        None
                    } else {
                        gap_face(lc, x, z, ux, uz, false, tmax, p, wst)
                    };
                    if let Some((t, riser)) = face {
                        x += ux * t;
                        z += uz * t;
                        y += uy * t;
                        let reflect = fres!();
                        if anc {
                            w *= frf;
                            dw_l *= frf;
                            dw_p *= frf;
                        }
                        if reflect {
                            if riser {
                                ux = -ux;
                            } else {
                                uz = -uz;
                            }
                            if want_ri {
                                s_ri += 1.0 / ri;
                            }
                        } else if want_ri {
                            s_ri -= 1.0 / (1.0 - ri);
                        }
                        // step off the face along its normal: back after a reflection, into the gap otherwise
                        if riser {
                            x += if ux > 0.0 { EPS } else { -EPS };
                        } else {
                            z += if uz > 0.0 { EPS } else { -EPS };
                        }
                        continue;
                    }
                }
                if hit {
                    let (tc, riser) = outer;
                    if tc != f64::INFINITY {
                        x += ux * tc;
                        z += uz * tc;
                        y += uy * tc;
                        let reflect = fres!();
                        if anc {
                            w *= frf;
                            dw_l *= frf;
                            dw_p *= frf;
                        }
                        if reflect {
                            if riser {
                                ux = -ux;
                                x += EPS;
                            } else {
                                uz = -uz;
                                z -= EPS;
                            }
                            if want_ri {
                                s_ri += 1.0 / ri;
                            }
                            continue;
                        }
                        if want_ri {
                            s_ri -= 1.0 / (1.0 - ri);
                        }
                        x += ux * EPS;
                        z += uz * EPS;
                        y += uy * EPS;
                        inside = false;
                        continue;
                    }
                }
                x1 = x + ux * s;
                z1 = z + uz * s;
            }
            // end of the flight
            y += uy * s;
            let mut stair_pass = false;
            if plane == 1 || plane == 2 {
                // cut at an interface plane: reflect (specular) or pass, then draw a new flight
                x = x1;
                z = z1;
                let rr = if plane == 1 { r_lay } else { r_loo };
                let want_d = if plane == 1 { want_rl } else { want_rp };
                let reflected;
                macro_rules! mirror {
                    () => {
                        if plane == 1 {
                            uz = -uz;
                        } else if top_mode {
                            uy = -uy;
                        } else {
                            ux = -ux;
                        }
                    };
                }
                if anc {
                    // anchored: draw with the anchor's reflectance q, weight by the likelihood ratio, and carry the
                    // pathwise derivative of the weight (finite at rr = 0, where the score 1 / rr is not)
                    let q = if plane == 1 { r0_lay } else { r0_loo };
                    reflected = q > 0.0 && rng.random() < q;
                    let f = if reflected {
                        rr / q
                    } else {
                        (1.0 - rr) / (1.0 - q)
                    };
                    let dq = if reflected {
                        1.0 / q
                    } else {
                        -1.0 / (1.0 - q)
                    };
                    if reflected {
                        mirror!();
                    }
                    if plane == 1 {
                        dw_l = dw_l * f + if want_rl { w * dq } else { 0.0 };
                        dw_p *= f;
                    } else {
                        dw_p = dw_p * f + if want_rp { w * dq } else { 0.0 };
                        dw_l *= f;
                    }
                    w *= f;
                    lr *= f;
                } else {
                    reflected = rr > 0.0 && rng.random() < rr;
                    // pathwise derivative of the weight by the score function of the reflect / pass decision (R > 0)
                    let mut dw = if plane == 1 { dw_l } else { dw_p };
                    if reflected {
                        mirror!();
                        if want_d {
                            dw += w / rr;
                        }
                    } else if want_d {
                        dw -= w / (1.0 - rr);
                    }
                    if plane == 1 {
                        dw_l = dw;
                    } else {
                        dw_p = dw;
                    }
                }
                // nudge off the plane along the (new) direction of its normal axis
                if plane == 1 {
                    z += if uz > 0.0 { EPS } else { -EPS };
                } else if top_mode {
                    y += if uy > 0.0 { EPS } else { -EPS };
                } else {
                    x += if ux > 0.0 { EPS } else { -EPS };
                }
                // Staircase (face mode, theta < 90): a layer boundary shifts the depth frame by wst, so the photon that
                // passes it may be in another region (a gap, the terminal) in its new frame. It then takes the same
                // boundary handling as a flight that ends there (gap Fresnel, terminal); a plain `continue` would let it
                // slip across.
                if !(plane == 1 && !reflected && !top_mode && wst > 0.0) {
                    continue;
                }
                x1 = x;
                z1 = z;
                stair_pass = true;
            }
            let cut_b = plane == 3 || stair_pass;
            if plane == 3 {
                // stopped at a region end or the layout split: step just across it, then the usual boundary handling
                // (gap Fresnel, terminal, new layout) runs at the new point and a fresh flight starts there
                // top mode: depth axis z, selector axis x; face mode: depth axis x, selector axis z
                if b_sel == top_mode {
                    x1 += b_sign * EPS;
                } else {
                    z1 += b_sign * EPS;
                }
            }
            let mut j1 = 0.0;
            let d1 = if top_mode {
                z1
            } else {
                j1 = (z1 / p).floor();
                x1 - j1 * wst
            };
            let li = layout_at(if top_mode { x1 } else { z1 });
            let l1 = layouts[li];
            let mut k1 = l1.region_of(d1);
            let mut fx = x1;
            let mut fz = z1;
            let mut fd = d1;
            // flat walls and tops (a staircase's gap faces are traced before the flight ends, above)
            if !stair_gap
                && k1 != k
                && li == ci
                && k1 < lc.n
                && lc.kind(k1) == R_FREE
                && lc.kind(k) != R_FREE
            {
                // medium -> free gap: Fresnel reflection at the boundary plane
                let reflect = fres!();
                if anc {
                    w *= frf;
                    dw_l *= frf;
                    dw_p *= frf;
                }
                if reflect {
                    let bd = if k1 > k { lc.end[k] } else { lc.start[k] };
                    if top_mode {
                        fz = 2.0 * bd - z1;
                        uz = -uz;
                    } else {
                        fx = 2.0 * (j1 * wst + bd) - x1;
                        ux = -ux;
                    }
                    fd = if top_mode { fz } else { fx - j1 * wst };
                    k1 = lc.region_of(fd);
                    if want_ri {
                        s_ri += 1.0 / ri;
                    }
                } else if want_ri {
                    s_ri -= 1.0 / (1.0 - ri);
                }
            }
            if k1 >= l1.n {
                // terminal beyond the last region
                let bd = l1.end[l1.n - 1];
                // terminals of a refracting surface (escape = the back face into air), the air gap over a Lambert
                // paper (3) and the diffuser of a transmit run (4); everything else is the legacy terminal below
                let special = (surf && l1.term == 1) || l1.term >= 3;
                if special {
                    // Fresnel at the back face, inside cosine uz (reflects, total internal reflection included)
                    let rfb = if surf { fresnel_in(uz, nref) } else { 0.0 };
                    let back = rfb >= 1.0 || (rfb > 0.0 && rng.random() < rfb);
                    if back {
                        fz = 2.0 * bd - z1;
                        uz = -uz;
                        fd = fz;
                        k1 = l1.region_of(fd);
                        if k1 >= l1.n {
                            x = fx;
                            z = fz;
                            continue;
                        }
                    } else if l1.term == 1 {
                        if trans {
                            escaped = true;
                        }
                        break;
                    } else {
                        let rb = l1.term_r;
                        if l1.term == 4 {
                            // diffuser: the arrival scores, the photon goes on with the weight w r
                            acc += w;
                            if !arrived {
                                a1 = w;
                                arrived = true;
                            }
                            escaped = true;
                            if rb <= 0.0 {
                                break 'steps;
                            }
                            w *= rb;
                        }
                        loop {
                            if l1.term == 3 {
                                // Lambert paper in the gap: weighted or roulette, as the bonded paper
                                if lam_weight {
                                    if rb <= 0.0 {
                                        break 'steps;
                                    }
                                    w *= rb;
                                } else if rng.random() >= rb {
                                    break 'steps;
                                }
                            }
                            let cc = rng.random().sqrt();
                            let ss = (1.0 - cc * cc).sqrt();
                            let (sin_p, cos_p) = sin_cos_turn(rng.random());
                            if surf {
                                let rfa = fresnel_air(cc, nref);
                                if rfa > 0.0 && rng.random() < rfa {
                                    // specular return from the underside: back to the paper or the diffuser
                                    if l1.term == 4 {
                                        w *= l1.term_x;
                                        acc += w;
                                        if !(w > 0.0) {
                                            break 'steps;
                                        }
                                        w *= rb;
                                    }
                                    continue;
                                }
                            }
                            if surf && nref != 1.0 {
                                ux = ss * cos_p / nref;
                                uy = ss * sin_p / nref;
                                uz = -(1.0 - (ux * ux + uy * uy)).sqrt();
                            } else {
                                uz = -cc;
                                ux = ss * cos_p;
                                uy = ss * sin_p;
                            }
                            break;
                        }
                        fz = bd - EPS;
                        x = fx;
                        z = fz;
                        continue 'steps;
                    }
                }
                if !special {
                if trans {
                    escaped = true;
                    break;
                }
                if l1.term == 1 {
                    break;
                }
                let refl = l1.term_r;
                if l1.term == 2 && lam_weight {
                    // Lambert paper, weighted: the reflectance multiplies the photon weight (no roulette), so the value
                    // is smooth in it at fixed seeds and its derivative is pathwise, w * (number of paper bounces) / r
                    if refl <= 0.0 {
                        break;
                    }
                    w *= refl;
                    dw_l *= refl;
                    dw_p *= refl;
                    if want_lam {
                        s_lam += 1.0 / refl;
                    }
                } else {
                    if rng.random() >= refl {
                        break;
                    }
                    // roulette: likelihood-ratio score of a survived paper bounce (absorbed photons tally nothing)
                    if l1.term == 2 && want_lam {
                        s_lam += 1.0 / refl;
                    }
                }
                if l1.term == 0 {
                    if l1.term_flag && want_rb {
                        s_rb += 1.0 / refl;
                    }
                    if top_mode {
                        fz = 2.0 * bd - z1;
                        uz = -uz;
                        fd = fz;
                    } else {
                        fx = 2.0 * (j1 * wst + bd) - x1;
                        ux = -ux;
                        fd = fx - j1 * wst;
                    }
                } else {
                    // Lambertian return: cosine-weighted about the inward (-depth) axis.
                    let cc = rng.random().sqrt();
                    let ss = (1.0 - cc * cc).sqrt();
                    let (sin_p, cos_p) = sin_cos_turn(rng.random());
                    if top_mode {
                        fz = bd - EPS;
                        uz = -cc;
                        ux = ss * cos_p;
                    } else {
                        fx = j1 * wst + bd - EPS;
                        ux = -cc;
                        uz = ss * cos_p;
                    }
                    uy = ss * sin_p;
                    // The flight that crossed the plane is discarded and a fresh one starts from the plane (exact by
                    // memorylessness). Falling through would test a collision at the unfolded endpoint, which is only
                    // legitimate for a mirror fold, and add a spurious zero-length collision per return.
                    x = fx;
                    z = fz;
                    continue;
                }
                k1 = l1.region_of(fd);
                if k1 >= l1.n {
                    x = fx;
                    z = fz;
                    continue;
                }
                }
            }
            x = fx;
            z = fz;
            if tail_on
                && k1 != k
                && k1 >= 1
                && l1.kind(k1) == R_SOLID
                && k1 as i32 == (if li == 0 { tk_a } else { tk_b })
            {
                let ud0 = if top_mode { uz } else { ux };
                let tail = if li == 0 { &tail_a } else { &tail_b };
                if let (Some(tp), true) = (tail, ud0 > 0.0) {
                    // homogeneous tail: back to the plane, weight by its reflection operator, draw a new direction
                    let t0 = (fd - l1.start[k1]) / ud0;
                    x -= ux * t0;
                    z -= uz * t0;
                    y -= uy * t0;
                    let nn = tp.n;
                    // 4-point Lagrange interpolation of the columns of R in the incident cosine
                    let mut j0 = 0;
                    while j0 + 1 < nn && tp.mu[j0 + 1] < ud0 {
                        j0 += 1;
                    }
                    let j0 = (j0 as i32 - 1)
                        .max(0)
                        .min((nn as i32 - 4).max(0)) as usize;
                    let jn = nn.min(4);
                    let mut weights = [0.0f64; 4];
                    for a in 0..jn {
                        let mut l = 1.0;
                        for b in 0..jn {
                            if b != a {
                                l *= (ud0 - tp.mu[j0 + b]) / (tp.mu[j0 + a] - tp.mu[j0 + b]);
                            }
                        }
                        weights[a] = l;
                    }
                    let col_at = |i: usize| {
                        let mut v = 0.0;
                        for a in 0..jn {
                            v += weights[a] * tp.r[i * nn + j0 + a];
                        }
                        v
                    };
                    let mut rtot = 0.0;
                    for i in 0..nn {
                        rtot += at_least_zero(col_at(i));
                    }
                    if !(rtot > 0.0) {
                        break;
                    }
                    let xi = rng.random();
                    let mut ii = 0;
                    while ii < nn - 1 && xi >= tp.cq[ii] {
                        ii += 1;
                    }
                    let qi = tp.w[ii];
                    let f = at_least_zero(col_at(ii)) / qi;
                    w *= f;
                    dw_l *= f;
                    dw_p *= f;
                    if !(w > 0.0) {
                        break;
                    }
                    let e0 = tp.edge[ii];
                    let e1 = tp.edge[ii + 1];
                    let mo = e0 + rng.random() * (e1 - e0);
                    let sn = at_least_zero(1.0 - mo * mo).sqrt();
                    let (sin_ph, cos_ph) = sin_cos_turn(rng.random());
                    uy = sn * sin_ph;
                    if top_mode {
                        uz = -mo;
                        ux = sn * cos_ph;
                        z = l1.start[k1] - EPS;
                    } else {
                        ux = -mo;
                        uz = sn * cos_ph;
                        x = j1 * wst + l1.start[k1] - EPS;
                        // the photon returns at a uniform height in its layer
                        z = (z / p).floor() * p + p * rng.random();
                    }
                    continue;
                }
            }
            if l1.kind(k1) == R_FREE || cut_b {
                continue;
            }
            // Material at the flight end.
            let m;
            let mut scale = 1.0;
            let ty = l1.kind(k1);
            if ty == R_SOLID {
                m = l1.mat[k1] as usize;
            } else {
                let st = if ty == R_MAIN { &stack } else { &far_stack };
                let zz = if top_mode {
                    let dd = if ty == R_MAIN {
                        fd
                    } else {
                        fd - l1.start[k1]
                    };
                    let zz = p - layer_rem(dd, p);
                    if zz >= p {
                        p * 0.999999
                    } else {
                        zz
                    }
                } else {
                    z - (z / p).floor() * p
                };
                m = st.mat_at(zz);
                if ty == R_FAR {
                    scale = l1.scale[k1];
                }
            }
            let mue = scale * mutt[m];
            // anchored: the accept / reject draw uses the anchor's collision probability, and the likelihood ratio of
            // the true one against it multiplies the weight (smooth in mut at fixed seeds)
            let mue0 = if anc { scale * anc_mut[m] } else { mue };
            if rng.random() * mumax > mue0 {
                if anc {
                    let f = (mumax - mue) / (mumax - mue0);
                    w *= f;
                    lr *= f;
                    dw_l *= f;
                    dw_p *= f;
                }
                if want_mut && mue > 0.0 {
                    s_mut[m] -= scale / (mumax - mue);
                }
                continue;
            }
            if anc {
                let f = mue / mue0;
                w *= f;
                lr *= f;
                dw_l *= f;
                dw_p *= f;
            }
            if want_mut {
                s_mut[m] += 1.0 / mutt[m];
            }
            let a = alb[m];
            if a <= 0.0 {
                break;
            }
            w *= a;
            dw_l *= a;
            dw_p *= a;
            if want_alb {
                s_alb[m] += 1.0 / a;
            }
            if w < 1e-3 * wgt {
                if rng.random() < 0.1 {
                    w *= 10.0;
                    dw_l *= 10.0;
                    dw_p *= 10.0;
                } else {
                    break;
                }
            }
            let (vx, vy, vz, ct) = hg(ux, uy, uz, gg[m], &mut rng);
            if want_g {
                s_g[m] += hg_score(ct, gg[m]);
            }
            ux = vx;
            uy = vy;
            uz = vz;
        }
        // the score of the photon: its final weight, or with a diffuser the sum of its arrivals
        let score = if diff { acc } else { w };
        if cv && want_any {
            let we = if escaped { score } else { 0.0 };
            let wl = wgt * lr;
            for q in 0..nb {
                let sc = if q < nm {
                    s_mut[q]
                } else if q < 2 * nm {
                    s_g[q - nm]
                } else {
                    s_ri
                };
                if sc == 0.0 {
                    continue;
                }
                cv_u[q] += wl * sc;
                cv_a[q] += we * wl * sc * sc;
                cv_b[q] += wl * wl * sc * sc;
            }
        }
        lr_s += lr;
        lr_s2 += lr * lr;
        s_gg += wgt * wgt;
        if escaped {
            s_ww += score * score;
            s_wg += score * wgt;
            tot += score;
            if diff {
                // (T_s, R_s) tallies: first arrival a1, later arrivals b = acc - a1
                let b = acc - a1;
                dt[0] += a1;
                dt[1] += a1 * a1;
                dt[2] += a1 * wgt;
                dt[3] += b;
                dt[4] += b * b;
                dt[5] += b * acc;
            }
            if want_any {
                for m in 0..nm {
                    t_mut[m] += score * s_mut[m];
                    t_alb[m] += score * s_alb[m];
                    t_g[m] += score * s_g[m];
                }
                t_ri += score * s_ri;
                t_rb += score * s_rb;
                t_lam += score * s_lam;
                t_rl += dw_l;
                t_rp += dw_p;
            }
        }
    }
    scalars[..14].copy_from_slice(&[
        tot,
        norm,
        s_ww,
        s_wg,
        s_gg,
        steps as f64,
        lr_s,
        lr_s2,
        n_ent as f64,
        t_ri,
        t_rb,
        t_lam,
        t_rl,
        t_rp,
    ]);
    dtally[..6].copy_from_slice(&dt);
}
