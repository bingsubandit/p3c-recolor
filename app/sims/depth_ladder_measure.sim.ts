// Depth ladder (project/test-prints/depth-ladder/): measure the cells of one photo with the card's normalisation
// (cardMeasure.ts: sampleWin, two-point 'kw' normalizeLin, W flat-fielded along the row by lineAt, W_BLEED),
// the photo-quality checks of the card (diagnoseBands, clip, K level, patch size) and the edge-bleed windows.
// Usage (from app/): DL_PREFIX=<decoded prefix> DL_OUT=<out.json> npx vitest run -c sims/vitest.sims.config.ts sims/depth_ladder_measure.sim.ts
// DECODED_PREFIX is the output prefix of bleed_decode.ts (PREFIX.f32, PREFIX.json). Corners: detectCard of the K|W strip pattern.
import { readFileSync, writeFileSync } from 'node:fs';
import { detectCard } from '../src/lib/calibration/cardDetect';
import { fromDetector } from '../src/lib/calibration/cardDetectJob';
import {
  cardHomography,
  lineAt,
  project,
  sampleWin,
  stripWin,
  winPx,
  type Corners,
  type Win,
} from '../src/lib/calibration/cardMeasure';
import {
  CLIP_LIN,
  DEFAULT_BLACK_BASE,
  DEFAULT_WHITE_BASE,
  MAX_NUB_BLACK,
  W_BLEED,
  diagnoseBands,
  normalizeLin,
} from '../src/lib/calibration/measure';
import { QUALITY } from '../src/lib/calibration/photoQuality';
import { CARD } from '../src/lib/calibration/card';
import { deltaE00, linToLab } from '../src/lib/color';
import type { RGB } from '../src/lib/color';

import { it } from 'vitest';
const prefix = process.env.DL_PREFIX!,
  outFile = process.env.DL_OUT!;
