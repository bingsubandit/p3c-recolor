// The robust photo-measurement pipeline for v3 photos: ordinary careful photos are usable and every window
// carries a propagated dE00 uncertainty instead of the photo failing a hard gate (project/research/
// robust-photo-pipeline.md). Per frame: measureV3 (registration from its own clicks), the illumination field and
// the black level (lightfield.ts); per view: frames merged window by window; per window: the Monte Carlo sigma
// (uncertainty.ts). The result is a MeasuredV3 per piece and view whose pin readings are the fitted references and
// whose unit readings are normalised to them, so buildObservationsV3 and the fit run unchanged, with the window
// sigma added to the observation sigma and the excluded windows dropped.
import { measureV3 } from './measure';
import { pinPlace } from './pins';
import {
  analyseFrame,
  BLEED_PRIOR,
  GLARE,
  poolBleed,
  type AnalyseOptions,
  type FrameAnalysis,
  type FrameField,
  type WindowEstimate,
} from './lightfield';
import {
  classVerdicts,
  commonError,
  COMMON_MAX,
  EXCLUDE_SIGMA,
  mergeEstimates,
  windowUncertainty,
  verdictOf,
  dominantReason,
  type ClassName,
  type ClassVerdict,
} from './uncertainty';
import type { QualityIssue } from '../photoQuality';
import type {
  FeatureBox,
  FeatureKind,
  MeasuredV3,
  PlateV3Plan,
  RawReading,
  V3,
  V3Photo,
  WindowUncertainty,
} from './types';
import type { RGB } from '../../color';

export interface RobustOptions extends AnalyseOptions {
  /** Passed to measureV3 (camera model). The paper reference path is not part of the robust pipeline. */
  camera?: 'pinhole' | 'dlt';
}

export interface ViewReport {
  photo: 'F' | 'T';
  piece: number;
  frames: number;
  /** Frames whose field could not be fitted (too few usable white pins). */
  noField: number;
  order?: string;
  sigmaField?: number;
  nWhitePins?: number;
  bleed?: FrameField['bleed'];
  /** Error common to all windows, dE00 at L* 50, and its two sources (relative white level, black level). */
  common: { dE: number; white: number; black: number };
  windows: { full: number; weighted: number; excluded: number };
  classes: Partial<Record<ClassName, ClassVerdict>>;
  light?: V3;
  kExcluded: number[];
  /** Mean of the components over the windows (relative: stat, field, bleed, frames; white units: glare, K). */
  /** Birge ratio of the view: chi-square of the visible reference residuals and frame scatter, and the factor on every sigma. */
  birge?: {
    chi2: number;
    dof: number;
    factor: number;
    parts?: { w: number[]; k: number[] };
  };
  components?: Record<
    'stat' | 'field' | 'bleed' | 'frames' | 'glare' | 'K',
    number
  >;
}

export interface RobustResult {
  F: MeasuredV3[];
  T: MeasuredV3[];
  views: ViewReport[];
}

