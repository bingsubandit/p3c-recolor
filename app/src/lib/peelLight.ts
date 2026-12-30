/**
 * How the peeled 3D view composes one ray, with the light that reaches each surface from its own surroundings
 * (project/research/transparent-preview-2026-12.md, "What the first rule left out"). `composeRay` of peelCompose.ts
 * takes everything behind a wall from the one ray behind it; a wall that scatters also gathers light from all round.
 *
 * One wall, from its table R(t), T(t) and its two faces:
 *   out = G Ef + r Ef + t Eb + d * behind
 * d is the unscattered share (Bouguer, Fresnel at the ray's own angle, echoes between the faces summed), t and r the
 * scattered shares of the table; G is the gloss of the outside (left out on the first surface of the ray, as in the
 * opaque view); Ef and Eb are the mean radiance on the front and the back. A solid body also gets light through its
 * sides: the table's slab lets light out over a mean chord of 2 t, the body over 4 V / S.
 */
import type { RGB } from './color';
import { fresnelAir } from './internalReflectance';
import { CONTACT } from './peelTrace';
import { contactLookup, type ContactTable } from './lightmodel/v2/contactTable';
import { slabLookup, type SlabTable } from './lightmodel/v2/slabTable';

export interface LightRow {
  table: SlabTable;
  /** R and T at a thickness from elsewhere than `table` (the swatch: sheetTable.ts) */
  slab?: (mm: number) => { r: RGB; t: RGB };
  /** extinction per channel, 1/mm, and albedo */
  mut: RGB;
  alb: RGB;
  n: number;
  /** diffuse internal reflectance of the surface (genericShared().ri) */
  ri: number;
  /** diffuse transmittance and reflectance of one wall */
  td: RGB;
  rd: RGB;
  /** the recipe on an opaque ground (contactTable.ts) */
  contact?: ContactTable;
  /** faded: another row is highlighted (display only) */
  dim?: boolean;
}

export interface LightPart {
  solid: boolean;
  closed: boolean;
  row: LightRow;
  /** mean chord 4 V / S of the closed shell, mm (Cauchy); 0 when open */
  chord: number;
  /**
   * what opaque surfaces printed onto a solid part take of the light inside it: the sum of (1 - reflectance) times
   * their area in it, over its free surface
   */
  ground?: RGB;
}

export interface LightCrossing {
  dist: number;
  part: number;
  front: boolean;
  cos: number;
  /** mean radiance that reaches this face from outside its part, 1 = the light of a white surface facing the light */
  light: RGB;
  /** the way of the refracted ray where it is not the straight one (peelTrace.ts) */
  path?: LightWay;
  /** the recipe of this face on a painted shell (default: the part's). What fills the part takes its first face's. */
  row?: LightRow;
}

/** A bent way through a part: how long, the reflectance of the face it leaves through, the light on that face. */
export interface LightWay {
  mm: number;
  f: number;
  light: RGB;
  /** it was reflected inside: it does not come from what lies behind this pixel */
  bent: boolean;
  /** it ends on an opaque surface printed onto the part, which has this radiance in air */
  opaque?: RGB;
}

export interface LightPrint {
  wall: number;
  infill: number;
  /** mean radiance over all directions, around a part that stands free */
  around: RGB;
  /** crossings were left out behind the last one (the layer limit) */
  cut?: boolean;
}

const insideCos = (cos: number, n: number) =>
  n > 1 ? Math.sqrt(1 - (1 - cos * cos) / (n * n)) : cos;

/**
 * Unscattered light of a wall between the faces `f1` and `f2` over the path `mm`, all echoes summed (Fabry-Perot
 * without interference): `d` straight through, `s` back from the far face.
 */
const direct = (mut: number, mm: number, f1: number, f2: number) => {
  const q = Math.exp(-mut * mm);
  const e = (1 - f1) / (1 - f1 * f2 * q * q);
  return { d: e * (1 - f2) * q, s: e * (1 - f1) * f2 * q * q };
};

/**
 * What one wall gives of the light on its front and back: the table's scattered shares, with the faces' reflection
 * at the ray's own angle instead of the table's normal incidence. Without absorption r + t + d + f1 = 1.
 */
function wallShares(row: LightRow, mm: number, f1: number, f2: number) {
  const tab = row.slab?.(mm) ?? slabLookup(row.table, mm);
  const f0 = fresnelAir(row.n, 1);
  const enter = (1 - f1) / (1 - f0);
  return [0, 1, 2].map((c) => {
    const at0 = direct(row.mut[c], mm, f0, f0);
    const at = direct(row.mut[c], mm, f1, f2);
    return {
      r: at.s + enter * Math.max(0, tab.r[c] - at0.s),
      t: enter * Math.max(0, tab.t[c] - at0.d),
      d: at.d,
    };
  });
}

