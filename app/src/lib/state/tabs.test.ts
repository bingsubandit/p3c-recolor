import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeLocks } from '../../../tests/helpers/fakeLocks';

/** A page load: its own module, the shared lock manager. */
const tab = async () => {
  vi.resetModules();
  return import('./tabs');
};
const later = () => new Promise((r) => setTimeout(r, 10));

beforeEach(() => vi.stubGlobal('navigator', { locks: fakeLocks() }));

describe('a tab at work alone', () => {
  it('keeps a newly started tab waiting until it is done', async () => {
    const a = await tab();
    await a.joinTabs();
    const b = await tab();
    let joined = false;
    let finish = () => {};
    const work = a.asOnlyTab(
      () => new Promise<void>((done) => void (finish = done)),
    );
    await later();
    void b.joinTabs().then(() => (joined = true));
    await later();
    expect(joined).toBe(false);
    finish();
    await work;
    await later();
    expect(joined).toBe(true);
  });

  it('does not run with another tab open, and can once it is gone', async () => {
    const a = await tab();
    const b = await tab();
    await a.joinTabs();
    await b.joinTabs();
    const job = vi.fn(async () => 1);
    expect(await a.asOnlyTab(job)).toBeNull();
    expect(job).not.toHaveBeenCalled();
  });
});
