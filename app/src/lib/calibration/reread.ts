// A card read again from a stored picture (photos.ts). Which windows are usable is taken from the verdicts stored
// with the original reading (ShotFacts.verdicts) and the guards are not run again: they were set for the photo's own
// pixels and flip on a small copy of it (smallPicture.ts). Everything else is measureCard's assembly of a reading
// (cardMeasure.ts, pinned by the registered evaluation, so it cannot take stored verdicts itself). reread.test.ts
// holds the two equal on the photo's own pixels, so a change of measureCard has to be carried over here.
//
// A window without a stored verdict (a row window of a black or white strip that an older reader did not read) is
// judged by its strip's verdict over the whole height: a part of a window that passed is itself usable.
import { type RGB } from '../color';
import type { CardPlan } from './card';
import {
  blackAt,
  type CardMeasurement,
  blackVariogram,
  cardHomography,
  cellStrips,
  cellWin,
  whiteAt,
  readWin,
  stripWin,
  whiteRelVar,
  type BlackPoint,
  type Homography,
  type WhitePoint,
  type Win,
} from './cardMeasure';
import { CARD } from './cardGeometry';
import { MAD_TO_SIGMA, MEDIAN_SE_FACTOR, PIX_CORR } from './guards';
import {
  CLIP_LIN,
  DEFAULT_BLACK_BASE,
  DEFAULT_WHITE_BASE,
  MAX_NUB_BLACK,
  W_BLEED,
  chooseNorm,
  diagnoseBands,
  normalizeLin,
  paperHalf,
  relativeToRefs,
  samplePatch,
  type Anchors,
  type ImageLike,
  type MeasuredNub,
} from './measure';
import {
  readPicture,
  withOwnBlackStrips,
  type ShotFacts,
  type StoredPicture,
} from './photos';
import { median } from './stats';

// ---- the noise correlation of a small copy ------------------------------------------------------------------

/** The photo's own correlation along one axis, as a filter: sum of covariances over variance = 8 / 3. */
const PHOTO_KERNEL = [0.25, 0.5, 0.25];

/**
 * How much the sum of covariances over variance grows along one axis when pixels correlated like the photo's are
 * averaged over `f` and interpolated back linearly, relative to the photo's own 8 / 3. Both filters are applied to
 * unit noise on a line of 40 averaged pixels; the figures are taken over its middle.
 */
export function axisCorrelationGain(f: number): number {
  if (f <= 1) return 1;
  const R = 40,
    n = Math.round(R * f);
  const box = Array.from({ length: R }, (_, i) => {
    const out = new Array<number>(n).fill(0);
    for (let x = 0; x < n; x++) {
      const w = Math.max(0, Math.min(x + 1, (i + 1) * f) - Math.max(x, i * f));
      if (w)
        for (let j = -1; j <= 1; j++)
          if (x + j >= 0 && x + j < n)
            out[x + j] += (w / f) * PHOTO_KERNEL[j + 1];
    }
    return out;
  });
  const rows = Array.from({ length: n }, (_, x) => {
    const p = Math.max(0, Math.min(R - 1, (x + 0.5) / f - 0.5));
    const i = Math.min(R - 2, Math.floor(p)),
      a = p - i;
    return box[i].map((v, q) => (1 - a) * v + a * box[i + 1][q]);
  });
  const total = new Array<number>(n).fill(0);
  for (const r of rows) r.forEach((v, q) => (total[q] += v));
  let variance = 0,
    covariance = 0;
  for (let x = Math.round(n * 0.3); x < Math.round(n * 0.7); x++)
    rows[x].forEach((v, q) => {
      variance += v * v;
      covariance += v * total[q];
    });
  return covariance / variance / (8 / 3);
}

/** The correlated area of the pixels `readPicture` gives (guards.ts `PIX_CORR` for the photo's own). */
export const pixCorrOf = (p: StoredPicture): number =>
  'small' in p
    ? PIX_CORR *
      axisCorrelationGain(p.card.from.width / p.card.width) *
      axisCorrelationGain(p.card.from.height / p.card.height)
    : PIX_CORR;

// ---- the reading --------------------------------------------------------------------------------------------

export interface Reread {
  nubs: MeasuredNub[];
}

const med = (l: RGB[]): RGB | undefined =>
  l.length
    ? ([0, 1, 2].map((c) => median(l.map((r) => r[c]))) as RGB)
    : undefined;
const tooBright = (rgb: RGB) => (rgb[0] + rgb[1] + rgb[2]) / 3 > MAX_NUB_BLACK;
const quadrature = (se: RGB, shifted: RGB, value: RGB): RGB =>
  se.map((v, c) => Math.hypot(v, shifted[c] - value[c])) as RGB;

