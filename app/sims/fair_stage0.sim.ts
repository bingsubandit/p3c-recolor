// Stage 0 of project/research/v2-fair-test-plan.md: data preparation and checks. NO fit, no locked set, no sample
// window enters any check (only reference windows: K and W pins, bare halves, W nubs, paper).
// Run: npx vitest run -c sims/vitest.sims.config.ts sims/fair_stage0.sim.ts   (seconds; writes SIM_OUT or
// ../project/research/v2-fair-test/stage0/). Env: V2_DNG = path of APC_0039.dng (not in git).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import { WHITE_LEVEL } from '../src/lib/filaments';
import { blackVWindows } from '../src/lib/calibration/blackV/plan';
import { readDngFile } from '../src/lib/calibration/raw/file';
import { PAPER_CLIP_MAX } from '../src/lib/calibration/v3/paper';
import { quadPixels, statOf } from '../src/lib/calibration/v3/sample';
import { adValue } from '../src/lib/lightmodel/v2/ad';
import { runKernel } from '../src/lib/lightmodel/v2/kernel';
import { slabCase, v2Input } from '../src/lib/lightmodel/verify/harness';
import { shippedV2 } from './plateALib';
import { loadV, predictDet, top1d, WEDGE_ROWS } from './globalRefitLib';
import { p1Items } from './globalRefitLib';