const mean3 = (v: RGB | number[]): number => (v[0] + v[1] + v[2]) / 3;
const med = (a: number[]): number => {
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2
    ? s[s.length >> 1]
    : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/** The wedge strip: every window as a fraction of its group's bare white tile (no pins, no field). */
export function analyseWedge(
  plan: PlateV3Plan,
  m: MeasuredV3,
  fieldPrior = 0.02,
): WindowEstimate[] {
  const byId = new Map(m.readings.map((r) => [r.id, r]));
  const out: WindowEstimate[] = [];
  plan.wedge.forEach((grp, gi) => {
    const rw = byId.get(`T:wedgeW:${gi}:0`),
      rk = byId.get(`T:wedgeK:${gi}:0`);
    if (!rw || !rk || !rw.n || !rk.n || rw.clipFrac > 0.05) return;
    const rho = [0, 1, 2].map((c) => Math.max(0, rk.lin[c] / rw.lin[c])) as RGB;
    grp.tiles.forEach((_, ti) => {
      for (const half of ['K', 'W'] as const) {
        const id = `T:wedge${half}:${gi}:${ti}`;
        const r = byId.get(id);
        if (!r || !r.n) continue;
        const v = [0, 1, 2].map((c) => r.lin[c] / rw.lin[c]) as RGB;
        const lum = Math.max(1e-4, mean3(v));
        const g = r.glare;
        const excess = g ? g.excess / mean3(rw.lin) : 0;
        const gain =
          1 +
          GLARE.stripeGain * (g?.stripe ?? 0) +
          GLARE.chromaGain * (g?.chroma ?? 0);
        out.push({
          id,
          feature: half === 'K' ? 'wedgeK' : 'wedgeW',
          piece: m.piece,
          family: 'wedgeW',
          v,
          rho,
          scale: rw.lin,
          ind: {
            stat: Math.hypot(
              Math.max(
                0.003,
                r.spread / Math.sqrt(Math.max(1, r.n / 6)),
                0.0008 / lum,
              ),
              r.geom ?? 0,
            ),
          },
          sh: {
            field: fieldPrior,
            bleed: 0,
            glare: GLARE.kappaP30 * excess * gain,
            K: Math.max(0.003, 0.03 * mean3(rho)),
            frames: 0,
          },
          mirror: 0,
          n: r.n,
          clipFrac: r.clipFrac,
          crushFrac: r.crushFrac,
        });
      }
    });
  });
  return out;
}

const issueKey = (i: QualityIssue): string =>
  `${i.code}|${i.severity}|${i.nubs.join(',')}|${(i.pins ?? []).join(',')}`;

/**
 * Measure all frames of all views and piece. Frames of one view (same photo id and piece) are registered and
 * analysed separately and merged per window; F and T are never merged. Without an analysable field (fewer than
 * 2 white pins) the best frame's plain readings are returned, with no uncertainty.
 */
export function measureRobust(
  plan: PlateV3Plan,
  photos: V3Photo[],
  opts: RobustOptions = {},
): RobustResult {
  const groups = new Map<string, V3Photo[]>();
  for (const p of photos) {
    if (p.id === 'B') continue;
    const k = `${p.id}:${p.piece}`;
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  const res: RobustResult = { F: [], T: [], views: [] };
  const measured = new Map(
    [...groups].map(([k, frames]) => [
      k,
      frames.map((f) => measureV3(plan, f, { camera: opts.camera })),
    ]),
  );
  // the bleed coefficient is pooled over all views of the print (one geometry): a first pass with the prior
  // collects the residuals of the white pins against their neighbours' darkness
  const prior = opts.bleed ?? BLEED_PRIOR;
  const samples: { dark: number; resid: number; sigma: number }[] = [];
  for (const [k, ms] of measured) {
    const [photo, piece] = [
      groups.get(k)![0].id as 'F' | 'T',
      groups.get(k)![0].piece,
    ];
    if (plan.pieces[piece].kind !== 'row') continue;
    for (const m of ms) {
      const a = analyseFrame(plan, m, photo, { ...opts, bleed: prior });
      if (a) samples.push(...a.field.bleedSamples);
    }
  }
  const bleed = samples.length >= 6 ? poolBleed(samples, prior) : prior;
  opts = { ...opts, bleed };
  for (const [key, frames] of groups) {
    const photo = frames[0].id as 'F' | 'T';
    const piece = frames[0].piece;
    const ms = measured.get(key)!;
    // best registration first: its features and issues are the merged view's
    const order = ms
      .map((m, i) => ({ m, i }))
      .sort((a, b) => a.m.camera.rmsPx - b.m.camera.rmsPx);
    const best = order[0].m;
    const isWedge = plan.pieces[piece].kind === 'wedge';
    const analyses: {
      m: MeasuredV3;
      a?: FrameAnalysis;
      w: WindowEstimate[];
    }[] = ms.map((m) => {
      if (isWedge)
        return { m, w: analyseWedge(plan, m, opts.fieldPrior ?? 0.02) };
      const a = analyseFrame(plan, m, photo, opts);
      return { m, a, w: a?.windows ?? [] };
    });

    const ok = analyses.filter((x) => x.w.length > 0);
    const report: ViewReport = {
      photo,
      piece,
      frames: ms.length,
      noField: analyses.length - ok.length,
      common: { dE: 0, white: 0, black: 0 },
      windows: { full: 0, weighted: 0, excluded: 0 },
      classes: {},
      kExcluded: [],
    };
    const issues: QualityIssue[] = [];
    const seen = new Set<string>();
    for (const { m } of order)
      for (const i of m.issues)
        if (!seen.has(issueKey(i))) {
          seen.add(issueKey(i));
          issues.push(i);
        }
    let merged: MeasuredV3;
    if (!ok.length) {
      merged = { ...best, issues };
      if (!isWedge)
        issues.push({
          code: 'light-uncertainty',
          severity: 'warn',
          nubs: [],
          message:
            'The illumination field could not be fitted (fewer than 2 usable white pins), so the readings carry no uncertainty and are normalised by the pins as before.',
          retake: 'Retake with the white reference pins in frame, not clipped.',
        });
    } else {
      // merge window by window
      const lists = new Map<string, WindowEstimate[]>();
      for (const x of ok)
        for (const w of x.w) lists.set(w.id, [...(lists.get(w.id) ?? []), w]);
      const mergedW = new Map<string, WindowEstimate>();
      for (const [id, l] of lists) mergedW.set(id, mergeEstimates(l));
      const uncertainty: Record<string, WindowUncertainty> = {};
      const entries: { feature: FeatureKind; sigma: number }[] = [];
      // Birge ratio: the references and the frames of this view agree with their statistical errors, or not
      let chi2 = 0,
        dof = 0;
      // The white-pin and black-pin residuals are not part of it: their scatter is already the empirical sigma_field
      // and sigma_K (leave-one-pin-out, robust spread), so a Birge factor on them would count it twice; only data that
      // are independent of how the sigmas were made are used: the frames of the view against their statistical error.
      for (const w of mergedW.values()) {
        chi2 += w.frameChi2?.chi2 ?? 0;
        dof += w.frameChi2?.dof ?? 0;
      }
      // never below 1: a consistent photo is not made more certain
      const birge = dof >= 3 ? Math.sqrt(Math.max(1, chi2 / dof)) : 1;
      const sum = (
        f: (c: NonNullable<FrameAnalysis['field']['consistency']>) => number,
      ) => ok.reduce((a, x) => a + (x.a ? f(x.a.field.consistency) : 0), 0);
      report.birge = {
        chi2,
        dof,
        factor: birge,
        parts: {
          w: [sum((c) => c.w[0]), sum((c) => c.w[1])],
          k: [sum((c) => c.k[0]), sum((c) => c.k[1])],
        },
      };
      for (const [id, w] of mergedW) {
        // bare wedge tiles are references, not observations
        if (isWedge && id.endsWith(':0')) continue;
        const u0 = windowUncertainty(w);
        const sigma = u0.sigma * birge;
        const status = verdictOf(sigma);
        const u: WindowUncertainty = {
          sigma,
          status,
          ...(status !== 'full' ? { reason: dominantReason(w) } : {}),
        };
        uncertainty[id] = u;
        entries.push({ feature: w.feature, sigma: u.sigma });
        report.windows[u.status]++;
      }
      report.classes = classVerdicts(entries);
      {
        const ws = [...mergedW.values()];
        const m = (get: (w: WindowEstimate) => number) =>
          ws.reduce((a, w) => a + get(w), 0) / Math.max(1, ws.length);
        report.components = {
          stat: m((w) => w.ind.stat),
          field: m((w) => w.sh.field),
          bleed: m((w) => w.sh.bleed),
          frames: m((w) => w.sh.frames),
          glare: m((w) => w.sh.glare),
          K: m((w) => w.sh.K),
        };
      }
      // references of the families: median over the frames
      const white: Partial<Record<FeatureKind, RGB>> = {};
      const black: Partial<Record<FeatureKind, RGB>> = {};
      const fields = ok.flatMap((x) => (x.a ? [x.a.field] : []));
      if (fields.length) {
        for (const fam of Object.keys(fields[0].white) as FeatureKind[]) {
          const ws = fields.flatMap((f) =>
            f.white[fam] ? [f.white[fam]!] : [],
          );
          const ks = fields.flatMap((f) =>
            f.black[fam] ? [f.black[fam]!] : [],
          );
          if (ws.length)
            white[fam] = [0, 1, 2].map((c) => med(ws.map((w) => w[c]))) as RGB;
          if (ks.length)
            black[fam] = [0, 1, 2].map((c) => med(ks.map((k) => k[c]))) as RGB;
        }
        const f0 = fields[0];
        const avg = (get: (f: FrameField) => number) =>
          fields.reduce((s, f) => s + get(f), 0) / fields.length;
        report.order = f0.order;
        report.sigmaField = avg((f) => f.sigmaField);
        report.nWhitePins = f0.nWhitePins;
        report.bleed = f0.bleed;
        report.common.white = avg((f) => f.common.white);
        report.common.black = avg((f) => f.common.black);
        report.light = f0.light;
        report.kExcluded = [...new Set(fields.flatMap((f) => f.kExcluded))];
        report.common.dE = commonError(
          report.common.white,
          report.common.black,
        );
        if (report.common.dE > COMMON_MAX)
          issues.push({
            code: 'light-uncertainty',
            severity: 'warn',
            nubs: [],
            value: report.common.dE,
            message: `The error common to all windows is ${report.common.dE.toFixed(2)} dE00 at L* 50 (limit ${COMMON_MAX}): the white pins fit the light field to ${(100 * report.common.white).toFixed(1)}% and the black level is uncertain by ${report.common.black.toFixed(3)} of white.`,
            retake:
              'Take more frames, or light the piece more evenly and keep the white and black pins unglared.',
          });
      }
      for (const [c, v] of Object.entries(report.classes) as [
        ClassName,
        ClassVerdict,
      ][])
        if (v.status === 'INCONCLUSIVE')
          issues.push({
            code: 'inconclusive-class',
            severity: 'warn',
            nubs: [],
            value: v.medianSigma,
            message: `The ${c} windows of this view are INCONCLUSIVE: ${v.kept} of ${v.windows} are kept (sigma at most ${EXCLUDE_SIGMA} dE00) and their median sigma is ${v.medianSigma.toFixed(2)} dE00 (a class needs 2/3 kept and a median of at most 1.0).`,
            retake:
              'Only this class is affected. More frames, or light without a reflection on these faces, narrow it.',
          });
      // rebuild the readings of the best frame
      const feats = new Map(
        best.features.map((f) => [(f as FeatureBox & { id: string }).id, f]),
      );
      const readings: RawReading[] = best.readings.map((r) => {
        const f = feats.get(r.id);
        const w = mergedW.get(r.id);
        if (w) {
          return {
            ...r,
            lin: [0, 1, 2].map((c) => w.v[c] * w.scale[c]) as RGB,
            n: Math.min(r.n, ...lists.get(r.id)!.map((e) => e.n)),
            clipFrac: Math.max(...lists.get(r.id)!.map((e) => e.clipFrac)),
            central: undefined,
          };
        }
        if (f && f.feature.startsWith('pin') && !isWedge) {
          const colour = pinPlace(plan, f.unit ?? 0).colour;
          const W = white[f.feature];
          if (!W) return r;
          if (colour === 'W') return { ...r, lin: W, central: undefined };
          const K = black[f.feature];
          if (!K) return r;
          return {
            ...r,
            lin: [0, 1, 2].map((c) => K[c] * W[c]) as RGB,
            central: undefined,
          };
        }
        return r;
      });
      merged = { ...best, readings, issues, uncertainty };
    }
    (photo === 'F' ? res.F : res.T).push(merged);
    res.views.push(report);
  }
  return res;
}
