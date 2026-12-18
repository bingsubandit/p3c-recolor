// Plate A' set N (Amendments 5, 6 and 7): registration of the photos by model-based edge refinement, the blind G4/G5
// window guards, the photo controls as registered (pins and paper only) and the list of accepted photos and readable
// cells. THIS SCRIPT READS SET N PHOTOS WHEN IT IS RUN; it has not been run (written and tested on synthetic renders
// only, the step that wrote it opened no set N photo). It computes and writes no cell colour value.
//
// Order (section 4 of project/research/s3b-setN-prereg-2026-12-18.md): registration; G1 to G3 (hand clicks before, edge
// refinement after: the Amendment 6(d) table; G1 and G2 per photo, G3 per cell, Amendment 8); blind G4 and G5 of every scored and reference window (pass or fail
// only); controls 1 to 4 per photo; then accepted_photos.json, which is committed before setn_s3b_score.sim.ts runs.
//
//   MANIFEST=<json [{key, clicksFile, photoFile}]> (photoFile: the DNG, decoded as readDngFile(file, 2400), the image
//   the clicks were made on), OUT=<dir, default ../project/test-prints/plate-A-prime/setN-registration>
//   npx vitest run -c sims/vitest.sims.config.ts sims/setn_register.sim.ts
//
// Controls (project/test-prints/plate-A-prime/setN-predictions/AMENDMENT7.md, "Photo-quality requirement"), exactly as
// registered and not re-derived: 1 K pins dark and clean (mean K-pin over mean W-pin reading <= 0.08, F pinMid, T pinTop);
// 2 at least 3 usable W and 3 usable K pins (the app's refProblem filters, and G4/G5 of the pin window); 3 paper strip
// evenness (every cell within 3 % of the straight line in x, strips of the Dec 6 erratum, sims/paperRule.ts); 4 W pin
// against its neighbours (median <= 3 % and maximum <= 7 %; failing 4 only makes the photo INCONCLUSIVE). A photo that
// fails 1, 2 or 3 is dropped whole and reported as failed; the controls are not weakened and no limit is changed.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { readDngFile } from '../src/lib/calibration/raw/file';
import { clickSigma, parseClicksFile } from '../src/lib/calibration/v3/clicks';
import { edgeRegisterReport } from './setnRegisterLib';
import { fitCamera, projectQuad } from '../src/lib/calibration/v3/camera';
import { layoutBoxes } from '../src/lib/calibration/v3/layout';
import { refProblem } from '../src/lib/calibration/v3/observations';
import { pinPlace } from '../src/lib/calibration/v3/pins';
import { quadPixels, statOf } from '../src/lib/calibration/v3/sample';
import { cmykwPlan } from '../src/lib/calibration/v3/synth';
import { windowGuards } from '../src/lib/calibration/v3/windowGuards';
import { registerPhoto } from '../src/lib/calibration/v3/registration';
import type { ClickPoint, RawReading } from '../src/lib/calibration/v3/types';
import { ruleStrip } from './paperRule';
import { registerPhotoByEdges } from '../src/lib/calibration/v3/edgeRegister';

const plan = cmykwPlan();
const OUT =
  process.env.OUT ?? '../project/test-prints/plate-A-prime/setN-registration';
const MANIFEST = process.env.MANIFEST ?? '';

/** The scored cells: 8 tops T:top:8..15 of piece B, roofs T:roofT:8..15 of piece B and F:roofF:0..15 (Amendments 2 and 3). */
const SCORED = (id: string): boolean => {
  const m = /^([FT]):(top|roofT|roofF):(\d+)$/.exec(id);
  if (!m) return false;
  const i = Number(m[3]);
  return m[2] === 'roofF' ? true : i >= 8;
};
const mean3 = (v: number[]) => (v[0] + v[1] + v[2]) / 3;
const medianOf = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