it('stage 0', async () => {
  const root = process.env.ROOT ?? '..';
  const out =
    process.env.SIM_OUT ?? `${root}/project/research/v2-fair-test/stage0`;
  mkdirSync(out, { recursive: true });
  const W0 = WHITE_LEVEL; // 0.85
  const K0 = 0.03 * W0; // 0.0255, the registered K/W expectation of control 1

  const sha = (f: string) =>
    createHash('sha256').update(readFileSync(f)).digest('hex');
  const rd = (f: string) => JSON.parse(readFileSync(`${root}/${f}`, 'utf8'));
  const med = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    const n = s.length;
    return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN;
  };
  const q90 = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    const p = 0.9 * (s.length - 1);
    const i = Math.floor(p);
    return s[i] + (s[Math.min(s.length - 1, i + 1)] - s[i]) * (p - i);
  };
  const lum = (v: RGB) => 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  const r4 = (x: number) => +x.toFixed(4);
  const rv = (v: number[]) => v.map(r4);

  // ---- Display P3 -> linear sRGB. P3 and sRGB share the transfer curve, so the correction is a matrix on the linear
  // values the stored data hold (CSS Color 4 matrices, product computed here at full precision).
  const P3_TO_XYZ = [
    [0.4865709486482162, 0.26566769316909306, 0.1982172852343625],
    [0.2289745640697488, 0.6917385218365064, 0.079286914093745],
    [0.0, 0.04511338185890264, 1.043944368900976],
  ];
  const XYZ_TO_SRGB = [
    [3.2409699419045226, -1.537383177570094, -0.4986107602930034],
    [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559],
    [0.05563007969699366, -0.20397695888897652, 1.0569715142428786],
  ];
  const mm = (a: number[][], b: number[][]) =>
    a.map((r) => b[0].map((_, j) => r.reduce((s, x, k) => s + x * b[k][j], 0)));
  const M = mm(XYZ_TO_SRGB, P3_TO_XYZ);
  const p3 = (v: RGB): RGB =>
    M.map((r) =>
      Math.max(1e-6, r[0] * v[0] + r[1] * v[1] + r[2] * v[2]),
    ) as RGB;

  // ---- fold windows
  interface Win {
    id: string;
    fold: string;
    photo: string;
    role: 'sample' | 'K' | 'W' | 'KW-aux';
    recipe: string;
    stored: RGB; // linear, as stored (sRGB decode for the JPEG sets)
    p3: RGB; // Display P3 correction (JPEG sets), equal to stored for DNG sets
    src: string;
  }
  const wins: Win[] = [];
  const sources: Record<string, string> = {};
  const addSrc = (f: string) =>
    (sources[f] = sha(f.startsWith('/') ? f : `${root}/${f}`));

  // P1: IMG_2751 stored medians (samples.json)
  const SJ = 'project/prototypes/samples.json';
  addSrc(SJ);
  const S = rd(SJ) as Record<string, { median: number[] }>;
  const lin = (c: number) => {
    const x = c / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  const p1lin = (k: string): RGB => S[k].median.map(lin) as RGB;
  const p1names: Record<string, string> = {
    r1_1: 'C',
    r1_2: 'M',
    r1_3: 'Y',
    r1_4: 'K wall (K reference)',
    r1_5: 'W nub (W reference)',
    r2_13: 'W nub (W reference)',
    r3_13: 'W nub (W reference)',
  };
  for (const it1 of p1Items().items) p1names[it1.key] = it1.name;
  for (const k of Object.keys(S).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  )) {
    const row = Number(k[1]);
    const role: Win['role'] =
      k === 'r1_4'
        ? 'K'
        : k === 'r1_5' || k === 'r2_13' || k === 'r3_13'
          ? 'W'
          : 'sample';
    const v = p1lin(k);
    wins.push({
      id: `P1:${k}`,
      fold: `P1r${row}`,
      photo: 'IMG_2751',
      role,
      recipe: p1names[k] ?? k,
      stored: v,
      p3: p3(v),
      src: SJ,
    });
  }

  // WDG: wedge_lin.json (p30 statistic, linear, sRGB-decoded), photos p1..p3 = IMG_2785..2787
  const WJ = 'project/research/joint-fit/results/wedge_lin.json';
  addSrc(WJ);
  const WL = rd(WJ) as Record<
    string,
    Record<string, { overW: RGB; overK: RGB }[]>
  >;
  const THICK = [0.2, 0.4, 0.6, 0.8, 1.2, 1.6];
  for (const [pi, pk] of ['p1', 'p2', 'p3'].entries())
    for (const name of Object.keys(WEDGE_ROWS)) {
      const rows = WL[pk][name];
      const add = (id: string, role: Win['role'], v: RGB, recipe: string) =>
        wins.push({
          id: `WDG:${pk}:${name}:${id}`,
          fold: 'WDG',
          photo: `IMG_${2785 + pi}`,
          role,
          recipe,
          stored: v,
          p3: p3(v),
          src: WJ,
        });
      add('bareK', 'K', rows[0].overK, 'bare K half');
      add('bareW', 'W', rows[0].overW, 'bare W half');
      THICK.forEach((t, ti) => {
        add(`${t}:K`, 'sample', rows[ti + 1].overK, `${name} ${t} mm over K`);
        add(`${t}:W`, 'sample', rows[ti + 1].overW, `${name} ${t} mm over W`);
      });
    }

  // V1, V2: RAW linear readings (DNG decode to linear sRGB, no P3 involved)
  const MV1 = 'project/test-prints/black-V/post-V1/measured-V1.json';
  const MV2 = 'project/test-prints/black-V/post-V1/measured-V2.json';
  addSrc(MV1);
  addSrc(MV2);
  const vs = loadV(root);
  const vw = blackVWindows(vs.plan);
  const vById = new Map(vw.map((w) => [w.id + '|' + w.piece, w]));
  void vById;
  const vFold = (piece: number) => (piece === 0 ? 'V1' : 'V2');
  const vPhoto = (w: { piece: number; photo: string }) =>
    w.piece === 0
      ? w.photo === 'F'
        ? 'APC_0046 (F)'
        : 'APC_0043 (T)'
      : 'APC_0039 (T)';
  const vPairs: Record<string, Set<string>> = {};
  for (const w of vw) {
    const rr = w.piece === 0 ? vs.v1 : vs.v2;
    if (!rr[w.id]) continue;
    if (w.piece === 1 && w.photo === 'F') continue;
    const v = rr[w.id] as RGB;
    const role: Win['role'] =
      w.feature === 'pin' || w.feature === 'bare'
        ? w.backing === 'K'
          ? 'K'
          : 'W'
        : 'sample';
    wins.push({
      id: `${vFold(w.piece)}:${w.photo}:${w.id}`,
      fold: vFold(w.piece),
      photo: vPhoto(w),
      role,
      recipe: `${w.feature} ${w.backing} ${w.depthMm ?? 0} mm`,
      stored: v,
      p3: v,
      src: w.piece === 0 ? MV1 : MV2,
    });
    if (role === 'sample' && w.refs) {
      const key = `${vFold(w.piece)}:${w.photo}`;
      (vPairs[key] ??= new Set()).add(`${w.refs.k}|${w.refs.w}`);
    }
  }

  // ---- manifest
  const folds = ['P1r1', 'P1r2', 'P1r3', 'WDG', 'V1', 'V2'];
  const manifest: Record<string, unknown> = {
    generated: 'Stage 0, v2-fair-test-plan.md',
    sources,
    folds: {} as Record<string, unknown>,
  };
  const counts: Record<
    string,
    { scored: number; refs: number; photos: string[] }
  > = {};
  for (const f of folds) {
    const ws = wins.filter((w) => w.fold === f);
    counts[f] = {
      scored: ws.filter((w) => w.role === 'sample').length,
      refs: ws.filter((w) => w.role !== 'sample').length,
      photos: [...new Set(ws.map((w) => w.photo))],
    };
    const body = ws.map((w) => ({
      id: w.id,
      role: w.role,
      recipe: w.recipe,
      photo: w.photo,
      stored_lin: rv(w.stored),
      p3_lin: rv(w.p3),
    }));
    (manifest.folds as Record<string, unknown>)[f] = {
      ...counts[f],
      windowsSha256: createHash('sha256')
        .update(JSON.stringify(body))
        .digest('hex'),
      windows: body,
    };
  }
  const total = folds.reduce((s, f) => s + counts[f].scored, 0);
  manifest.totalScored = total;
  writeFileSync(`${out}/manifest.json`, JSON.stringify(manifest, null, 1));

  // ---- P3 effect per fold (sample windows), raw footing and the common-scorer footing
  const lab = (v: RGB) => linToLab(v);
  const dE = (a: RGB, b: RGB) => deltaE00(lab(a), lab(b));
  const toFoot = (v: RGB, y: RGB, kind: 'W1' | 'KW', k?: RGB, w?: RGB): RGB => {
    if (kind === 'W1') return v.map((x, c) => W0 * (x / (w as RGB)[c])) as RGB;
    void y;
    return v.map(
      (x, c) =>
        K0 +
        ((x - (k as RGB)[c]) / ((w as RGB)[c] - (k as RGB)[c])) * (W0 - K0),
    ) as RGB;
  };
  const p3Rows: Record<string, unknown>[] = [];
  for (const f of folds) {
    const ws = wins.filter((w) => w.fold === f);
    const raw: number[] = [];
    const scored: number[] = [];
    for (const w of ws.filter((x) => x.role === 'sample')) {
      raw.push(dE(w.stored, w.p3));
      let refs: { k?: Win; w?: Win } = {};
      if (f.startsWith('P1r')) {
        refs = { w: ws.find((x) => x.role === 'W') };
        scored.push(
          dE(
            toFoot(w.stored, w.stored, 'W1', undefined, refs.w!.stored),
            toFoot(w.p3, w.p3, 'W1', undefined, refs.w!.p3),
          ),
        );
      } else if (f === 'WDG') {
        const [, pk, name] = w.id.split(':');
        const kr = wins.find((x) => x.id === `WDG:${pk}:${name}:bareK`)!;
        const wr = wins.find((x) => x.id === `WDG:${pk}:${name}:bareW`)!;
        scored.push(
          dE(
            toFoot(w.stored, w.stored, 'KW', kr.stored, wr.stored),
            toFoot(w.p3, w.p3, 'KW', kr.p3, wr.p3),
          ),
        );
      } else scored.push(0);
    }
    p3Rows.push({
      fold: f,
      n: raw.length,
      rawMedian: r4(med(raw)),
      rawP90: r4(q90(raw)),
      scoredFootingMedian: r4(med(scored)),
      scoredFootingP90: r4(q90(scored)),
      note:
        f === 'V1' || f === 'V2'
          ? 'RAW DNG linear readings: no P3 decode involved, correction 0 by construction'
          : f === 'P1r1'
            ? 'W-nub one-point footing (v = 0.85 y/y_W)'
            : f === 'WDG'
              ? 'two-point footing with the same row bare K and W halves'
              : 'W-nub one-point footing',
    });
  }
  writeFileSync(`${out}/p3_effect.json`, JSON.stringify(p3Rows, null, 1));

  // ---- kernel check: black prediction at albedo 0
  const fres = (n: number, th: number) => {
    const ci = Math.cos(th);
    const st = Math.sin(th) / n;
    const ct = Math.sqrt(1 - st * st);
    const rs = ((ci - n * ct) / (ci + n * ct)) ** 2;
    const rp = ((n * ci - ct) / (n * ci + ct)) ** 2;
    return (rs + rp) / 2;
  };
  const hemi = (n: number) => {
    // directional-hemispherical external reflectance averaged over the cosine-weighted hemisphere
    const N = 20000;
    let s = 0;
    for (let i = 0; i < N; i++) {
      const th = ((i + 0.5) / N) * (Math.PI / 2);
      s += fres(n, th) * 2 * Math.sin(th) * Math.cos(th);
    }
    return s * (Math.PI / 2 / N);
  };
  const riOf = (n: number) => 1 - (1 - hemi(n)) / (n * n);
  const deg = (d: number) => (d * Math.PI) / 180;

  const nPla = [1.46, 1.5];
  const kernel: Record<string, unknown> = {};
  for (const n of nPla) {
    const ri = riOf(n);
    const base = {
      ...shippedV2(),
      dark: [],
      ri,
      blackModel: 'physical' as const,
    };
    const m0 = {
      ...base,
      filaments: base.filaments.map((f, i) =>
        i === 3 ? { ...f, alb: [0, 0, 0] as RGB } : f,
      ),
    };
    const solo = (s: number) => ({ comps: [s], ratios: [1] });
    const bareK = predictDet(m0, solo(3), top1d(4, 0));
    const bareKship = predictDet({ ...base, dark: [] }, solo(3), top1d(4, 0));
    const bareW = predictDet({ ...base }, solo(4), top1d(5, 0));
    // thick opaque slabs, adding-doubling and Monte Carlo, albedo 0 and shipped K albedo
    const slab = (alb: number, mut: number) =>
      v2Input(
        slabCase({ depth: 1.2, mut, alb, ri, backing: { kind: 'escape' } }),
        200000,
        7,
      );
    const ad0 = adValue(slab(0, base.filaments[3].mut[1])).value;
    const mc0 = runKernel(slab(0, base.filaments[3].mut[1]));
    const ad0thin = adValue(
      v2Input(
        slabCase({
          depth: 0.05,
          mut: 20,
          alb: 0,
          ri,
          backing: { kind: 'escape' },
        }),
        1,
        1,
      ),
    ).value;
    kernel[`n=${n}`] = {
      ri: r4(ri),
      hemisphericalFresnelAverage: r4(hemi(n)),
      fresnelNormal: r4(fres(n, 0)),
      fresnel20deg: r4(fres(n, deg(20))),
      fresnel45deg: r4(fres(n, deg(45))),
      fresnel60deg: r4(fres(n, deg(60))),
      bareKHalf_albedo0: bareK.map((x) => +x.toExponential(3)),
      bareKHalf_shippedAlbedo: rv(bareKship),
      bareWHalf_shipped: rv(bareW),
      thickKSlab1p2mm_albedo0_AD: +ad0.toExponential(3),
      thickKSlab1p2mm_albedo0_MC200k: +(mc0.value as number).toExponential(3),
      thinNonscatteringSlab0p05mm_AD: r4(ad0thin),
      note: 'values are reflectances (white = 1 in kernel units); 0 means no external surface term',
    };
  }
  writeFileSync(
    `${out}/kernel_black_surface.json`,
    JSON.stringify(kernel, null, 1),
  );

  // ---- T-b stage-0: implied flare from reference windows only
  const FRES_ANGLES = { normal: 0, deg20: 20, deg45: 45, deg60: 60 };
  const lumY = (v: RGB) => lum(v);
  interface Pair {
    k: RGB;
    w: RGB;
    label: string;
  }
  const pairsOf = (f: string, photo: string): Pair[] => {
    const ws = wins.filter((w) => w.fold === f && w.photo === photo);
    if (f.startsWith('P1r')) return [];
    if (f === 'WDG')
      return Object.keys(WEDGE_ROWS).map((name) => {
        const pk = `p${Number(photo.slice(4)) - 2784}`;
        const k = ws.find((x) => x.id === `WDG:${pk}:${name}:bareK`)!;
        const w = ws.find((x) => x.id === `WDG:${pk}:${name}:bareW`)!;
        return { k: k.p3, w: w.p3, label: `${pk} ${name}` };
      });
    // V1, V2: the (k, w) pairs the sample windows reference, in this photo
    const key = `${f}:${photo.includes('(F)') ? 'F' : 'T'}`;
    const byId = new Map(
      ws.map((x) => [x.id.split(':').slice(2).join(':'), x]),
    );
    const res: Pair[] = [];
    for (const s of vPairs[key] ?? []) {
      const [ki, wi] = s.split('|');
      const k = byId.get(ki),
        w = byId.get(wi);
      if (k && w) res.push({ k: k.p3, w: w.p3, label: `${ki} / ${wi}` });
    }
    return res;
  };
  const tb: Record<string, unknown>[] = [];
  const photosTb: {
    fold: string;
    photo: string;
    pairs: Pair[];
    note: string;
  }[] = [];
  {
    const ws = wins.filter((w) => w.fold.startsWith('P1r'));
    const kref = ws.find((w) => w.role === 'K')!;
    const wrefs = ws.filter((w) => w.role === 'W');
    photosTb.push({
      fold: 'P1',
      photo: 'IMG_2751',
      pairs: wrefs.map((w) => ({
        k: kref.p3,
        w: w.p3,
        label: `r1_4 / ${w.id.slice(3)}`,
      })),
      note: 'K is a 1.2 mm K wall over a cavity (r1_4), not a bare opaque slab; one K for the whole photo',
    });
  }
  for (const [f, photos] of [
    ['WDG', ['IMG_2785', 'IMG_2786', 'IMG_2787']],
    ['V1', ['APC_0046 (F)', 'APC_0043 (T)']],
    ['V2', ['APC_0039 (T)']],
  ] as const)
    for (const photo of photos)
      photosTb.push({ fold: f, photo, pairs: pairsOf(f, photo), note: '' });

  for (const ph of photosTb) {
    const row: Record<string, unknown> = {
      fold: ph.fold,
      photo: ph.photo,
      nPairs: ph.pairs.length,
      note: ph.note,
    };
    const rho = ph.pairs.map((p) => lumY(p.k) / lumY(p.w));
    row.rhoLumMedian = r4(med(rho));
    row.rhoLumRange = [r4(Math.min(...rho)), r4(Math.max(...rho))];
    row.rhoPerChannelMedian = [0, 1, 2].map((c) =>
      r4(med(ph.pairs.map((p) => p.k[c] / p.w[c]))),
    );
    for (const n of nPla) {
      const byAngle: Record<string, unknown> = {};
      for (const [an, d] of Object.entries(FRES_ANGLES)) {
        const s = fres(n, deg(d));
        // e = (rho R_W - s) / (1 - rho), R_W = 0.85; percent of white
        const e = ph.pairs.map((p) => {
          const r = lumY(p.k) / lumY(p.w);
          return (100 * ((r * W0 - s) / (1 - r))) / W0;
        });
        const eCh = [0, 1, 2].map((c) =>
          r4(
            med(
              ph.pairs.map((p) => {
                const r = p.k[c] / p.w[c];
                return (100 * ((r * W0 - s) / (1 - r))) / W0;
              }),
            ),
          ),
        );
        const m = med(e);
        const hi = Math.max(...e);
        const verdict =
          hi < 0
            ? 'negative beyond noise'
            : m < 0
              ? 'negative within pair spread'
              : m < 0.2
                ? 'below 0.2 %'
                : m <= 3
                  ? 'in band 0.2 to 3 %'
                  : 'above 3 %';
        byAngle[an] = {
          surfaceTerm: r4(s),
          impliedFlarePctWhiteMedian: r4(m),
          range: [r4(Math.min(...e)), r4(hi)],
          perChannelMedian: eCh,
          verdict,
        };
      }
      row[`n=${n}`] = byAngle;
    }
    row.pairs = ph.pairs.map((p) => ({
      label: p.label,
      rhoLum: r4(lumY(p.k) / lumY(p.w)),
      kLin: rv(p.k),
      wLin: rv(p.w),
    }));
    tb.push(row);
  }
  // frame repeatability of the K/W ratio in V1 (second frames 0045 for F, 0044 for T): reference windows only
  const frameRep: Record<string, unknown> = {};
  for (const [a, b] of [
    ['V1_F_APC_0046', 'V1_F_APC_0045'],
    ['V1_T_APC_0043', 'V1_T_APC_0044'],
  ]) {
    const A = rd(`data/measurements/black_v/${a}.json`).readings as Record<
      string,
      { lin: RGB }
    >;
    const B = rd(`data/measurements/black_v/${b}.json`).readings as Record<
      string,
      { lin: RGB }
    >;
    addSrc(`data/measurements/black_v/${a}.json`);
    addSrc(`data/measurements/black_v/${b}.json`);
    const ks = Object.keys(A).filter((k) => /pin|bare/.test(k) && B[k]);
    const ids = ks.filter((k) => /K|:pin(Low|Mid):(1|3|5|7|9)/.test(k));
    void ids;
    // K/W pairs from the V1 sample references
    const key = `V1:${a.includes('_F_') ? 'F' : 'T'}`;
    const rA: number[] = [];
    const rB: number[] = [];
    for (const s of vPairs[key] ?? []) {
      const [ki, wi] = s.split('|');
      if (A[ki] && A[wi] && B[ki] && B[wi]) {
        rA.push(lumY(A[ki].lin) / lumY(A[wi].lin));
        rB.push(lumY(B[ki].lin) / lumY(B[wi].lin));
      }
    }
    frameRep[`${a} vs ${b}`] = {
      nPairs: rA.length,
      rhoMedianA: r4(med(rA)),
      rhoMedianB: r4(med(rB)),
      medianAbsDiffRho: r4(med(rA.map((x, i) => Math.abs(x - rB[i])))),
    };
  }
  writeFileSync(
    `${out}/tb_survival.json`,
    JSON.stringify({ rows: tb, frameRepeatV1: frameRep }, null, 1),
  );

  // ---- paper: availability and W-top-over-paper ratios
  const paper: Record<string, unknown> = {};
  const ratio = (w: RGB, p: RGB) => w.map((x, c) => x / p[c]) as RGB;
  {
    // (1) plate A' set D, frames D10 to D12 piece A (DNG, stored paper cells)
    const rows: unknown[] = [];
    for (const k of ['D10_T_A', 'D11_T_A', 'D12_T_A']) {
      const f = `data/measurements/plate_v3_A/D_vigfix/${k}.json`;
      addSrc(f);
      const d = rd(f);
      const cells = (d.paper as { x: number; reading: { lin: RGB } }[]).map(
        (c) => ({ x: c.x, lin: c.reading.lin }),
      );
      const feat = new Map<string, number>(
        (d.features as { id: string; corners3d: number[][] }[]).map((x) => [
          x.id,
          x.corners3d.reduce((s, c) => s + c[0], 0) / x.corners3d.length,
        ]),
      );
      const interp = (x: number): RGB => {
        const cs = [...cells].sort((a, b) => a.x - b.x);
        let lo = cs[0],
          hi = cs[cs.length - 1];
        for (let i = 0; i + 1 < cs.length; i++)
          if (x >= cs[i].x && x <= cs[i + 1].x) {
            lo = cs[i];
            hi = cs[i + 1];
          }
        const t =
          hi.x === lo.x
            ? 0
            : Math.min(1, Math.max(0, (x - lo.x) / (hi.x - lo.x)));
        return lo.lin.map((v, c) => v + t * (hi.lin[c] - v)) as RGB;
      };
      const wp = ['T:pinTop:0', 'T:pinTop:2', 'T:pinTop:4'].map((id) => {
        const r = (d.readings as { id: string; lin: RGB }[]).find(
          (x) => x.id === id,
        )!;
        const pap = interp(feat.get(id)!);
        const q = ratio(r.lin, pap);
        return { id, ratioRGB: rv(q), ratioLum: r4(lum(r.lin) / lum(pap)) };
      });
      rows.push({
        frame: k,
        nPaperCells: cells.length,
        paperRangeLum: [
          r4(Math.min(...cells.map((c) => lum(c.lin)))),
          r4(Math.max(...cells.map((c) => lum(c.lin)))),
        ],
        wPinTopOverPaper: wp,
      });
    }
    paper['plateAprimeD_pieceA'] = rows;
  }
  {
    // (2) lateral-bleed coupon A, overhead top-face frames and wall frames (DNG, stored W block and the paper beside it)
    const f = 'data/measurements/bleedA_exploratory.json';
    addSrc(f);
    const d = rd(f) as {
      rows: { id: string; face: string; raw: RGB; paper: RGB; label: string }[];
    };
    paper['couponA_WBlock'] = d.rows
      .filter((r) => r.id.startsWith('A|W block|centre6'))
      .map((r) => ({
        face: r.face,
        label: r.label,
        ratioRGB: rv(ratio(r.raw, r.paper)),
        ratioLum: r4(lum(r.raw) / lum(r.paper)),
      }));
  }
  {
    // (3) wedge photo 1 (JPEG, p30 statistic; bare W half over the paper cells left of the rows)
    const pp = WL.p1_paper as unknown as RGB[]; // (300,800), (300,1100), (1250,800), (1250,1100), (750,1400)
    const rowsY: Record<string, number> = {
      Black: 672,
      Magenta: 801,
      White: 940,
      Cyan: 1081,
      Yellow: 1220,
    };
    const out3: unknown[] = [];
    for (const [name, y] of Object.entries(rowsY)) {
      const t = Math.min(1, Math.max(0, (y - 800) / 300));
      const pap = pp[0].map((v, c) => v + t * (pp[1][c] - v)) as RGB;
      const w = WL.p1[name][0].overW;
      out3.push({
        row: name,
        ratioRGB: rv(ratio(w, pap)),
        ratioLum: r4(lum(w) / lum(pap)),
      });
    }
    paper['wedgeP1_bareW_over_paper_JPEG_p30'] = out3;
    paper['wedgeP1_paperCells'] = pp.map(rv);
  }

  // (4) paper cells read from the DNG frames of V1 (F 0046, T 0043) and V2 (T 0039), same statistic as the app
  //     (median of an 8-cell strip), cells placed by eye on the decoded upright image (size in `size`)
  interface CellSpec {
    name: string;
    quads: [number, number][][]; // pixel quads
  }
  const cells = (
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    n: number,
  ): [number, number][][] =>
    Array.from({ length: n }, (_, i) => {
      const a = x0 + ((x1 - x0) * i) / n;
      const b = x0 + ((x1 - x0) * (i + 1)) / n;
      return [
        [a, y0],
        [b, y0],
        [b, y1],
        [a, y1],
      ];
    });
  const dngSpecs: {
    key: string;
    file: string | undefined;
    strips: Record<string, [number, number, number, number]>;
    photoLabel: string;
  }[] = [
    {
      key: 'V1_T_APC_0043',
      file: `${root}/data/photos/APC_0043.dng`,
      photoLabel: 'APC_0043 (T)',
      strips: {
        above: [160, 1440, 160, 480],
        below: [160, 1440, 1160, 1480],
      },
    },
    {
      key: 'V1_F_APC_0046',
      file: `${root}/data/photos/APC_0046.dng`,
      photoLabel: 'APC_0046 (F)',
      strips: { frontOfPiece: [140, 1380, 1180, 1420] },
    },
    {
      key: 'V2_T_APC_0039',
      file: process.env.V2_DNG,
      photoLabel: 'APC_0039 (T)',
      strips: {
        above: [440, 1560, 120, 440],
        below: [440, 1560, 1085, 1160],
      },
    },
  ];
  const dngPaper: Record<string, unknown> = {};
  for (const sp of dngSpecs) {
    if (!sp.file || !existsSync(sp.file)) {
      dngPaper[sp.key] = { available: false, reason: 'DNG file not present' };
      continue;
    }
    addSrc(sp.file.startsWith(root) ? sp.file.slice(root.length + 1) : sp.file);
    const dec = await readDngFile(
      new Blob([new Uint8Array(readFileSync(sp.file))]),
      2400,
    );
    const image = dec.image;
    const res: Record<string, unknown> = { size: [image.width, image.height] };
    for (const [sn, [x0, x1, y0, y1]] of Object.entries(sp.strips)) {
      const cs = cells(x0, x1, y0, y1, 8).map((q, i) => {
        const px = quadPixels(
          image,
          q.map(([x, y]) => ({ x, y })),
        );
        const st = statOf(px, 'median');
        return {
          cell: i,
          xMid: (q[0][0] + q[1][0]) / 2,
          quad: q,
          lin: rv(st.lin),
          n: st.n,
          clipFrac: r4(st.clipFrac),
          crushFrac: r4(st.crushFrac),
          spread: r4(st.spread),
          usable: st.n > 0 && st.clipFrac <= PAPER_CLIP_MAX,
        };
      });
      const ok = cs.filter((c) => c.usable);
      const ys = ok.map((c) => lum(c.lin as RGB));
      res[sn] = {
        cells: cs,
        nUsable: ok.length,
        lumRange: ys.length ? [r4(Math.min(...ys)), r4(Math.max(...ys))] : null,
        lumMaxOverMin: ys.length ? r4(Math.max(...ys) / Math.min(...ys)) : null,
      };
    }
    // W bare halves of the frame (T views): reading over the nearest paper cell in x, above strip
    const wrs = wins.filter(
      (w) => w.photo === sp.photoLabel && w.role === 'W' && /bare/.test(w.id),
    );
    const jf = sp.key.startsWith('V1')
      ? `data/measurements/black_v/${sp.key}.json`
      : `data/measurements/black_v/${sp.key}.json`;
    const rec = rd(jf).readings as Record<
      string,
      { lin: RGB; win?: number[][] }
    >;
    const strips = res as Record<
      string,
      { cells: { xMid: number; lin: RGB; usable: boolean }[] }
    >;
    const ratios: unknown[] = [];
    for (const w of wrs) {
      const id = w.id.split(':').slice(2).join(':');
      const r = rec[id];
      if (!r?.win) continue;
      const cx = r.win.reduce((s, p) => s + p[0], 0) / r.win.length;
      for (const sn of Object.keys(sp.strips)) {
        const cand = strips[sn].cells.filter((c) => c.usable);
        if (!cand.length) continue;
        const near = cand.sort(
          (a, b) => Math.abs(a.xMid - cx) - Math.abs(b.xMid - cx),
        )[0];
        ratios.push({
          window: id,
          strip: sn,
          ratioRGB: rv(ratio(r.lin, near.lin)),
          ratioLum: r4(lum(r.lin) / lum(near.lin)),
        });
      }
    }
    res.wBareHalfOverPaper = ratios;
    dngPaper[sp.key] = res;
  }
  paper['dngPaperCells'] = dngPaper;
  writeFileSync(`${out}/paper.json`, JSON.stringify(paper, null, 1));
  writeFileSync(`${out}/sources_sha256.json`, JSON.stringify(sources, null, 1));
  writeFileSync(
    `${out}/summary_counts.json`,
    JSON.stringify({ counts, total }, null, 1),
  );
  console.log(JSON.stringify({ counts, total, p3Rows }, null, 1));
});
