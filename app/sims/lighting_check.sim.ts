// Lighting robustness check (model-free): several photos of the SAME print, per unit the spread across photos of its
// K/W-normalised colour (lightingLib.ts), shadowed units excluded, plus a per-photo summary. No model, no prediction.
// Reuses the measurement code: T1 = t1Measure.ts (measureT1, as t1_score.sim.ts), set N = plate_a_measure.sim.ts output
// read through plateObservations (the app's observation builder) and the app's 'kw' normalisation (measure.ts normalizeLin).
// Env (set one or both):
//   T1_CLICKS=<dir of T1_APC_00xx click exports>  PHOTOS=<dir with the DNGs, e.g. ../data/photos>   -> lighting_T1.{json,md}
//   N_MEASURED=<dir written by plate_a_measure.sim.ts (OUT)>                                        -> lighting_N.{json,md}
// OUT (default ../project/test-prints/lighting). Run from app/:
//   T1_CLICKS=.. PHOTOS=../data/photos npx vitest run -c sims/vitest.sims.config.ts sims/lighting_check.sim.ts
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { parseClicksFile } from '../src/lib/calibration/v3/clicks';
import { normalizeLin } from '../src/lib/calibration/measure';
import type { RGB } from '../src/lib/color';
import { T1_UNITS } from '../src/lib/devT1';
import type { MeasuredV3 } from '../src/lib/calibration/v3/types';
import { cmykwPlan } from '../src/lib/calibration/v3/synth';
import { plateObservations } from './plateALib';
import {
  lightingSpread,
  spreadMarkdown,
  type PhotoValues,
} from './lightingLib';
import { loadT1Photo, measureT1 } from './t1Measure';

const OUT = process.env.OUT ?? '../project/test-prints/lighting';
const TASKS = process.env.TASKS ?? '../data/dev-marking/tasks.json';
const T1_CLICKS = process.env.T1_CLICKS;
const PHOTOS = process.env.PHOTOS ?? '../data/photos';
const N_MEASURED = process.env.N_MEASURED;

const tasks = (
  existsSync(TASKS) ? JSON.parse(readFileSync(TASKS, 'utf8')).tasks : []
) as {
  photo: string;
  view?: string;
  piece?: number;
  photoNote?: string;
  plate?: string;
}[];
const noteOf = (stem: string, view?: string, piece?: number): string => {
  const t = tasks.find(
    (x) =>
      x.photo === stem &&
      (view === undefined ||
        (x.view === view && x.piece === piece) ||
        x.plate === 'T1'),
  );
  return (t?.photoNote ?? 'no task note').replace(/\s+/g, ' ');
};
const stemOf = (name: string) =>
  name.replace(/^.*\//, '').replace(/\.[^.]+$/, '');
const jsonFiles = (dir: string) =>
  readdirSync(dir)
    .filter((n) => n.endsWith('.json'))
    .sort();

function write(tag: string, title: string, photos: PhotoValues[]) {
  const s = lightingSpread(photos);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(
    join(OUT, `lighting_${tag}.json`),
    JSON.stringify(s, null, 1) + '\n',
  );
  const md = spreadMarkdown(title, s);
  writeFileSync(join(OUT, `lighting_${tag}.md`), md);
  console.log(md);
}

it.skipIf(!T1_CLICKS)('lighting T1', async () => {
  const photos: PhotoValues[] = [];
  for (const name of jsonFiles(T1_CLICKS!)) {
    const text = readFileSync(join(T1_CLICKS!, name), 'utf8');
    const clicks = parseClicksFile(text);
    if (!clicks.slot.startsWith('T1_')) continue;
    if (!clicks.shadowed)
      throw new Error(`${name}: no \`shadowed\` answer (the last task step)`);
    const stem = stemOf(clicks.image.name);
    const r = measureT1(clicks, await loadT1Photo(join(PHOTOS, `${stem}.dng`)));
    const flagged = new Set(r.excluded.units);
    const values: Record<string, number[]> = {};
    const excluded: string[] = [];
    for (const w of r.windows) {
      const u =
        T1_UNITS.find((x) => w.id === x.id) ??
        T1_UNITS.find((x) => x.kind === 'tile' && w.id.startsWith(`${x.id} `))!;
      if (u.kind === 'pad') continue;
      if (r.excluded.rows.includes(u.row) || flagged.has(u.id)) {
        excluded.push(w.id);
        continue;
      }
      const row = r.measured.rows[String(u.row)];
      values[w.id] = [
        ...normalizeLin(w.mean as RGB, 'kw', {
          white: row.W as RGB,
          black: row.K as RGB,
        }),
      ];
    }
    photos.push({
      photo: name.replace(/(\.clicks)?\.json$/, ''),
      note: `${noteOf(stem)} (tilt ${r.registration.tiltDeg.toFixed(1)} deg, fit ${r.registration.fitRmsPx.toFixed(2)} px)`,
      values,
      excluded,
    });
  }
  if (photos.length < 2)
    throw new Error('need the click exports of at least 2 T1 photos');
  write(
    'T1',
    'T1 lighting robustness (K/W-normalised colour across photos)',
    photos,
  );
});

it.skipIf(!N_MEASURED)('lighting N', () => {
  const plan = cmykwPlan();
  const photos: PhotoValues[] = [];
  for (const name of jsonFiles(N_MEASURED!)) {
    const j = JSON.parse(readFileSync(join(N_MEASURED!, name), 'utf8'));
    if (!j.readings || !j.camera) continue;
    const m = {
      piece: j.piece,
      camera: j.camera,
      readings: j.readings,
      features: j.features,
      issues: j.issues,
      raw: true,
    } as MeasuredV3;
    const obs = plateObservations(
      plan,
      j.view === 'F' ? { F: [m], T: [] } : { F: [], T: [m] },
    );
    const values: Record<string, number[]> = {};
    for (const o of obs)
      if (o.ref)
        values[o.id] = [
          ...normalizeLin(o.raw as RGB, 'kw', {
            white: o.ref.w.raw as RGB,
            black: o.ref.k.raw as RGB,
          }),
        ];
    const stem = stemOf(j.file);
    photos.push({
      photo: `${name.replace(/\.json$/, '')} (${j.view}${j.piece})`,
      note: noteOf(stem, j.view, j.piece),
      values,
      // readings with n = 0 (gate or the user's exclusions: glare, shadow, defect) never reach the observations
      excluded: (j.readings as { id: string; n: number }[])
        .filter((r) => r.n === 0)
        .map((r) => r.id),
    });
  }
  if (photos.length < 2) throw new Error('need at least 2 measured photos');
  write(
    'N',
    "Plate A' lighting robustness (K/W-normalised colour across photos)",
    photos,
  );
});
