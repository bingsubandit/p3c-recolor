// The calibration dialog's bake (`bakeFitted`) and a rebuild from the stored fits give one table for a set with
// see-through filaments; a set without one bakes as before, and a saved table of the earlier bake is left as it is.
import { afterEach, describe, expect, it } from 'vitest';
import '../../../tests/helpers/oldTable';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { BUILTIN_SET, seeThroughBake, type FilamentSet } from '../filaments';
import type { Table } from '../optimizer';
import * as Sets from '../sets';
import { bakeFitted } from './fit';
import * as Cal from './store';

const mem = installMemStorage();
const PHOTONS = 100;
const FAST = { photons: PHOTONS, engine90: { photons: PHOTONS }, workers: 0 };

const [C, M, , , W] = BUILTIN_SET.filaments;
const set = (id: string, see: boolean): FilamentSet => ({
  id,
  name: id,
  filaments: [
    {
      ...C,
      td: 6,
      ...(see ? { transparency: { kind: 'tinted' as const } } : {}),
    },
    M,
    W,
  ].map((f, i) => ({ ...f, slot: i + 1 })),
});

/** the set saved, fitted (optics off its estimate) and active */
async function fitted(s: FilamentSet) {
  await Sets.saveSet(s);
  const m = Sets.composeModel(Sets.activeSet());
  await Sets.recordFit(
    {
      ...m,
      filaments: m.filaments.map((f) => ({
        mut: [f.mut[0] * 1.2, f.mut[1] * 1.2, f.mut[2] * 1.2],
        alb: [...f.alb],
      })),
    },
    [0, 1, 2],
  );
  return Sets.composeModel(Sets.activeSet());
}
const columns = (t: Table) =>
  Object.fromEntries(
    t.recipes.map((r) => [`${r.c}|${r.r}`, { lin: r.lin, dark: r.dark }]),
  );

afterEach(async () => {
  mem.clear();
  await Sets.resetSetupForTests();
});

describe('the dialog bake of a see-through set', () => {
  it('is the table a rebuild from the stored fits gives', async () => {
    const s = set('see', true);
    const model = await fitted(s);
    const dialog = await bakeFitted(model, Cal.currentTable(), {
      ...FAST,
      seeThrough: seeThroughBake(s),
    });
    const rebuilt = await Sets.rebuildActiveTable({
      photons: PHOTONS,
      workers: 0,
    });
    expect(dialog.recipes.some((r) => r.dark)).toBe(true);
    expect(columns(dialog)).toEqual(columns(rebuilt.table));
  });

  it('of a set without a see-through filament is the bake of before', async () => {
    const s = set('opaque', false);
    const model = await fitted(s);
    const base = Cal.currentTable();
    const before = await bakeFitted(model, base, FAST);
    const now = await bakeFitted(model, base, {
      ...FAST,
      seeThrough: seeThroughBake(s),
    });
    expect(JSON.stringify(now)).toBe(JSON.stringify(before));
  });

  it('leaves a saved table of the earlier bake as it is when the set is shown again', async () => {
    const s = set('old', true);
    const model = await fitted(s);
    const table = await bakeFitted(model, Cal.currentTable(), FAST);
    await Cal.applyCalibration({
      model,
      table,
      meta: {
        fittedAt: new Date().toISOString(),
        identity: Sets.setIdentity(),
      },
    });
    const saved = await Cal.storedText();
    await Sets.selectSet(BUILTIN_SET.id);
    await Sets.selectSet(s.id);
    await Sets.ensureEstimate(0);
    await Sets.finishEstimate();
    expect(await Cal.storedText()).toBe(saved);
    expect(Cal.currentTable().recipes.some((r) => r.dark)).toBe(false);
  });
});