it('measure the depth ladder', () => {
  const LAYOUT = JSON.parse(
    readFileSync(
      new URL(
        '../../project/test-prints/depth-ladder/layout.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const items = LAYOUT.items as {
    kind: 'strip' | 'cell';
    u0: number;
    u1: number;
    depth: number;
    state: number;
    name: string;
  }[];
  const strips = items
    .filter((i) => i.kind === 'strip')
    .map((s) => ({
      kind: (s.state === 3 ? 'black' : 'white') as 'black' | 'white',
      u0: s.u0,
      u1: s.u1,
    }));
  const m = JSON.parse(readFileSync(prefix + '.json', 'utf8'));
  const buf = readFileSync(prefix + '.f32');
  const f = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
  const N = m.width * m.height;
  const dataF32 = new Float32Array(N * 4);
  const data = new Uint8ClampedArray(N * 4);
  const enc = (v: number) =>
    Math.round(
      255 *
        Math.min(
          1,
          Math.max(
            0,
            v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055,
          ),
        ),
    );
  for (let i = 0; i < N; i++)
    for (let c = 0; c < 3; c++) {
      dataF32[i * 4 + c] = f[i * 3 + c];
      data[i * 4 + c] = enc(f[i * 3 + c]);
      data[i * 4 + 3] = 255;
      dataF32[i * 4 + 3] = 1;
    }
  const img = {
    width: m.width,
    height: m.height,
    data,
    dataF32,
    linear: true as const,
  };

  const det = detectCard(img, { width: 123, height: 10, strips });
  if (!det.corners) throw new Error('not detected: ' + det.reasons.join('; '));
  const corners = det.corners.map(fromDetector) as Corners;
  const H = cardHomography(123, 10, corners)!;
  const V0 = (CARD.cellH - CARD.patch) / 2,
    V1 = V0 + CARD.patch; // the measuring band, as cardMeasure's bandOf
  const poly = (w: Win) =>
    [
      project(H, w.u0, w.v0),
      project(H, w.u1, w.v0),
      project(H, w.u1, w.v1),
      project(H, w.u0, w.v1),
    ].map((p) => [p.x, p.y]);
  const avg = (l: RGB[]): RGB =>
    [0, 1, 2].map((c) => l.reduce((a, r) => a + r[c], 0) / l.length) as RGB;
  const whiteBase = DEFAULT_WHITE_BASE,
    blackBase = DEFAULT_BLACK_BASE;

  // strips
  const S = items
    .map((it, idx) => ({ it, idx }))
    .filter((x) => x.it.kind === 'strip')
    .map(({ it, idx }) => {
      const kind = it.state === 3 ? ('black' as const) : ('white' as const);
      const w = stripWin({ kind, u0: it.u0, u1: it.u1 }, V0, V1);
      const mid = (V0 + V1) / 2;
      return {
        idx,
        name: it.name,
        kind,
        uc: (it.u0 + it.u1) / 2,
        win: w,
        raw: sampleWin(img, H, w),
        top: sampleWin(img, H, { ...w, v1: mid }),
        bot: sampleWin(img, H, { ...w, v0: mid }),
        px: winPx(H, w),
        poly: poly(w),
      };
    });
  const Ws = S.filter((s) => s.kind === 'white'),
    Ks = S.filter((s) => s.kind === 'black');
  const clippedStrips = Ws.filter((s) => s.raw.some((v) => v >= CLIP_LIN)).map(
    (s) => s.name,
  );
  const usableW = Ws.filter((s) => !s.raw.some((v) => v >= CLIP_LIN));
  const lineW = (uc: number): RGB =>
    [0, 1, 2].map((c) =>
      lineAt(
        usableW.map((p) => ({ u: p.uc, y: p.raw[c] })),
        uc,
      ),
    ) as RGB;
  const medK = [0, 1, 2].map((c) => {
    const v = Ks.map((k) => k.raw[c]).sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)];
  }) as RGB;

  // card-wide references (cardMeasure.ts measureCard): every usable strip over its full height; the fallback of a
  // cell whose own strips are flawed
  const vAll = { v0: CARD.patch / 2, v1: CARD.cellH - CARD.patch / 2 };
  const medRGB = (l: RGB[]): RGB =>
    [0, 1, 2].map((c) => {
      const v = l.map((r) => r[c]).sort((a, b) => a - b);
      const n = v.length;
      return n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2;
    }) as RGB;
  const fullK: RGB[] = [],
    fullW: RGB[] = [];
  for (const s of S) {
    const r = sampleWin(img, H, { ...s.win, v0: vAll.v0, v1: vAll.v1 });
    if (s.kind === 'black') {
      if (r.reduce((x, y) => x + y, 0) / 3 <= MAX_NUB_BLACK) fullK.push(r);
    } else if (!r.some((v) => v >= CLIP_LIN)) fullW.push(r);
  }
  const cardK = medRGB(fullK),
    cardW = medRGB(fullW);
  const lab = (lin: RGB) => linToLab(lin);
  const cells = items
    .map((it, idx) => ({ it, idx }))
    .filter((x) => x.it.kind === 'cell')
    .map(({ it, idx }) => {
      const filament = it.state === 1 ? 'Y' : 'W';
      const nb = [idx - 1, idx + 1]
        .filter((j) => j >= 0 && j < items.length)
        .map((j) => ({ j, it: items[j] }));
      const kN = S.filter(
        (s) => s.kind === 'black' && nb.some((n) => n.j === s.idx),
      );
      const K = avg(kN.map((k) => k.raw));
      const uc = (it.u0 + it.u1) / 2;
      const near = [...Ws].sort(
        (a, b) => Math.abs(a.uc - uc) - Math.abs(b.uc - uc),
      )[0];
      const Wc = lineW(uc).map((v) => v * W_BLEED) as RGB;
      const flaw = diagnoseBands(K, near.raw, near.top, near.bot);
      // registered path: own strips (K beside the cell, W flat-fielded x W_BLEED); a flawed cell uses the card-wide strips
      const normOwn = (w: Win, Kk: RGB = K, Ww: RGB = Wc) =>
        normalizeLin(sampleWin(img, H, w), 'kw', {
          white: Ww,
          black: Kk,
          whiteBase,
          blackBase,
        });
      const norm = (w: Win) =>
        flaw
          ? normalizeLin(sampleWin(img, H, w), 'kw', {
              white: cardW,
              black: cardK,
              whiteBase,
              blackBase,
            })
          : normOwn(w);
      const pw: Win = { u0: uc - 1.5, u1: uc + 1.5, v0: V0, v1: V1 };
      const raw = sampleWin(img, H, pw);
      const lin = norm(pw);
      // sensitivity: nearest white strip instead of the line; the row's median black
      const linOwn = normOwn(pw);
      const linNearW = normOwn(pw, K, near.raw.map((v) => v * W_BLEED) as RGB);
      const linMedK = normOwn(pw, medK);
      const bleed: Record<string, { lin: RGB; lab: number[] }> = {};
      for (const s of [2, 3, 4]) {
        const w: Win = { u0: uc - s / 2, u1: uc + s / 2, v0: V0, v1: V1 };
        const l = norm(w);
        bleed[`sq${s}`] = { lin: l, lab: lab(l) };
      }
      // strips of the cell: width wd mm, centre at inset mm from the left / right edge of the cell
      const side = (e: number, sgn: 1 | -1) => (e + sgn * 0) as number;
      void side;
      for (const [sd, e] of [
        ['L', it.u0],
        ['R', it.u1],
      ] as const)
        for (const wd of [1, 2, 3])
          for (const ins of [1.5, 2.5, 3.5]) {
            const c = sd === 'L' ? e + ins : e - ins;
            const w: Win = { u0: c - wd / 2, u1: c + wd / 2, v0: V0, v1: V1 };
            const l = norm(w);
            bleed[`${sd}_w${wd}_i${ins}`] = { lin: l, lab: lab(l) };
          }
      const nbKind = (j: number) =>
        j < 0 || j >= items.length
          ? 'end'
          : items[j].kind === 'cell'
            ? 'cell'
            : items[j].state === 3
              ? 'K'
              : 'W';
      return {
        name: it.name,
        filament,
        depth: it.depth,
        u: [it.u0, it.u1],
        left: nbKind(idx - 1),
        right: nbKind(idx + 1),
        raw,
        lin,
        lab: lab(lin),
        fallback: !!flaw,
        labOwn: lab(linOwn),
        labNearW: lab(linNearW),
        labMedK: lab(linMedK),
        K,
        Wc,
        flaw: flaw ?? null,
        patchPx: winPx(H, pw),
        poly: poly(pw),
        cellPoly: poly({ u0: it.u0, u1: it.u1, v0: 0, v1: 10 }),
        bleed,
      };
    });

  // quality
  const Wlum = Ws.map((s) => s.raw.reduce((a, v) => a + v, 0) / 3);
  const Klum = Ks.map((s) => s.raw.reduce((a, v) => a + v, 0) / 3);
  const tint = Math.max(
    ...Ws.map((s) => Math.max(...s.raw) / Math.max(1e-9, Math.min(...s.raw))),
  );
  const inFrame = (p: { x: number; y: number }) =>
    p.x >= 0 && p.y >= 0 && p.x <= img.width - 1 && p.y <= img.height - 1;
  const out = {
    photo: prefix.split('/').pop(),
    image: {
      width: m.width,
      height: m.height,
      orientationTag: m.orientationTag,
    },
    detection: {
      corners,
      confidence: det.confidence,
      residualMm: det.stats?.residualMm,
      found: det.stats?.found,
      reasons: det.reasons,
    },
    quality: {
      cutOff: !corners.every(inFrame),
      patchPx: Math.min(...cells.map((c) => c.patchPx)),
      stripPx: Math.min(...S.map((s) => s.px)),
      clippedWStrips: clippedStrips,
      maxKLin: Math.max(...Klum),
      maxKLimit: MAX_NUB_BLACK,
      kToW: Math.max(...Klum) / Math.min(...Wlum),
      kToWWarn: QUALITY.blackToWhiteWarn,
      wTint: tint,
      wTintWarn: QUALITY.tintWarn,
      wGradient: Math.max(...Wlum) / Math.min(...Wlum),
      wGradientWarn: QUALITY.gradientWarn,
      wMinLin: Math.min(...Wlum),
      wMaxChannelLin: Math.max(...Ws.map((s) => Math.max(...s.raw))),
      clipLin: CLIP_LIN,
      cardK,
      cardW,
      fullKCount: fullK.length,
      fullWCount: fullW.length,
      flaws: cells
        .filter((c) => c.flaw)
        .map((c) => `${c.name}: ${c.flaw!.text}`),
      cellsFlawed: cells.filter((c) => c.flaw).length,
    },
    strips: S.map(({ name, kind, uc, raw, top, bot, poly }) => ({
      name,
      kind,
      uc,
      raw,
      top,
      bot,
      poly,
    })),
    cells,
    deltaE00_6_20: {
      Y: deltaE00(
        cells.find((c) => c.filament === 'Y' && c.depth === 6)!.lab as never,
        cells.find((c) => c.filament === 'Y' && c.depth === 20)!.lab as never,
      ),
      W: deltaE00(
        cells.find((c) => c.filament === 'W' && c.depth === 6)!.lab as never,
        cells.find((c) => c.filament === 'W' && c.depth === 20)!.lab as never,
      ),
    },
  };
  writeFileSync(outFile, JSON.stringify(out, null, 1));
  console.log(
    prefix,
    JSON.stringify(out.quality),
    JSON.stringify(out.deltaE00_6_20),
  );
});
