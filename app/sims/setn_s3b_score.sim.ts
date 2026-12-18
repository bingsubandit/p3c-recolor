// Plate A' set N stage 3B scoring (project/research/s3b-setN-prereg-2026-12-18.md section 4, Amendment 7). THE SCORING
// IS DONE ONCE. THIS SCRIPT HAS NOT BEEN RUN (the step that wrote it opened no set N photo). It
//  1. checks the frozen predictions against project/research/s3b-setN/SHA256SUMS and aborts on a mismatch,
//  2. requires accepted_photos.json (from setn_register.sim.ts) to be tracked by git and unmodified, that is committed
//     before any cell value is computed,
//  3. refuses to run when its result file exists (the result is written with flag 'wx': never overwritten),
//  4. reads, in each accepted photo, the window of every readable cell and its assigned same-geometry K and W pins
//     (pinReference with the layout's PIN_OF, the pins that passed the app's refProblem and G3 to G5 only), and
//  5. calls scoreSet (sims/setnScoreLib.ts): the cell value from its own pins, e = dE00 to each arm's frozen prediction,
//     D3 (tops) and D2 (roofs), on the arm's own footing and on the fixed footing (sensitivity), and
//  6. writes one result file; no cell colour value is written, only errors and the decisions.
//
//   OUT=<dir of setn_register.sim.ts output, default ../project/test-prints/plate-A-prime/setN-registration>
//   npx vitest run -c sims/vitest.sims.config.ts sims/setn_s3b_score.sim.ts
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { it } from 'vitest';
import { readDngFile } from '../src/lib/calibration/raw/file';
import { projectQuad } from '../src/lib/calibration/v3/camera';
import { PIN_OF, layoutBoxes } from '../src/lib/calibration/v3/layout';
import { pinReference } from '../src/lib/calibration/v3/measure';
import { refProblem } from '../src/lib/calibration/v3/observations';
import { quadPixels, statOf } from '../src/lib/calibration/v3/sample';
import { cmykwPlan } from '../src/lib/calibration/v3/synth';
import { windowGuards } from '../src/lib/calibration/v3/windowGuards';
import type { CameraModel, RawReading } from '../src/lib/calibration/v3/types';
import type { PinColour } from '../src/lib/calibration/v3/pins';
import { scoreSet, type CellReading, type PredCell } from './setnScoreLib';
import { psiFromAcceptedList } from './setnPsiLib';

const OUT =
  process.env.OUT ?? '../project/test-prints/plate-A-prime/setN-registration';
const PRED_DIR = '../project/research/s3b-setN';
const RESULT = join(OUT, 'setn_s3b_score.json');

