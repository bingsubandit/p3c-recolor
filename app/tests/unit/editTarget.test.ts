import { describe, expect, it } from 'vitest';
import {
  buildGroups,
  editTarget,
  emptyState,
  mergeManual,
  type PaletteState,
} from '../../src/lib/palette';

const areas = { 1: 1, 2: 1, 3: 1, 4: 1 };
const start = (): PaletteState =>
  mergeManual(
    emptyState([1, 2, 3, 4], {
      1: '#ff0000',
      2: '#00ff00',
      3: '#0000ff',
      4: '#f01010',
    }),
    1,
    4,
  );
const rows = (s: PaletteState) =>
  buildGroups(s, areas).map((g) => [g.id, g.members, g.target]);
const edit = (s: PaletteState, ext: number, hex: string) => {
  const g = buildGroups(s, areas).find((x) => x.members.includes(ext))!;
  return editTarget(s, g.members, hex);
};

describe('editTarget with a merged row (colour picker drag)', () => {
  it('dragging a row next to another colour neither absorbs it nor touches its target', () => {
    let s = start();
    for (const h of ['#00ee10', '#0010f0', '#0000ee', '#802080', '#33608c'])
      s = edit(s, 2, h);
    expect(rows(s)).toEqual([
      [1, [1, 4], '#F70908'],
      [2, [2], '#33608c'],
      [3, [3], '#0000ff'],
    ]);
  });

  it('the row keeps its id and shows the picked colour, also for a row merged by hand', () => {
    let s = start();
    const ids = () => buildGroups(s, areas).map((g) => g.id);
    const before = ids();
    for (const h of ['#101010', '#203040', '#12ab34', '#12ab35']) {
      s = edit(s, 4, h);
      expect(ids()).toEqual(before);
      expect(buildGroups(s, areas)[0].target).toBe(h);
    }
    expect(buildGroups(s, areas)[0].members).toEqual([1, 4]);
  });

  it('an edited row is not absorbed by a row dragged into it', () => {
    let s = edit(start(), 3, '#0000ee');
    s = edit(s, 2, '#0000ef');
    expect(rows(s).map((r) => r[1])).toEqual([[1, 4], [2], [3]]);
  });
});
