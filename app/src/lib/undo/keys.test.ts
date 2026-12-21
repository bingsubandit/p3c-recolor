// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { bindUndoKeys, isTextEntry, undoKeyAction, type KeyLike } from './keys';

const ev = (o: Partial<KeyLike>): KeyLike => ({
  key: 'z',
  ctrlKey: true,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  defaultPrevented: false,
  target: null,
  ...o,
});

describe('undoKeyAction', () => {
  it('maps the standard bindings', () => {
    expect(undoKeyAction(ev({}))).toBe('undo');
    expect(undoKeyAction(ev({ ctrlKey: false, metaKey: true }))).toBe('undo');
    expect(undoKeyAction(ev({ shiftKey: true }))).toBe('redo');
    expect(undoKeyAction(ev({ key: 'Z', shiftKey: true }))).toBe('redo');
    expect(undoKeyAction(ev({ key: 'y' }))).toBe('redo');
  });
  it('ignores other keys, alt and handled events', () => {
    expect(undoKeyAction(ev({ key: 'a' }))).toBeNull();
    expect(undoKeyAction(ev({ ctrlKey: false }))).toBeNull();
    expect(undoKeyAction(ev({ altKey: true }))).toBeNull();
    expect(undoKeyAction(ev({ defaultPrevented: true }))).toBeNull();
  });
  it('ignores text fields but not ranges', () => {
    const input = (type: string) => {
      const i = document.createElement('input');
      i.type = type;
      return i;
    };
    expect(isTextEntry(input('text'))).toBe(true);
    expect(isTextEntry(document.createElement('textarea'))).toBe(true);
    expect(isTextEntry(input('range'))).toBe(false);
    expect(undoKeyAction(ev({ target: input('text') }))).toBeNull();
    expect(undoKeyAction(ev({ target: input('range') }))).toBe('undo');
  });
});

describe('bindUndoKeys', () => {
  const press = (init: KeyboardEventInit) => {
    const e = new KeyboardEvent('keydown', {
      key: 'z',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
      ...init,
    });
    document.body.dispatchEvent(e);
    return e;
  };

  it('drives the target and prevents the default; unbinds', () => {
    const t = { undo: vi.fn(), redo: vi.fn() };
    const off = bindUndoKeys(document, () => t);
    expect(press({}).defaultPrevented).toBe(true);
    press({ shiftKey: true });
    expect(t.undo).toHaveBeenCalledTimes(1);
    expect(t.redo).toHaveBeenCalledTimes(1);
    off();
    press({});
    expect(t.undo).toHaveBeenCalledTimes(1);
  });

  it('does nothing while a modal dialog is open or another handler took the key', () => {
    const t = { undo: vi.fn(), redo: vi.fn() };
    const off = bindUndoKeys(document, () => t);
    const dlg = document.createElement('div');
    dlg.setAttribute('aria-modal', 'true');
    document.body.append(dlg);
    press({});
    expect(t.undo).not.toHaveBeenCalled();
    dlg.remove();
    const handled = (e: Event) => e.preventDefault();
    document.body.addEventListener('keydown', handled);
    press({});
    document.body.removeEventListener('keydown', handled);
    expect(t.undo).not.toHaveBeenCalled();
    off();
  });
});
