// Recovery of the finite-tile analysis on synthetic photos (project/research/s3c-finite-tile-registration-2026-12-28.md).
// Truth: tiles traced directly with their own seeds, photographed by s3cPlateSynth, read by the frozen readout.
// Criterion, set before the first run: with the truth as assumed (scattering 0.03, 0.14, 0.45, 0.86, 1.5 /mm; three
// sessions each) every family passes and no value of clear-3, blue-2 or orange-2 is predicted more than 2.8 dE00 from
// the planted truth (2.8 = 2.486 x 1.12, the frozen registration's floor at its planning noise). The finite analysis is
// registered only if that holds. Truths that break an assumption (WHAT) are reported and decide nothing.
// MUS: planted scattering; MUA, TINT; WHAT: '' | thin | thick | rough | walls | neighbours (truth breaks an assumption).
import { it } from 'vitest';
import fs from 'node:fs';
import { join } from 'node:path';
import {
  BGS,
  diff,
  materialsOf,
  transmissionAt,
  valueAt,
  type PieceModel,
} from '../src/lib/benchmark/s3cModel';
import type { Scene, Table } from '../src/lib/benchmark/s3cFinite';
import { PIECES } from '../src/lib/benchmark/s3cPlate';
import { plateSession } from '../src/lib/calibration/s3c/s3cPlateSynth';
import {
  readSession,
  type PlateMeasurements,
} from '../src/lib/calibration/s3c/s3cPlateReadout';
import type { RGB } from '../src/lib/color';
import {
  estimate,
  predictH1,
  predictH2,
  predictH3,
  score,
} from './lib/s3cPlateSteps';
import {
  predictF2,
  predictF3,
  scoreFinite,
  tracePiece,
} from './lib/s3cFiniteSteps';

const WHATS: Record<string, Partial<Scene>> = {
  '': {},
  thin: { gap: 0.01 },
  thick: { gap: 0.2 },
  // ridged sides, and a slightly rough underside on top of that
  rough: { rough: { side: 0.5 } },
  walls: { rough: { side: 0.5, bottom: 0.2 } },
  // no light in through the sides and none back: as if black neighbours touched the tile
  neighbours: { wall: 0 },
};
const RD: RGB = [0.72, 0.7, 0.66];

it('finite tile rehearsal', () => {
  const [mus, mua, tint] = ['MUS', 'MUA', 'TINT'].map((k) =>
    Number(process.env[k]),
  );
  const what = process.env.WHAT ?? '';
  const table = JSON.parse(
    fs.readFileSync(
      process.env.TABLE ?? '../project/research/s3c-finite-tile/table.json',
      'utf8',
    ),
  ) as Table;
  const e = estimate();
  const opaque = { cyan: e.today.cyan, white: e.today.white };
  const mats = materialsOf(
    { muaClear: mua, musClear: mus, tint },
    e.hex,
    opaque,
  );
  const truth = new Map(
    PIECES.map((p) => [
      p.id,
      tracePiece(
        mats,
        p,
        RD,
        Number(process.env.PATHS ?? 1_000_000),
        500_000,
        WHATS[what],
      ),
    ]),
  );
  const session = (seed: number) => {
    const s = plateSession(
      {
        refl: (id, over) => truth.get(id)![over],
        T: (id) => transmissionAt(truth.get(id)!.T, RD),
        rd: RD,
      },
      { seed },
    );
    const image = (p: { id: string }) => s.images.get(p.id)!;
    return {
      locked: readSession(s.manifest, image),
      open: readSession(s.manifest, image, { pure: 'x', mixtures: 'x' }),
    };
  };
  const off = (arm: Record<string, PieceModel>, ids: string[]) =>
    ids.flatMap((id) =>
      BGS.map((bg) =>
        Number(
          diff(
            valueAt(arm[id], bg, RD),
            valueAt(truth.get(id)!, bg, RD),
          ).toFixed(2),
        ),
      ),
    );
  const pure = ['clear-3', 'blue-2', 'orange-2'];
  const mix = ['cyan10', 'cyan40', 'white10'];
  const runs = [1, 2, 3].map((seed) => ({ seed, ...session(seed) }));
  const h1 = predictH1(e);
  const report = runs.map(({ seed, locked, open }) => {
    const f2 = predictF2(table, e, locked);
    const f3 = predictF3(f2, opaque);
    const s = scoreFinite(f2, f3, open);
    const h2 = predictH2(h1, locked);
    const h = score(h1, h2, predictH3(h2, opaque), open);
    const verdicts = (f: Record<string, { verdict: string }>) =>
      Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.verdict]));
    return {
      seed,
      finite: {
        params: f2.fit.params,
        loss: f2.fit.loss,
        verdicts: verdicts(s.families),
        // against the planted truth, not the noisy reading: clear-3, blue-2, orange-2 (W, K, T each)
        pure: off(f2.arms['finite-estimate'], pure),
        mixtures: off(f2.arms['finite-estimate'], mix),
      },
      frozen: {
        form: h2.fit!.form,
        params: h2.fit!.params,
        loss: h2.fit!.fits.map((x) => x.loss),
        verdicts: verdicts(h.families),
        pure: off(h2.arms['chosen-estimate'], pure),
        mixtures: off(h2.arms['chosen-estimate'], mix),
      },
    };
  });
  // the board photos (and everything else) taken twice: the fit on both sessions' readings together
  const [a, b] = runs.map((r) => r.locked);
  const twice: PlateMeasurements = {
    ...a,
    pieces: Object.fromEntries(
      Object.entries(a.pieces).map(([id, p]) => [
        id,
        {
          ...p,
          W: [...p.W, ...b.pieces[id].W],
          K: [...p.K, ...b.pieces[id].K],
        },
      ]),
    ),
  };
  const f = predictF2(table, e, twice, 1000);
  fs.writeFileSync(
    join(
      process.env.SIM_OUT!,
      `mus${mus}_mua${mua}_tint${tint}_${what || 'as-assumed'}.json`,
    ),
    JSON.stringify(
      {
        planted: { muaClear: mua, musClear: mus, tint },
        what: what || 'as assumed',
        report,
        boardsTwice: {
          params: f.fit.params,
          pure: off(f.arms['finite-estimate'], pure),
        },
      },
      null,
      1,
    ) + '\n',
  );
}, 18_000_000);
