// What the endless-slab model of the frozen see-through test makes of tiles of real size: the registered fit (`fitForm`,
// `chooseForm`) on synthetic readings with planted optics, scored on the held-out pure pieces. No measured data.
// Input: project/research/transparent-calibration/frozen-truth.json (frozen_truth.py). Prints colour differences only.
import { it } from 'vitest';
import fs from 'node:fs';
import type { RGB } from '../src/lib/color';
import { genericShared } from '../src/lib/genericOptics';
import { PIECES } from '../src/lib/benchmark/s3cPlate';
import {
  BGS,
  chooseForm,
  defaultRig,
  diff,
  fitForm,
  FORMS,
  materialsOf,
  predictPiece,
  type Bg,
  type Reading,
  valueAt,
} from '../src/lib/benchmark/s3cModel';
import { transparentHex } from './lib/s3cPlateSpools';

interface Row {
  mus: number;
  size: number;
  read: number;
  id: string;
  W: RGB;
  K: RGB;
  T: RGB;
}
const DIR = '../project/research/transparent-calibration/';

it('frozen test on tiles of real size', () => {
  const rows = JSON.parse(
    fs.readFileSync(DIR + 'frozen-truth.json', 'utf8'),
  ) as Row[];
  const hex = {
    blue: transparentHex(' Blue'),
    orange: transparentHex(' Orange'),
  };
  const rd: RGB = [0.8, 0.8, 0.8];
  const ri = genericShared().ri;
  const none = { mut: [1, 1, 1] as RGB, alb: [0, 0, 0] as RGB, g: 0 };
  const out: object[] = [];
  for (const mus of [...new Set(rows.map((r) => r.mus))])
    for (const [size, read] of [
      [2000, 0.5],
      [2000, 8],
      [20, 8],
    ]) {
      const set = rows.filter(
        (r) => r.mus === mus && r.size === size && r.read === read,
      );
      // the registered model with the planted optics: no fit in between
      const m0 = materialsOf({ muaClear: 0.01, musClear: mus, tint: 1 }, hex, {
        cyan: none,
        white: none,
      });
      const planted = (bg: Bg) =>
        set.map((r) => {
          const v = valueAt(
            predictPiece(
              m0,
              PIECES.find((p) => p.id === r.id)!,
              defaultRig('S1', ri),
            ),
            bg,
            rd,
          );
          return `${r.id} ${diff(v, r[bg]).toFixed(1)} (${v[1] > r[bg][1] ? 'too bright' : 'too dark'})`;
        });
      const readings: Reading[] = set.flatMap((r) => {
        const piece = PIECES.find((p) => p.id === r.id)!;
        return BGS.map((bg: Bg) => ({ piece, bg, value: r[bg] }));
      });
      const fits = FORMS.map((form) =>
        fitForm(
          form,
          readings.filter((r) => r.piece.role === 'fit'),
          hex,
          ri,
          rd,
        ),
      );
      const best = chooseForm(fits);
      const m = materialsOf(best.params, hex, { cyan: none, white: none });
      const err = (bgs: Bg[]) =>
        readings
          .filter((r) => r.piece.role !== 'fit' && bgs.includes(r.bg))
          .map((r) =>
            diff(
              valueAt(
                predictPiece(m, r.piece, defaultRig(best.form, ri)),
                r.bg,
                rd,
              ),
              r.value,
            ),
          )
          .sort((a, b) => a - b);
      const round = (v: number) => Math.round(v * 100) / 100;
      const row = {
        plantedScattering: mus,
        tile: size === 20 ? '20 mm' : 'endless',
        readMm: read,
        noFitBehind: planted('T'),
        noFitWhite: planted('W'),
        chosen: best.form,
        fitLoss: fits.map((f) => round(f.loss)),
        scatteringRatio: round(best.params.musClear / mus),
        absorption: Math.round(best.params.muaClear * 1e4) / 1e4,
        tintRatio: round(best.params.tint),
        heldOutBoards: err(['W', 'K']).map(round),
        heldOutBehind: err(['T']).map(round),
      };
      out.push(row);
      console.log(JSON.stringify(row));
    }
  fs.writeFileSync(
    DIR + 'frozen-size.json',
    JSON.stringify(out, null, 1) + '\n',
  );
}, 3_000_000);
