// @vitest-environment jsdom
import { act, fireEvent, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createHistory } from './history';
import { useGesture, useHistory } from './react';

describe('useHistory', () => {
  it('re-renders with the new snapshot', () => {
    const h = createHistory(0);
    const { result } = renderHook(() => useHistory(h));
    expect(result.current.canUndo).toBe(false);
    act(() => h.commit(1, 'a'));
    expect(result.current).toMatchObject({ state: 1, undoLabel: 'a' });
  });
});

describe('useGesture', () => {
  it('changes with one key are one step, closed by pointerup', () => {
    const h = createHistory(0);
    const { result } = renderHook(() => useGesture(h));
    act(() => {
      for (const v of [1, 2, 3]) result.current.change('k', 'drag', v);
    });
    expect(h.state).toBe(3);
    expect(h.inTransaction).toBe(true);
    act(() => void fireEvent.pointerUp(document));
    expect(h.inTransaction).toBe(false);
    expect(h.undoLabel).toBe('drag');
    h.undo();
    expect(h.state).toBe(0);
    expect(h.canUndo).toBe(false);
  });

  it('a different key starts a new step; keyup and focusout close too', () => {
    const h = createHistory(0);
    const { result } = renderHook(() => useGesture(h));
    act(() => {
      result.current.change('a', 'first', 1);
      result.current.change('b', 'second', 2);
    });
    act(() => void fireEvent.keyUp(document));
    expect(h.undoLabel).toBe('second');
    h.undo();
    expect(h.undoLabel).toBe('first');
    act(() => result.current.change('c', 'third', 5));
    act(() => void fireEvent.focusOut(document));
    expect(h.inTransaction).toBe(false);
  });
});
