import { describe, expect, it, vi } from 'vitest';
import { mulberry32 } from '../benchmark/lightUtil';
import { createHistory, keepLast, withinBudget, type History } from './history';

const make = (n = 0) => createHistory<number>(n);

describe('commit, undo, redo', () => {
  it('starts with nothing to undo or redo', () => {
    const h = make(1);
    expect(h.state).toBe(1);
    expect(h.canUndo).toBe(false);
    expect(h.canRedo).toBe(false);
    expect(h.undo()).toBe(false);
    expect(h.redo()).toBe(false);
    expect(h.undoLabel).toBeNull();
    expect(h.redoLabel).toBeNull();
  });

  it('undo returns the state before and redo brings the edit back, in order', () => {
    const h = make(0);
    h.commit(1, 'a');
    h.commit(2, 'b');
    h.commit(3, 'c');
    const seen: number[] = [];
    while (h.undo()) seen.push(h.state);
    expect(seen).toEqual([2, 1, 0]);
    const fwd: number[] = [];
    while (h.redo()) fwd.push(h.state);
    expect(fwd).toEqual([1, 2, 3]);
  });

  it('a new commit drops the redo trail', () => {
    const h = make(0);
    h.commit(1, 'a');
    h.commit(2, 'b');
    h.undo();
    expect(h.canRedo).toBe(true);
    h.commit(9, 'c');
    expect(h.canRedo).toBe(false);
    expect(h.redo()).toBe(false);
    h.undo();
    expect(h.state).toBe(1);
  });

  it('labels name the step undo and redo would take', () => {
    const h = make(0);
    h.commit(1, 'one');
    h.commit(2, 'two');
    expect(h.undoLabel).toBe('two');
    h.undo();
    expect(h.undoLabel).toBe('one');
    expect(h.redoLabel).toBe('two');
    h.redo();
    expect(h.redoLabel).toBeNull();
  });

  it('a commit equal to the present is skipped', () => {
    const h = make(0);
    h.commit(0, 'same');
    expect(h.canUndo).toBe(false);
    const eq = createHistory({ a: 1 }, { equals: (x, y) => x.a === y.a });
    eq.commit({ a: 1 }, 'same');
    expect(eq.canUndo).toBe(false);
    eq.commit({ a: 2 }, 'diff');
    expect(eq.canUndo).toBe(true);
  });

  it('shares structure: a step holds the old object by reference', () => {
    const mesh = { big: true };
    const h = createHistory({ mesh, n: 0 });
    h.commit({ mesh, n: 1 }, 'edit');
    h.undo();
    expect(h.state.mesh).toBe(mesh);
  });
});

describe('transactions', () => {
  it('many updates are one step', () => {
    const h = make(0);
    h.begin('drag');
    for (const v of [1, 2, 3]) h.update(v);
    expect(h.state).toBe(3);
    h.commit();
    expect(h.undoLabel).toBe('drag');
    h.undo();
    expect(h.state).toBe(0);
    expect(h.canUndo).toBe(false);
    h.redo();
    expect(h.state).toBe(3);
  });

  it('commit with no change adds no step; cancel restores the start', () => {
    const h = make(5);
    h.begin('noop');
    h.update(6);
    h.update(5);
    h.commit();
    expect(h.canUndo).toBe(false);
    h.begin('x');
    h.update(8);
    h.cancel();
    expect(h.state).toBe(5);
    expect(h.canUndo).toBe(false);
    expect(h.inTransaction).toBe(false);
  });

  it('begin while one is open commits the open one first', () => {
    const h = make(0);
    h.begin('a');
    h.update(1);
    h.begin('b');
    h.update(2);
    h.commit();
    expect(h.undoLabel).toBe('b');
    h.undo();
    expect(h.state).toBe(1);
    expect(h.undoLabel).toBe('a');
  });

  it('commit(next) and undo close an open transaction', () => {
    const h = make(0);
    h.begin('a');
    h.update(1);
    expect(h.canUndo).toBe(true);
    h.commit(2, 'b');
    expect(h.state).toBe(2);
    h.undo();
    expect(h.state).toBe(1);
    h.begin('c');
    h.update(5);
    h.undo();
    expect(h.state).toBe(1);
    expect(h.redoLabel).toBe('c');
  });

  it('update without a transaction is an error', () => {
    expect(() => make(0).update(1)).toThrow();
  });
});