it('score set N stage 3B once', async () => {
  // 1. the frozen predictions
  const predFile = join(PRED_DIR, 'predictions.json');
  const sha = createHash('sha256').update(readFileSync(predFile)).digest('hex');
  const sums = readFileSync(join(PRED_DIR, 'SHA256SUMS'), 'utf8');
  const line = sums.split('\n').find((l) => /predictions\.json\s*$/.test(l));
  if (!line || line.split(/\s+/)[0] !== sha)
    throw new Error(
      `predictions.json hash ${sha} does not match SHA256SUMS: not scoring`,
    );
  // 3. once
  if (existsSync(RESULT))
    throw new Error(
      `${RESULT} exists: the scoring is done once (no overwrite)`,
    );
  // 2. the accepted list is committed and unmodified
  const listFile = join(OUT, 'accepted_photos.json');
  const abs = resolve(listFile);
  const git = (...a: string[]) =>
    execFileSync('git', a, { cwd: resolve(OUT), encoding: 'utf8' }).trim();
  if (!git('ls-files', '--', abs))
    throw new Error('accepted_photos.json is not committed: commit it first');
  if (git('status', '--porcelain', '--', abs))
    throw new Error('accepted_photos.json differs from the commit');
  const pred = (
    JSON.parse(readFileSync(predFile, 'utf8')) as { cells: PredCell[] }
  ).cells;
  const accepted = (
    JSON.parse(readFileSync(listFile, 'utf8')) as {
      photos: {
        key: string;
        photoFile: string;
        photoSha256: string;
        view: 'F' | 'T';
        piece: number;
        camera: CameraModel;
        inconclusive: string | null;
        readable: string[];
      }[];
    }
  ).photos;
  const plan = cmykwPlan();
  // the camera angles of the accepted photos by the fixed rule (setnPsiLib.ts, Amendment 8 (5c)); the angle-keyed
  // predictions are made with ACCEPTED_PHOTOS=<accepted_photos.json> in setn_s3b_predict.sim.ts
  const psi = psiFromAcceptedList({ photos: accepted });
  const readings = new Map<string, CellReading>();
  const inconclusive: string[] = [];
  const decoded = new Map<string, Awaited<ReturnType<typeof readDngFile>>>();
  for (const p of accepted) {
    if (p.inconclusive) inconclusive.push(`${p.key}: ${p.inconclusive}`);
    const buf = readFileSync(p.photoFile);
    if (createHash('sha256').update(buf).digest('hex') !== p.photoSha256)
      throw new Error(`${p.photoFile} changed since the registration`);
    let dec = decoded.get(p.photoFile);
    if (!dec) {
      dec = await readDngFile(new Blob([new Uint8Array(buf)]), 2400);
      decoded.set(p.photoFile, dec);
    }
    const image = dec.image;
    const ok = new Set(p.readable);
    const feats = layoutBoxes(plan, p.view, p.camera, p.piece);
    const raw = new Map<string, RawReading>();
    for (const b of feats) {
      if (!ok.has(b.id)) continue;
      const win = projectQuad(p.camera, b.corners3d);
      const px = quadPixels(image, win, true);
      if (!windowGuards(px, win, feats.length).g4.pass) continue;
      const s = statOf(px, b.stat, true);
      raw.set(b.id, {
        id: b.id,
        lin: s.lin,
        n: s.n,
        clipFrac: s.clipFrac,
        crushFrac: s.crushFrac,
        spread: s.spread,
      });
    }
    for (const b of feats) {
      const cell = pred.find((c) => c.id === b.id && c.scorable);
      const pf = PIN_OF[b.feature];
      if (!cell || !pf || !raw.has(b.id) || b.unit === undefined) continue;
      const usableFor =
        (colour: PinColour) =>
        (r: RawReading | undefined) =>
          !!r && r.n > 0 && !refProblem(r, colour, plan.refTranslucent);
      const ref = (colour: PinColour) =>
        pinReference(
          plan,
          (id) => raw.get(id),
          p.view,
          pf,
          colour,
          b.unit!,
          usableFor(colour),
        );
      const [rk, rw] = [ref('K'), ref('W')];
      const entry = readings.get(b.id) ?? { id: b.id, photos: [] };
      // a cell with a missing pin in an accepted photo is failed (no substitute reference)
      if (!rk || !rw)
        entry.photos.push({
          raw: [NaN, NaN, NaN],
          rawK: [0, 0, 0],
          rawW: [0, 0, 0],
        });
      else
        entry.photos.push({
          raw: raw.get(b.id)!.lin,
          rawK: rk.reading.lin,
          rawW: rw.reading.lin,
        });
      readings.set(b.id, entry);
    }
  }
  const result = scoreSet(pred, readings);
  // errors and decisions only; the photos are named by their hash
  writeFileSync(
    RESULT,
    JSON.stringify(
      {
        predictionsSha256: sha,
        psi,
        photos: accepted.map((p) => ({ key: p.key, sha256: p.photoSha256 })),
        inconclusive,
        result,
      },
      null,
      1,
    ),
    { flag: 'wx' },
  );
  console.log(
    'D3',
    result.d3,
    'D2',
    result.d2,
    inconclusive.length ? `INCONCLUSIVE: ${inconclusive.join('; ')}` : '',
  );
}, 21_600_000);