/**
 * Share of light set free inside a body that leaves it, from the balance of a well mixed interior: per unit of
 * radiance S/4 (1 - ri) leaves and mua V is absorbed.
 */
const escape = (mua: number, chord: number, ri: number, ground = 0) =>
  (1 - ri) / (1 - ri + mua * chord + ground);

/** Light inside a walled part per unit around it: what the walls let in, kept by them, dimmed by the infill. */
export function insideLight(p: LightPart, infill: number, c: number): number {
  const { mut, alb, td, rd } = p.row;
  const q = Math.exp(-mut[c] * (1 - alb[c]) * infill * p.chord);
  return (q * td[c]) / (1 - q * rd[c]);
}

/** The other crossing of the same part that makes a pair with crossing `i`. */
function partnerOf(seen: readonly LightCrossing[], i: number) {
  const l = seen[i];
  const step = l.front ? 1 : -1;
  for (let k = i + step; k >= 0 && k < seen.length; k += step)
    if (seen[k].part === l.part && seen[k].front !== l.front) return seen[k];
  return undefined;
}

/**
 * Faces of two solid parts that lie on each other are peeled in whatever order the last bits of their depth give, pixel
 * by pixel. Within CONTACT they are one interface and the order is that of the solids: a later part replaces an earlier
 * one, so of two entries the later part comes first, of two exits the earlier, and of an exit and an entry the entry
 * comes first where its part is the later one. A crossing with such a partner that faces the other way is `joined`: the
 * plastic goes on and nothing is reflected there, as in the Monte Carlo reference (equal indices).
 */
export function orderContacts<
  T extends { dist: number; part: number; front: boolean },
>(
  all: readonly T[],
  parts: readonly { solid: boolean; closed: boolean }[],
): (T & { joined: boolean })[] {
  const list = all.map((l) => ({ ...l, joined: false }));
  const solid = (l: T) => parts[l.part].solid && parts[l.part].closed;
  for (let i = 0; i + 1 < list.length; i++) {
    const a = list[i];
    const b = list[i + 1];
    if (
      a.part === b.part ||
      Math.abs(b.dist - a.dist) > CONTACT ||
      !solid(a) ||
      !solid(b)
    )
      continue;
    if (a.front !== b.front) a.joined = b.joined = true;
    const later = b.part > a.part;
    const swap = !a.front && !b.front ? !later : later;
    if (swap) [list[i], list[i + 1]] = [b, a];
  }
  return list;
}

