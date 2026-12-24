// The shared plate assignment (benchmark/evalPlate.ts) reproduces the committed provisional plate's assignment, so the
// refactor of sims/eval2b_card_export.sim.ts changed nothing in the plate that was sliced and approved.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { assignPlate, type EvalList } from '../../src/lib/benchmark/evalPlate';
import { readRecipesV1 } from '../helpers/syntheticFreeze';

const ROOT = resolve(__dirname, '../../..');
const v1 = JSON.parse(readRecipesV1()) as EvalList;

describe('the provisional plate assignment', () => {
  it('without slot recipes it reproduces the committed provisional assignment', () => {
    const a = assignPlate(v1);
    const committed = JSON.parse(
      readFileSync(
        resolve(ROOT, 'project/test-prints/eval-2b-job1/assignment.json'),
        'utf8',
      ),
    );
    const mine = a.cards.map((c) => ({
      name: c.name,
      rows: c.rows.map((r) =>
        r.map((x) => ({
          slots: x.slots,
          ratios: x.ratios,
          stratum: x.stratum,
          ...(x.placeholder ? { placeholder: x.placeholder } : {}),
        })),
      ),
    }));
    expect(mine).toEqual(committed.cards);
    expect(a.splitSlot).toBe(committed.splitSlot);
  });
});