function patchRelErr(
  img: ImageLike,
  H: Homography,
  w: Win,
  pixCorr: number,
): number {
  const r = readWin(img, H, w);
  const luma = r.luma.map((p) => p.l);
  const m = median(luma);
  const mad = median(luma.map((x) => Math.abs(x - m)));
  return m > 0
    ? (MEDIAN_SE_FACTOR * MAD_TO_SIGMA * mad) /
        m /
        Math.sqrt(Math.max(1, r.areaPx / pixCorr))
    : 0;
}

/**
 * The cells of one photo as measureCard would read them with the windows `shot.verdicts` accepted: the same
 * normalisation and standard errors. `pixCorr`: the correlated area of the image's pixels.
 */
export function readWithVerdicts(
  img: ImageLike,
  shot: Pick<ShotFacts, 'corners' | 'paper' | 'missing' | 'verdicts'>,
  plan: CardPlan,
  bases: { whiteBase?: RGB; blackBase?: RGB },
  pixCorr = PIX_CORR,
): { nubs: MeasuredNub[]; method: string } {
  const H = cardHomography(plan.width, plan.height, shot.corners);
  if (!H) throw new Error('The four corners do not form a card.');
  const vAll = { v0: CARD.patch / 2, v1: plan.height - CARD.patch / 2 };
  const bandOf = (n: { v0: number; v1: number }) => ({
    v0: n.v0 + (CARD.cellH - CARD.patch) / 2,
    v1: n.v1 - (CARD.cellH - CARD.patch) / 2,
  });
  const rowBand = (row: number) =>
    bandOf({ v0: row * CARD.cellH, v1: (row + 1) * CARD.cellH });
  const cells = plan.nubs.filter((n) => n.kind === 'recipe');
  /** the window a strip is read on in a row, by `<strip>:<row>` (cardMeasure.ts `stripWindowKeys`) */
  const rowKey = new Map<string, string>();
  for (const n of cells) {
    const { k, w } = cellStrips(plan, n.col);
    if (k.nub < 0 || w.nub < 0) continue;
    rowKey.set(`${plan.strips.indexOf(k)}:${n.row}`, `k${n.index}`);
    rowKey.set(`${plan.strips.indexOf(w)}:${n.row}`, `w${n.index}`);
  }
  /** the stored verdict of a window ('' = usable); of a window never judged, its strip's over the whole height */
  const bad = (key: string, strip?: number): string =>
    shot.verdicts[key] ??
    (strip === undefined ? 'g3' : (shot.verdicts[`s${strip}`] ?? ''));
  const stripKey = (i: number, row: number) =>
    rowKey.get(`${i}:${row}`) ?? `s${i}r${row}`;
  const unusable = (v: string) => v === 'g3' || v === 'g4';

  const patches = new Map<number, { raw: RGB; bad: string }>();
  const readRows = new Set<number>();
  for (const n of cells) {
    const g = {
      raw: readWin(img, H, cellWin(n)).med,
      bad: bad(`c${n.index}`),
    };
    patches.set(n.index, g);
    if (!g.bad) readRows.add(n.row);
  }
  const fullK: RGB[] = [],
    fullW: RGB[] = [];
  const rowWhites = new Map<number, WhitePoint[]>(
    [...readRows].map((r) => [r, []]),
  );
  plan.strips.forEach((s, i) => {
    if (s.nub < 0) return;
    if (s.kind === 'black') {
      if (unusable(bad(`s${i}`))) return;
      const m = readWin(img, H, stripWin(s, vAll.v0, vAll.v1)).med;
      if (!tooBright(m) && !shot.missing.black) fullK.push(m);
      return;
    }
    const own: RGB[] = [];
    for (const row of [...readRows].sort((a, b) => a - b)) {
      const band = rowBand(row);
      const win = stripWin(s, band.v0, band.v1);
      if (unusable(bad(stripKey(i, row), i))) continue;
      const m = readWin(img, H, win).med;
      if (m.some((v) => v >= CLIP_LIN)) continue;
      own.push(m);
      rowWhites.get(row)!.push({
        u: (s.u0 + s.u1) / 2,
        rgb: m,
        relErr: patchRelErr(img, H, win, pixCorr),
      });
    }
    if (own.length && !shot.missing.white) fullW.push(med(own)!);
  });
  const anchors: Anchors = { ...bases, white: med(fullW), black: med(fullK) };
  if (shot.paper)
    anchors.paper = samplePatch(
      img,
      shot.paper.x,
      shot.paper.y,
      paperHalf(img),
    );
  const whiteBase = anchors.whiteBase ?? DEFAULT_WHITE_BASE;
  const blackBase = anchors.blackBase ?? DEFAULT_BLACK_BASE;
  const strict = chooseNorm({ ...anchors });
  const choice = strict.refusal
    ? chooseNorm({ ...anchors, keepLowContrast: true })
    : strict;
  if (!choice.method) return { nubs: [], method: '' };
  const twoPoint = choice.method === 'kw';
  const seenBlacks = new Map<number, BlackPoint[]>(
    [...readRows].map((r) => [r, []]),
  );
  const rowBlacks = new Map<number, Map<number, BlackPoint>>(
    [...readRows].map((r) => [r, new Map()]),
  );
  if (twoPoint && !shot.missing.black && !shot.missing.white)
    plan.strips.forEach((s, i) => {
      if (s.kind !== 'black' || s.nub < 0) return;
      const bright =
        bad(`s${i}`) !== 'g3' &&
        tooBright(readWin(img, H, stripWin(s, vAll.v0, vAll.v1)).med);
      for (const row of readRows) {
        const key = stripKey(i, row);
        const band = rowBand(row);
        const m = readWin(img, H, stripWin(s, band.v0, band.v1)).med;
        if (unusable(bad(key, i)) || !m.every((v) => v > 0)) continue;
        const point = { u: (s.u0 + s.u1) / 2, rgb: m };
        seenBlacks.get(row)!.push(point);
        if (!bright && !tooBright(m)) rowBlacks.get(row)!.set(i, point);
      }
    });
  const sigmaK = blackVariogram([...seenBlacks.values()]);
  const nubs: MeasuredNub[] = [];
  for (const n of plan.nubs) {
    let raw: RGB;
    if (n.kind === 'recipe') raw = patches.get(n.index)!.raw;
    else
      raw =
        (n.kind === 'black' ? anchors.black : anchors.white) ??
        ([0, 0, 0] as RGB);
    const row = (): MeasuredNub => ({
      index: n.index,
      raw,
      lin: normalizeLin(raw, choice.method!, anchors),
      rel: relativeToRefs(raw, choice.method!, anchors),
      refK: anchors.black,
      refW: anchors.white,
      stripK: null,
      stripW: null,
      norm: choice.method!,
      whiteBase,
      blackBase,
      perNub: false,
    });
    if (n.kind !== 'recipe') {
      if (
        raw.every((v) => v === 0) &&
        !anchors[n.kind === 'black' ? 'black' : 'white']
      )
        continue;
      nubs.push(row());
      continue;
    }
    if (patches.get(n.index)!.bad) continue;
    if (!twoPoint) {
      nubs.push(row());
      continue;
    }
    const { k, w } = cellStrips(plan, n.col);
    if (k.nub < 0 || w.nub < 0) {
      nubs.push(row());
      continue;
    }
    const band = bandOf(n);
    const kw = stripWin(k, band.v0, band.v1);
    const ww = stripWin(w, kw.v0, kw.v1);
    const ik = plan.strips.indexOf(k),
      iw = plan.strips.indexOf(w);
    if (
      unusable(bad(`k${n.index}`, ik)) ||
      unusable(bad(`w${n.index}`, iw)) ||
      shot.missing.black ||
      shot.missing.white
    )
      continue;
    const Kown = readWin(img, H, kw).med;
    const Wr = readWin(img, H, ww).med;
    if (diagnoseBands(Kown, Wr)) continue;
    const rowW = rowWhites.get(n.row) ?? [];
    const uc = (n.u0 + n.u1) / 2;
    const whites: readonly WhitePoint[] =
      rowW.length >= 2
        ? rowW
        : [
            {
              u: (w.u0 + w.u1) / 2,
              rgb: Wr,
              relErr: patchRelErr(img, H, ww, pixCorr),
            },
          ];
    const Wc = [0, 1, 2].map((c) =>
      whiteAt(
        whites.map((p) => ({ u: p.u, y: p.rgb[c] })),
        uc,
      ),
    ) as RGB;
    const W = Wc.map((v) => v * W_BLEED) as RGB;
    const { black: K, relVar: kVar } = blackAt(
      { u: (k.u0 + k.u1) / 2, rgb: Kown },
      rowBlacks.get(n.row)?.get(2 * iw - ik),
      uc,
      sigmaK,
    );
    const bases2 = { white: W, black: K, whiteBase, blackBase };
    const lin = normalizeLin(raw, 'kw', bases2);
    const rel = relativeToRefs(raw, 'kw', bases2);
    const fW = whiteRelVar([...rowWhites.values()], whites, uc).map(
      Math.sqrt,
    ) as RGB;
    const bases3 = {
      ...bases2,
      white: W.map((v, c) => v * (1 + fW[c])) as RGB,
    };
    const bases4 = {
      ...bases2,
      black: K.map((v, c) => v * (1 + Math.sqrt(kVar[c]))) as RGB,
    };
    const f = patchRelErr(img, H, cellWin(n), pixCorr);
    const up = raw.map((v) => v * (1 + f)) as RGB;
    const lin2 = normalizeLin(up, 'kw', bases2),
      rel2 = relativeToRefs(up, 'kw', bases2);
    nubs.push({
      index: n.index,
      raw,
      lin,
      se: quadrature(
        quadrature(
          lin2.map((v, c) => Math.abs(v - lin[c])) as RGB,
          normalizeLin(raw, 'kw', bases3),
          lin,
        ),
        normalizeLin(raw, 'kw', bases4),
        lin,
      ),
      rel,
      relSe: quadrature(
        quadrature(
          rel2.map((v, c) => Math.abs(v - rel[c])) as RGB,
          relativeToRefs(raw, 'kw', bases3),
          rel,
        ),
        relativeToRefs(raw, 'kw', bases4),
        rel,
      ),
      refK: K,
      refW: W,
      stripK: k === plan.strips[n.col] ? n.col : n.col + 1,
      stripW: w === plan.strips[n.col] ? n.col : n.col + 1,
      norm: 'kw',
      whiteBase,
      blackBase,
      perNub: true,
      bands: { k: K, w: Wr },
    });
  }
  return { nubs, method: choice.method };
}