describe('replace and reset', () => {
  it('replace changes the present without a step and keeps the stacks', () => {
    const h = make(0);
    h.commit(1, 'a');
    h.replace(7);
    expect(h.state).toBe(7);
    expect(h.undoLabel).toBe('a');
    h.undo();
    expect(h.state).toBe(0);
    h.redo();
    expect(h.state).toBe(7);
  });

  it('reset forgets every step', () => {
    const h = make(0);
    h.commit(1, 'a');
    h.undo();
    h.reset(4);
    expect(h.state).toBe(4);
    expect(h.canUndo || h.canRedo).toBe(false);
  });
});

describe('capacity', () => {
  it('keepLast drops the oldest steps', () => {
    const h = createHistory(0, { retain: keepLast(3) });
    for (let i = 1; i <= 6; i++) h.commit(i, `s${i}`);
    let n = 0;
    while (h.undo()) n++;
    expect(n).toBe(3);
    expect(h.state).toBe(3);
  });

  it('withinBudget keeps the newest steps that fit, never fewer than one', () => {
    const cost = (s: { before: number }) => s.before;
    const h = createHistory(0, { retain: withinBudget(cost, 10) });
    for (const v of [4, 4, 4, 4]) h.commit(v + h.state, 'x');
    let n = 0;
    while (h.undo()) n++;
    expect(n).toBeLessThan(4);
    const big = createHistory(100, { retain: withinBudget(cost, 10) });
    big.commit(1, 'x');
    big.commit(2, 'y');
    expect(big.canUndo).toBe(true);
  });
});

describe('subscribe', () => {
  it('notifies on changes and stops after unsubscribe; snapshot identity follows changes', () => {
    const h = make(0);
    const l = vi.fn();
    const off = h.subscribe(l);
    const s0 = h.snapshot();
    expect(h.snapshot()).toBe(s0);
    h.commit(1, 'a');
    expect(l).toHaveBeenCalledTimes(1);
    expect(h.snapshot()).not.toBe(s0);
    expect(h.snapshot()).toMatchObject({
      state: 1,
      canUndo: true,
      undoLabel: 'a',
    });
    h.undo();
    h.redo();
    expect(l).toHaveBeenCalledTimes(3);
    off();
    h.commit(2, 'b');
    expect(l).toHaveBeenCalledTimes(3);
  });
});

describe('tokens', () => {
  it('amend applies to the present while the step is current', () => {
    const h = make(0);
    h.commit(1, 'a');
    const t = h.token();
    expect(h.amend(t, (s) => s + 10)).toBe(true);
    expect(h.state).toBe(11);
    h.undo();
    h.redo();
    expect(h.state).toBe(11);
  });

  it.each([
    ['undo', (h: History<number>) => h.undo()],
    ['redo', (h: History<number>) => (h.undo(), h.redo())],
    ['a new commit', (h: History<number>) => h.commit(50, 'n')],
    ['reset', (h: History<number>) => h.reset(0)],
  ])('a token is invalid after %s', (_n, act) => {
    const h = make(0);
    h.commit(1, 'a');
    const t = h.token();
    act(h);
    const before = h.state;
    expect(h.amend(t, (s) => s + 10)).toBe(false);
    expect(h.state).toBe(before);
  });

  it('a token taken in a transaction survives its commit', () => {
    const h = make(0);
    h.begin('a');
    h.update(1);
    const t = h.token();
    h.commit();
    expect(h.amend(t, (s) => s + 1)).toBe(true);
    expect(h.state).toBe(2);
    h.undo();
    expect(h.state).toBe(0);
  });

  it('replace does not invalidate a token', () => {
    const h = make(0);
    const t = h.token();
    h.replace(3);
    expect(h.amend(t, (s) => s + 1)).toBe(true);
  });
});