it('register the set N photos', async () => {
  if (!MANIFEST) throw new Error('MANIFEST=<manifest json> is required');
  const accepted = join(OUT, 'accepted_photos.json');
  // The list is written once: a second run would be a second look.
  if (existsSync(accepted))
    throw new Error(
      `${accepted} exists: the registration is run once (no overwrite)`,
    );
  mkdirSync(OUT, { recursive: true });
  const entries = JSON.parse(readFileSync(MANIFEST, 'utf8')) as {
    key: string;
    clicksFile: string;
    photoFile: string;
  }[];
  const decoded = new Map<string, Awaited<ReturnType<typeof readDngFile>>>();
  const table: unknown[] = [];
  const list: unknown[] = [];
  for (const e of entries) {
    const f = parseClicksFile(readFileSync(e.clicksFile, 'utf8'));
    let dec = decoded.get(e.photoFile);
    if (!dec) {
      dec = await readDngFile(
        new Blob([new Uint8Array(readFileSync(e.photoFile))]),
        2400,
      );
      decoded.set(e.photoFile, dec);
    }
    const image = dec.image;
    const principal = { x: image.width / 2, y: image.height / 2 };
    const pt = (p: {
      world: [number, number, number];
      px: [number, number];
      status: Parameters<typeof clickSigma>[0];
    }): ClickPoint => ({
      world: p.world,
      px: { x: p.px[0], y: p.px[1] },
      sigma: clickSigma(p.status),
    });
    const a = {
      view: f.view,
      piece: f.piece,
      clicks: f.points.map(pt),
      checks: f.checks.map(pt),
      principal,
    };
    // 1. registration, before (hand clicks) and after (edge refinement); the checks stay held out of both fits
    const before = registerPhoto(plan, a);
    const { edge, report } = registerPhotoByEdges(plan, image, a);
    // 2. blind G4 and G5 of every window (pass or fail only: no colour statistic is kept)
    const camera = edge.camera;
    const feats = layoutBoxes(plan, f.view, camera, f.piece);
    const g3ok = new Map(report.g3.windows.map((w) => [w.id, w.pass]));
    const windows = feats.map((b) => {
      const win = projectQuad(camera, b.corners3d);
      const px = quadPixels(image, win, true);
      const g = windowGuards(px, win, feats.length);
      return {
        id: b.id,
        feature: b.feature,
        g3: g3ok.get(b.id) ?? false,
        g4: g.g4.pass,
        g5: g.g5.pass,
        n: px.n,
      };
    });
    const readable = (w: (typeof windows)[number]) =>
      w.g3 && w.g4 && w.g5 && w.n >= 30;
    // 3. controls 1 to 4 from pins and paper only
    const mainPin = f.view === 'F' ? 'pinMid' : 'pinTop';
    const pins = feats
      .filter((b) => b.feature === mainPin)
      .map((b) => {
        const k = b.unit ?? 0;
        const colour = pinPlace(plan, k).colour;
        const px = quadPixels(image, projectQuad(camera, b.corners3d), true);
        const s = statOf(px, b.stat, true);
        const r: RawReading = {
          id: b.id,
          lin: s.lin,
          n: s.n,
          clipFrac: s.clipFrac,
          crushFrac: s.crushFrac,
          spread: s.spread,
        };
        const w = windows.find((q) => q.id === b.id)!;
        return {
          id: b.id,
          k,
          x: pinPlace(plan, k).x0,
          colour,
          r,
          usable: readable(w) && !refProblem(r, colour, plan.refTranslucent),
        };
      })
      .sort((p, q) => p.x - q.x);
    const usable = (c: 'K' | 'W') =>
      pins.filter((p) => p.colour === c && p.usable);
    const meanLum = (c: 'K' | 'W') => {
      const u = usable(c);
      return u.length
        ? u.reduce((s, p) => s + mean3(p.r.lin), 0) / u.length
        : NaN;
    };
    const c1 = meanLum('K') / meanLum('W');
    const control1 = {
      value: c1,
      limit: 0.08,
      pass: Number.isFinite(c1) && c1 <= 0.08,
    };
    const control2 = {
      k: usable('K').length,
      w: usable('W').length,
      pass: usable('K').length >= 3 && usable('W').length >= 3,
    };
    // control 3: the paper strip of the Dec 6 erratum, every cell within 3 % of the straight line in x
    const cams = [
      ...new Map(
        entries
          .filter((o) => o.photoFile === e.photoFile)
          .map((o) => [o.key, o]),
      ).values(),
    ].map((o) => {
      const g = parseClicksFile(readFileSync(o.clicksFile, 'utf8'));
      return {
        piece: g.piece,
        camera:
          g.piece === f.piece
            ? camera
            : fitCamera(g.points.map(pt), { principal }),
      };
    });
    const strip = ruleStrip(image, f.piece, camera, cams).filter(
      (c) => c.reading,
    );
    let control3: { cells: number; maxDev: number | null; pass: boolean };
    if (strip.length < 3)
      control3 = { cells: strip.length, maxDev: null, pass: false }; // not evaluable is a fail
    else {
      const xs = strip.map((c) => c.x),
        ys = strip.map((c) => mean3(c.reading!.lin));
      const mx = xs.reduce((s, v) => s + v, 0) / xs.length,
        my = ys.reduce((s, v) => s + v, 0) / ys.length;
      const slope =
        xs.reduce((s, v, i) => s + (v - mx) * (ys[i] - my), 0) /
        xs.reduce((s, v) => s + (v - mx) ** 2, 0);
      const dev = xs.map((x, i) =>
        Math.abs(ys[i] / (my + slope * (x - mx)) - 1),
      );
      control3 = {
        cells: strip.length,
        maxDev: Math.max(...dev),
        pass: Math.max(...dev) <= 0.03,
      };
    }
    // control 4: each interior W pin against the interpolation of its two W neighbours
    const ws = usable('W');
    const dev4 = ws.slice(1, -1).map((p, i) => {
      const [a0, b0] = [ws[i], ws[i + 2]];
      const t = (p.x - a0.x) / (b0.x - a0.x);
      const ref = mean3(a0.r.lin) + t * (mean3(b0.r.lin) - mean3(a0.r.lin));
      return Math.abs(mean3(p.r.lin) / ref - 1);
    });
    const control4 = {
      median: dev4.length ? medianOf(dev4) : null,
      max: dev4.length ? Math.max(...dev4) : null,
      pass:
        dev4.length > 0 && medianOf(dev4) <= 0.03 && Math.max(...dev4) <= 0.07,
    };
    // G1 and G2 are per photo; G3 is per cell (Amendment 8 (5a)): a window that fails G3 is a failed cell (not in
    // `readable`), the photo stays. T view: no fallback frame (Amendment 8 (5b)), the registered photo is the only one.
    const dropped = !report.registered
      ? 'registration G1 or G2'
      : !control1.pass
        ? 'control 1'
        : !control2.pass
          ? 'control 2'
          : !control3.pass
            ? 'control 3'
            : undefined;
    const sha = createHash('sha256')
      .update(readFileSync(e.photoFile))
      .digest('hex');
    table.push({
      key: e.key,
      photoSha256: sha,
      view: f.view,
      piece: f.piece,
      before: {
        g1: before.g1,
        g2: before.g2.pass,
        g3: before.g3.pass,
        g3Failed: before.g3.windows.filter((w) => !w.pass).length,
        registered: before.registered,
        accepted: before.accepted,
      },
      after: edgeRegisterReport(edge, report),
      windows: {
        n: windows.length,
        readable: windows.filter(readable).length,
        g4Failed: windows.filter((w) => !w.g4).length,
        g5Failed: windows.filter((w) => !w.g5).length,
      },
      controls: { control1, control2, control3, control4 },
      dropped: dropped ?? null,
      inconclusive: dropped ? null : control4.pass ? null : 'control 4',
    });
    if (!dropped)
      list.push({
        key: e.key,
        photoFile: e.photoFile,
        photoSha256: sha,
        view: f.view,
        piece: f.piece,
        camera,
        inconclusive: control4.pass ? null : 'control 4',
        /** ids of the windows that are readable: G3, G4 and G5 passed, at least 30 pixels */
        readable: windows.filter(readable).map((w) => w.id),
        scoredReadable: windows
          .filter((w) => readable(w) && SCORED(w.id))
          .map((w) => w.id),
      });
    console.log(e.key, dropped ? `DROPPED (${dropped})` : 'ACCEPTED');
  }
  writeFileSync(
    join(OUT, 'setn_register.json'),
    JSON.stringify(table, null, 1),
  );
  // 4. the accepted list (written once, committed before any cell value is computed)
  writeFileSync(
    accepted,
    JSON.stringify(
      { written: new Date().toISOString().slice(0, 10), photos: list },
      null,
      1,
    ),
    { flag: 'wx' },
  );
}, 21_600_000);