/**
 * A photo that gave no readings: the card's back, or an outline that was not on the card. The end check
 * (cardEnds.ts) is taken as stored: it looks a strip period beyond the outline, which a stored picture does not hold.
 */
export const gaveNothing = (s: Pick<ShotFacts, 'issues' | 'measured'>) =>
  !s.measured ||
  s.measured.noColour ||
  s.issues.some((i) => i.code === 'back-of-card' || i.code === 'outline-off');

/** A photo's readings as stored: none of a failed photo, none beside a black strip that reads too bright (glare). */
export function storedNubs(shot: ShotFacts, plan: CardPlan): MeasuredNub[] {
  if (gaveNothing(shot)) return [];
  // (photos.ts `withOwnBlackStrips`)
  return (shot.measured!.nubs as MeasuredNub[]).filter((n) => {
    const cell = plan.nubs[n.index];
    return !(
      cell.kind === 'recipe' &&
      shot.brightStrips?.includes(
        plan.strips.indexOf(cellStrips(plan, cell.col).k),
      )
    );
  });
}

/** Whether the picture is of the photo these facts are of: its size, the rectangle it holds and its colour space. */
function pictureFits(p: StoredPicture, s: ShotFacts): boolean {
  const r = 'small' in p ? { ...p.card, ...p.card.from } : p.card;
  return (
    p.width === s.size.width &&
    p.height === s.size.height &&
    p.space === s.space &&
    r.x === s.crop.x &&
    r.y === s.crop.y &&
    r.width === s.crop.width &&
    r.height === s.crop.height
  );
}