describe('followUp: a derived update of a change', () => {
  const derive = (s: number) => s + 100;

  it('arrives before undo: joins the step that caused it, so one undo takes back both', () => {
    const h = make(0);
    h.commit(1, 'change');
    const t = h.token();
    expect(h.followUp(t, 'derived', derive, true)).toBe('joined');
    expect(h.state).toBe(101);
    expect(h.undoLabel).toBe('change');
    h.undo();
    expect(h.state).toBe(0);
    expect(h.canUndo).toBe(false);
    expect(h.redoLabel).toBe('change');
  });

  it('arrives before undo but after another step: a step of its own', () => {
    const h = make(0);
    h.commit(1, 'change');
    const t = h.token();
    h.commit(2, 'other');
    expect(h.followUp(t, 'derived', derive, true)).toBe('committed');
    expect(h.state).toBe(102);
    expect(h.undoLabel).toBe('derived');
  });

  it('without join it is a step of its own', () => {
    const h = make(0);
    h.commit(1, 'change');
    expect(h.followUp(h.token(), 'derived', derive, false)).toBe('committed');
    expect(h.undoLabel).toBe('derived');
  });

  it('arrives after undo: dropped, the present and the redo stack are untouched', () => {
    const h = make(0);
    h.commit(1, 'change');
    const t = h.token();
    h.undo();
    expect(h.followUp(t, 'derived', derive, true)).toBe('dropped');
    expect(h.followUp(t, 'derived', derive, false)).toBe('dropped');
    expect(h.state).toBe(0);
    expect(h.redoLabel).toBe('change');
    expect(h.canUndo).toBe(false);
  });

  it('arrives after undo and redo: dropped, the redone step is not extended', () => {
    const h = make(0);
    h.commit(1, 'change');
    const t = h.token();
    h.undo();
    h.redo();
    expect(h.followUp(t, 'derived', derive, true)).toBe('dropped');
    expect(h.state).toBe(1);
    expect(h.undoLabel).toBe('change');
  });

  it('a request made after the redo applies to the redone step', () => {
    const h = make(0);
    h.commit(1, 'change');
    h.undo();
    h.redo();
    expect(h.followUp(h.token(), 'derived', derive, true)).toBe('joined');
    expect(h.state).toBe(101);
  });

  it('is dropped after a reset', () => {
    const h = make(0);
    const t = h.token();
    h.reset(5);
    expect(h.followUp(t, 'derived', derive, false)).toBe('dropped');
    expect(h.state).toBe(5);
  });

  it('a dropped request never clears the redo stack', () => {
    const h = make(0);
    h.commit(1, 'a');
    h.commit(2, 'b');
    const t = h.token();
    h.undo();
    h.followUp(t, 'late', derive, false);
    expect(h.redoLabel).toBe('b');
    expect(h.undoLabel).toBe('a');
  });
});

describe('property: undo-all and redo-all revisit the same states', () => {
  it.each([1, 2, 3, 4, 5])('seed %i', (seed) => {
    const rnd = mulberry32(seed);
    const h = createHistory<number[]>([], { retain: keepLast(1000) });
    const seen: number[][] = [h.state];
    for (let i = 0; i < 60; i++) {
      const r = rnd();
      if (r < 0.6) {
        h.commit([...h.state, Math.floor(rnd() * 1000)], 'add');
        seen.push(h.state);
      } else if (r < 0.8) {
        h.begin('drag');
        for (let k = 0; k < 3; k++) h.update([...h.state, k]);
        h.commit();
        seen.push(h.state);
      } else if (h.canUndo) {
        h.undo();
        seen.length = Math.max(1, seen.length - 1);
      }
    }
    h.commit([...h.state, -1], 'end');
    seen.push(h.state);
    const final = h.state;
    const back: number[][] = [h.state];
    while (h.undo()) back.push(h.state);
    expect(back.reverse()).toEqual(seen);
    const fwd: number[][] = [h.state];
    while (h.redo()) fwd.push(h.state);
    expect(fwd).toEqual(seen);
    expect(h.state).toEqual(final);
  });
});

describe('rebase (a change from outside the history)', () => {
  it('applies to every state, drops the steps it empties and keeps tokens', () => {
    const h = createHistory<string>('a');
    h.commit('b', 'one');
    h.commit('c', 'two');
    h.commit('d', 'three');
    h.undo();
    const token = h.token();
    h.rebase((s) => (s === 'b' ? 'a' : s));
    expect(h.state).toBe('c');
    expect(h.redoLabel).toBe('three');
    expect(h.amend(token, (s) => s)).toBe(true);
    expect(h.undo()).toBe(true);
    expect(h.state).toBe('a');
    expect(h.canUndo).toBe(false);
    h.rebase(() => 'z');
    expect(h.canRedo).toBe(false);
  });
});
