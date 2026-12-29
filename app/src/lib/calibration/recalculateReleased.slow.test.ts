// What builds with photo readings 1 and 2 stored (tests/fixtures/released/*-read1, -read2: written by those builds
// from two synthetic card photos) is recalculated by today's build, stays so after a reload, and Undo brings back
// what they stored.
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import '../../../tests/legacyFiles';
import { installFakeIdb, removeFakeIdb } from '../../../tests/helpers/fakeIdb';
import { fakeLocks } from '../../../tests/helpers/fakeLocks';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { writeStored, type Stored } from '../../../tests/helpers/releasedState';
import * as Corr from '../corrections';
import * as Sets from '../sets';
import { KEYS } from '../state/storage';
import { readingsOfText, readingsText } from './readings';
import {
  blockOf,
  recalculateDue,
  staleFrom,
  undoRecalculation,
} from './recalculate';
import { STAGES, versionOf } from './stages';
import { currentTable } from './store';

const mem = installMemStorage({ enumerable: true });
const { stores } = installFakeIdb();
vi.stubGlobal('navigator', { locks: fakeLocks() });
afterAll(() => {
  removeFakeIdb();
  vi.unstubAllGlobals();
});

const DIR = resolve(__dirname, '../../../tests/fixtures/released');
const folders = readdirSync(DIR).filter((f) => /-read\d+$/.test(f));

const inUse = () => Sets.recordsInUse()[0];
const state = () => ({
  id: inUse().id,
  optics: inUse()
    .filaments.map((f) => [f.key, f.mut, f.alb])
    .sort(),
  table: JSON.stringify(currentTable().recipes),
});
const blockNow = async () =>
  blockOf(inUse(), readingsOfText((await readingsText()) ?? undefined))!;
const pictures = () =>
  [...stores.get('kv')!.keys()].filter((k) =>
    k.startsWith(KEYS.photoPrefix),
  ).length;
const run = () =>
  recalculateDue({
    signal: new AbortController().signal,
    photons: 200,
    workers: 1,
  });
/** as the next start of the app finds it */
async function reload() {
  await Sets.reloadStoredSetup();
  Corr.loadPersisted();
}

describe('a calibration stored by an earlier build', () => {
  it.each(folders)(
    '%s: brought up to date, reloaded, undone, reloaded',
    async (folder) => {
      await Sets.resetSetupForTests();
      mem.clear();
      stores.get('kv')?.clear();
      writeStored(
        JSON.parse(
          readFileSync(resolve(DIR, folder, 'browser.json'), 'utf8'),
        ) as Stored,
        mem,
        stores,
      );
      await Sets.restoreSetup();
      Corr.loadPersisted();
      const old = state();
      const read = Number(folder.match(/\d+$/)![0]);
      expect(versionOf((await blockNow()).read)).toBe(read);
      expect(staleFrom(inUse(), await blockNow())).toBe('read');
      // the read-2 build's fit: today's only while the fit method is the one it used
      const keeps = read === 2 && versionOf(inUse().fit) >= STAGES.fit;

      const done = (await run())!;
      // today's reader reads the read-2 build's synthetic pictures the same, within their errors: with today's fit
      // method too, its calibration is kept
      if (keeps) {
        expect(done.cards).toHaveLength(0);
        expect(state()).toEqual(old);
        await reload();
        expect(state()).toEqual(old);
        expect((await run())!.cards).toHaveLength(0);
        expect(pictures()).toBe(2);
        return;
      }
      expect(done.cards).toHaveLength(1);
      expect(inUse()).toMatchObject({ replaces: old.id, fit: STAGES.fit });
      expect((await blockNow()).read).toBe(STAGES.read);
      expect((await blockNow()).picturesOf).toBeDefined();
      expect(staleFrom(inUse(), await blockNow())).toBeUndefined();
      const next = state();
      expect(next.table).not.toBe(old.table);
      expect(pictures()).toBe(2);

      await reload();
      expect(state()).toEqual(next);
      expect((await run())!.cards).toHaveLength(0);

      await undoRecalculation(done);
      expect(state()).toEqual(old);
      await reload();
      expect(state()).toEqual(old);
      expect((await run())!.cards).toHaveLength(0);
      expect(pictures()).toBe(2);
    },
  );
});