/**
 * Whether the patches read are those of the original reading: more than half of them lie nearer their own stored
 * value than any other patch's (a majority, so that single patches of equal colours decide nothing).
 */
function samePatches(
  nubs: readonly MeasuredNub[],
  stored: readonly MeasuredNub[],
  cells: number,
): boolean {
  const own = nubs.filter((n) => n.index < cells);
  const d = (a: RGB, b: RGB) =>
    Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  let hits = 0,
    all = 0;
  for (const n of own) {
    const mine = stored.find((s) => s.index === n.index);
    if (!mine) continue;
    all++;
    const x = d(n.raw, mine.raw);
    if (stored.every((s) => s.index >= cells || d(n.raw, s.raw) >= x)) hits++;
  }
  return 2 * hits > all;
}

/**
 * The readings of one photo from its stored picture, restricted to the cells the original reading accepted (a
 * refused cell stays refused). Undefined: the picture cannot be used (damaged, or not of this photo).
 */
export async function rereadShot(
  picture: StoredPicture,
  shot: ShotFacts,
  plan: CardPlan,
  bases: { whiteBase?: RGB; blackBase?: RGB },
): Promise<MeasuredNub[] | undefined> {
  if (gaveNothing(shot)) return [];
  if (!pictureFits(picture, shot)) return undefined;
  try {
    const image = await readPicture(picture);
    const read = readWithVerdicts(image, shot, plan, bases, pixCorrOf(picture));
    const had = new Set(shot.measured!.nubs.map((n) => n.index));
    const printed =
      plan.refs.black !== undefined && plan.refs.white !== undefined;
    // nothing stands in for a failed reference of the card (cardMeasure.ts `cardReadings`)
    if (
      (printed && read.method !== 'kw') ||
      read.method === 'white' ||
      read.method === 'black'
    )
      return [];
    const nubs = read.nubs.filter((n) => had.has(n.index));
    if (!samePatches(nubs, shot.measured!.nubs as MeasuredNub[], plan.cells))
      return undefined;
    return withOwnBlackStrips(
      { nubs, unreadable: new Map() } as unknown as CardMeasurement,
      { ...shot, image },
      plan,
    ).nubs;
  } catch {
    return undefined;
  }
}
