// The prediction freeze of plan step 3A.3 from the calibration card's photos (registration, "Steps"): the committed
// print files, the dialog's reading of each photo, one live calibration per capture set, every other method. Used by the
// real freeze (eval_freeze.sim.ts) and by the rehearsal, so that both run one path. Node only.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect } from 'vitest';
import { installMemStorage } from '../tests/helpers/memStorage';
import { sessionDecoder } from './lib/mirrorBack';
import { estimateTable, REFERENCE_PHOTONS } from '../src/lib/benchmark/arms';
import {
  freezeEval,
  type EvalCalibration,
  type EvalConfig,
} from '../src/lib/benchmark/evalFreeze';
import { LIVE_SEED, liveCalibration } from '../src/lib/benchmark/evalLive';
import {
  captureCard,
  evalCards,
  evalRecipes,
} from '../src/lib/benchmark/evalSet';
import { published3a, set3a } from '../src/lib/benchmark/evalSet3a';
import type { Decoder } from '../src/lib/benchmark/intake';
import { sha256Hex } from '../src/lib/benchmark/registrationCache';
import {
  planCard,
  rebuildCardPlan,
  serializeCardPlan,
} from '../src/lib/calibration/card';
import { calibrationInputs } from '../src/lib/calibration/inputs';
import { currentModel } from '../src/lib/calibration/store';
import { setTable } from '../src/lib/optimizer';
import { setActiveFilamentSet } from '../src/lib/printers';

export const ROOT = resolve(__dirname, '../..');
const FILES = join(ROOT, 'project/test-prints/s3a');

const ids = (p: ReturnType<typeof planCard>) =>
  p.nubs.map((n) => [n.kind, n.recipe.slots, n.recipe.ratios]);

/** The set, its estimate and the printed calibration card, checked against the committed files. */
export async function setup3a(photons?: number) {
  const file = (f: string) => readFileSync(join(FILES, f), 'utf8');
  const hashes = JSON.parse(file('files.json')) as Record<string, string>;
  for (const f of Object.keys(hashes).filter((x) => x.endsWith('.json')))
    expect(sha256Hex(file(f)), f).toBe(hashes[f]);
  installMemStorage();
  const set = set3a();
  setActiveFilamentSet(set);
  const estimate = await estimateTable(set, {
    photons: photons ?? REFERENCE_PHOTONS,
  });
  setTable(estimate);
  const card = rebuildCardPlan(file('plan_calibration.json'));
  expect(ids(card)).toEqual(ids(planCard()));
  expect(serializeCardPlan(card)).toBe(file('plan_calibration.json'));
  return { set, estimate, card, file, hashes, photons };
}

export async function freeze3a(
  s: Awaited<ReturnType<typeof setup3a>>,
  o: {
    /** the capture sets of the calibration card, each with its photos */
    sessions: {
      id: string;
      photos: { name: string; bytes: Uint8Array }[];
      /** the photos show the card's back face and are read mirrored */
      backFace?: boolean;
    }[];
    outDir: string;
    id: string;
    /** default: the DNG decoder of the scorer */
    decode?: Decoder;
    rehearsal?: boolean;
    note?: (k: string, v: unknown) => void;
  },
) {
  const { set, estimate, card, file, hashes, photons } = s;
  const note = o.note ?? ((k, v) => console.log(k, JSON.stringify(v)));
  setTable(estimate);
  const bases = calibrationInputs(currentModel(), set).bases;
  const captures = o.sessions.map((x) =>
    captureCard(x.id, card, x.photos, bases, sessionDecoder(x, o.decode)),
  );
  note(
    'capture',
    captures.map((c) => ({
      id: c.id,
      photos: c.photos.length,
      cells: c.readings.length,
    })),
  );

  const calibrations: EvalCalibration[] = [];
  const fits: unknown[] = [];
  for (const capture of captures) {
    const t = Date.now();
    const got = await liveCalibration({
      set,
      estimate,
      plan: card,
      capture,
      photons,
    });
    calibrations.push(got.calibration);
    fits.push({
      set: capture.id,
      free: got.free,
      references: got.references,
      fitted: !!got.calibration.table,
      seconds: Math.round((Date.now() - t) / 1000),
    });
    note('fits', fits);
  }

  setTable(estimate);
  const listed = JSON.parse(file('recipes.json')) as {
    seed: number;
    recipes: EvalConfig['recipes'];
  };
  expect(
    evalRecipes(set, card, { nPrimary: 28, nRepeat: 4, seed: listed.seed }),
  ).toEqual(listed.recipes);
  const cards = evalCards(set, listed.recipes, listed.seed).map((c) => {
    const text = file(`plan_${c.name}.json`);
    expect(ids(rebuildCardPlan(text))).toEqual(ids(c.plan));
    return { name: c.name, plan: rebuildCardPlan(text), text };
  });

  const config: EvalConfig = {
    id: o.id,
    set,
    recipes: listed.recipes,
    methods: ['lmmap'],
    shipped: 'lmmap',
    captureSets: captures.map((c, i) => ({
      id: c.id,
      photos: c.photos,
      ...(o.sessions[i].backFace
        ? { note: `${c.id} is the card's back face, read mirrored` }
        : {}),
    })),
    seeds: [LIVE_SEED],
    calibrationCardPlanSha256: sha256Hex(serializeCardPlan(card)),
    publishedHex: published3a(),
  };
  const frozen = await freezeEval({
    config,
    cards,
    calibrations,
    calibrationCard: card,
    captures,
    fallback: estimate,
    outDir: o.outDir,
    commit: execSync('git rev-parse HEAD', { cwd: ROOT }).toString().trim(),
    plate3mfSha256: hashes['s3a-evaluation.3mf'],
    photons,
    rehearsal: o.rehearsal,
  });
  note('R', frozen.R);
  return { cards, frozen };
}
