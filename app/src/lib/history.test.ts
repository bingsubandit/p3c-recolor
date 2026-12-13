import { describe, expect, it } from 'vitest';
import {
  COALESCE_MS,
  HISTORY_LIMIT,
  canRedo,
  canUndo,
  emptyHistory,
  pushHistory,
  redoHistory,
  undoHistory,
} from './history';

describe('history', () => {
  it('starts empty: nothing to undo or redo', () => {
    const h = emptyHistory<number>();
    expect(canUndo(h)).toBe(false);
    expect(canRedo(h)).toBe(false);
    expect(undoHistory(h, 1)).toBeNull();
    expect(redoHistory(h, 1)).toBeNull();
  });

  it('undo returns the state before the edit and redo brings the edit back', () => {
    let h = pushHistory(emptyHistory<string>(), 'a');
    const u = undoHistory(h, 'b')!;
    expect(u.state).toBe('a');
    h = u.history;
    expect(canUndo(h)).toBe(false);
    expect(canRedo(h)).toBe(true);
    const r = redoHistory(h, 'a')!;
    expect(r.state).toBe('b');
    expect(canUndo(r.history)).toBe(true);
    expect(canRedo(r.history)).toBe(false);
  });

  it('walks several steps back and forward in order', () => {
    let h = emptyHistory<number>();
    h = pushHistory(h, 0);
    h = pushHistory(h, 1);
    h = pushHistory(h, 2);
    let now = 3;
    const seen: number[] = [];
    for (let i = 0; i < 3; i++) {
      const u = undoHistory(h, now)!;
      seen.push(u.state);
      h = u.history;
      now = u.state;
    }
    expect(seen).toEqual([2, 1, 0]);
    expect(redoHistory(h, 0)!.state).toBe(1);
  });

  it('a new edit clears the redo trail', () => {
    let h = pushHistory(emptyHistory<number>(), 0);
    h = undoHistory(h, 1)!.history;
    expect(canRedo(h)).toBe(true);
    h = pushHistory(h, 0);
    expect(canRedo(h)).toBe(false);
  });

  it('pushes with one key inside the window are one step that returns to the first state', () => {
    let h = pushHistory(emptyHistory<number>(), 10, 'mix:1', 1000);
    h = pushHistory(h, 15, 'mix:1', 1000 + COALESCE_MS - 1);
    h = pushHistory(h, 20, 'mix:1', 1000 + COALESCE_MS + 5);
    // the third push is inside the window of the second (a drag keeps extending it)
    expect(h.past).toEqual([10]);
    expect(undoHistory(h, 25)!.state).toBe(10);
  });

  it('a different key, a gap longer than the window, or no key starts a new step', () => {
    let h = pushHistory(emptyHistory<number>(), 1, 'mix:1', 0);
    h = pushHistory(h, 2, 'mix:2', 10);
    h = pushHistory(h, 3, 'mix:2', 10 + COALESCE_MS + 1);
    h = pushHistory(h, 4);
    h = pushHistory(h, 5);
    expect(h.past).toEqual([1, 2, 3, 4, 5]);
  });

  it('keeps at most HISTORY_LIMIT steps, dropping the oldest', () => {
    let h = emptyHistory<number>();
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) h = pushHistory(h, i);
    expect(h.past).toHaveLength(HISTORY_LIMIT);
    expect(h.past[0]).toBe(5);
  });
});
