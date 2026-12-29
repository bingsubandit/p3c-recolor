// Table of the pure pieces for the finite-tile analysis. PIECE=20x20x3 (one job each) writes SIM_OUT/<piece>.json;
// MERGE=1 joins SHARDS into project/research/s3c-finite-tile/table.json (or SIM_OUT).
import { it } from 'vitest';
import fs from 'node:fs';
import { join } from 'node:path';
import { PIECES } from '../src/lib/benchmark/s3cPlate';
import { pieceTable } from '../src/lib/benchmark/s3cFinite';
import { BACK_K, BACK_W } from '../src/lib/lightmodel/v2/opacity';
import { tableKey } from './lib/s3cFiniteSteps';

const TABLE_PATHS = Number(process.env.PATHS ?? 2_000_000);
const round = (v: number) => Number(v.toFixed(5));

it('finite tile table', () => {
  const pure = PIECES.filter((p) => p.family !== 'mixture');
  const keys = [...new Set(pure.map(tableKey))];
  const out = process.env.SIM_OUT!;
  if (process.env.MERGE) {
    const all = Object.fromEntries(
      keys.map((k) => [
        k,
        JSON.parse(
          fs.readFileSync(join(process.env.SHARDS!, `${k}.json`), 'utf8'),
        ),
      ]),
    );
    fs.writeFileSync(join(out, 'table.json'), JSON.stringify(all) + '\n');
    return;
  }
  const i = keys.indexOf(process.env.PIECE!);
  const p = pure.find((x) => tableKey(x) === keys[i])!;
  const t = pieceTable(
    p.size,
    p.t,
    BACK_W,
    BACK_K,
    TABLE_PATHS,
    1000 * (i + 1),
  );
  const small = Object.fromEntries(
    Object.entries(t).map(([bg, v]) => [
      bg,
      v.map((a) => a.map((b) => b.map(round))),
    ]),
  );
  fs.writeFileSync(join(out, `${keys[i]}.json`), JSON.stringify(small) + '\n');
}, 18_000_000);