export function composeLit(
  all: readonly LightCrossing[],
  parts: readonly LightPart[],
  print: LightPrint,
  /** toward what and how far the faces of `dim` rows fade (the viewer's highlight, not part of the rule) */
  fade?: { to: RGB; share: number },
): { color: RGB; through: RGB } {
  const color: RGB = [0, 0, 0];
  const through: RGB = [1, 1, 1];
  const open = parts.map(() => false);
  // what fills a part is that of the first of its faces on the ray
  const fill = parts.map((p, k) => all.find((l) => l.part === k)?.row ?? p.row);
  // the part whose material fills a point: the last of the open ones (a later part replaces an earlier one)
  const owner = () => open.lastIndexOf(true);
  // crossings that exist: those inside a later part are not printed
  const seen: (LightCrossing & {
    joined: boolean;
    before: number;
    after: number;
  })[] = [];
  for (const l of orderContacts(all, parts)) {
    const before = owner();
    open[l.part] = parts[l.part].closed && l.front;
    const after = owner();
    if (Math.max(before, after) <= l.part) seen.push({ ...l, before, after });
  }
  // what each part stands in, from its first crossing
  const around = parts.map((_, p) => {
    const l = seen.find((x) => x.part === p);
    return l ? (l.front ? l.before : l.after) : -1;
  });
  const inside: (RGB | undefined)[] = parts.map(() => undefined);
  const hollow = (p: number) => p >= 0 && !parts[p].solid && parts[p].closed;
  /** mean radiance in the hollow of part p */
  const lit = (p: number): RGB => {
    const out = hollow(around[p]) ? lit(around[p]) : print.around;
    return (inside[p] ??= out.map(
      (v, c) => v * insideLight({ ...parts[p], row: fill[p] }, print.infill, c),
    ) as RGB);
  };
  seen.forEach((l, i) => {
    const part = parts[l.part];
    const row = l.row ?? part.row;
    // one face adds `source` and lets `d` through
    const face = (c: number, source: number, d: number) => {
      const f = row.dim && fade ? fade.share : 0;
      color[c] +=
        through[c] * (f ? source * (1 - f) + fade!.to[c] * f : source);
      through[c] *= d * (1 - f);
    };
    const next = seen[i + 1];
    const outer = l.front ? l.before : l.after;
    const within = hollow(outer);
    const outerLight = within ? lit(outer) : l.light;
    const f1 = fresnelAir(row.n, l.cos);
    const gloss = i > 0 && !l.joined ? f1 : 0;
    if (l.path?.bent && !part.solid) {
      // guided: what leaves at the end of the way, and what is set free on it, which gets out as from a wide
      // wall, half of it to each side
      const w = l.path;
      const mean = within ? outerLight : print.around;
      for (let c = 0; c < 3; c++) {
        const mua = row.mut[c] * (1 - row.alb[c]);
        const q = Math.exp(-row.mut[c] * w.mm);
        const pool = row.alb[c] * (1 - q) + q * w.f;
        const around = (mean[c] + lit(l.part)[c]) / 2;
        const source =
          gloss * outerLight[c] +
          (1 - f1) *
            (q * (1 - w.f) * w.light[c] +
              pool * escape(mua, 2 * print.wall, row.ri) * around);
        face(c, source, 0);
      }
    } else if (part.solid && part.closed && l.path?.opaque && row.contact) {
      const ground = l.path.opaque;
      const k = contactLookup(row.contact, l.path.mm);
      const enter = (1 - f1) / (1 - fresnelAir(row.n, 1));
      for (let c = 0; c < 3; c++) {
        // the reflectance of the ground: its radiance over the mean light around it
        const rho = Math.min(1, ground[c] / print.around[c]);
        const mua = row.mut[c] * (1 - row.alb[c]);
        const q = Math.exp(-row.mut[c] * l.path.mm);
        // the table's layer covers the ground and is lit from the front (chord 4 t); the body also through its sides
        const sides =
          (1 - f1) *
          (row.alb[c] * (1 - q) + q * rho) *
          (escape(mua, part.chord, row.ri, part.ground?.[c]) -
            escape(mua, 4 * l.path.mm, row.ri, 1 - rho));
        const source =
          (gloss + enter * k.r0[c]) * outerLight[c] +
          (enter * k.a[c] * ground[c]) / (1 - k.b[c] * rho) +
          sides * (within ? outerLight : print.around)[c];
        face(c, Math.max(0, source), 0);
      }
    } else if (part.solid && part.closed) {
      if (l.front && (next || l.path)) {
        // up to the next surface: its own exit, or the part that replaces it
        const own = !next || next.part === l.part;
        const mm = l.path?.mm ?? next.dist - l.dist;
        const f2 =
          own && !next?.joined ? (l.path?.f ?? fresnelAir(row.n, next.cos)) : 0;
        const back =
          own && next && hollow(next.after)
            ? lit(next.after)
            : (l.path?.light ?? next.light);
        const mean = within ? outerLight : print.around;
        wallShares(row, mm, f1, f2).forEach((w, c) => {
          const mua = row.mut[c] * (1 - row.alb[c]);
          const q = Math.exp(-row.mut[c] * mm);
          const kept = (1 - f1) * (row.alb[c] * (1 - q) + q * f2);
          const sides =
            kept *
            (escape(mua, part.chord, row.ri, part.ground?.[c]) -
              escape(mua, 2 * mm, row.ri));
          const source =
            gloss * outerLight[c] +
            w.r * outerLight[c] +
            (w.t + (l.path?.bent ? w.d : 0)) * back[c] +
            sides * mean[c];
          face(c, Math.max(0, source), l.path?.bent ? 0 : w.d);
        });
      }
    } else {
      const slant = print.wall / insideCos(l.cos, row.n);
      const mate = part.closed ? partnerOf(seen, i) : undefined;
      const mm = mate
        ? Math.min(slant, Math.abs(mate.dist - l.dist) / 2)
        : slant;
      const inner = part.closed ? lit(l.part) : outerLight;
      const ef = l.front ? outerLight : inner;
      const eb = l.front ? inner : outerLight;
      wallShares(row, mm, f1, f1).forEach((w, c) => {
        face(c, (gloss + w.r) * ef[c] + w.t * eb[c], w.d);
      });
    }
    // the infill up to the next surface scatters the light of its hollow
    if (next && hollow(l.after)) {
      const filled = fill[l.after];
      const own = (x: LightCrossing) =>
        x.part === l.after ? print.wall / insideCos(x.cos, filled.n) : 0;
      const mm =
        Math.max(0, next.dist - l.dist - own(l) - own(next)) * print.infill;
      const e = lit(l.after);
      for (let c = 0; c < 3; c++) {
        const q = Math.exp(-filled.mut[c] * mm);
        color[c] += through[c] * filled.alb[c] * (1 - q) * e[c];
        through[c] *= q;
      }
    }
  });
  // an opaque surface in the hollow of a part has the light of that hollow, not the open one it was drawn in
  const last = seen.at(-1);
  if (last && !print.cut && hollow(last.after)) {
    const e = lit(last.after);
    for (let c = 0; c < 3; c++) through[c] *= e[c] / print.around[c];
  }
  return { color, through };
}
