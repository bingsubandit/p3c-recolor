export type UndoKeyAction = 'undo' | 'redo';

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
  target: EventTarget | null;
}

const NON_TEXT_INPUTS = new Set([
  'range',
  'checkbox',
  'radio',
  'color',
  'button',
]);

/** True where the browser keeps its own undo: text inputs, textareas, selects, contenteditable. */
export function isTextEntry(target: EventTarget | null): boolean {
  const t = target as HTMLElement | null;
  if (!t || !t.tagName) return false;
  return (
    t.isContentEditable ||
    t.tagName === 'TEXTAREA' ||
    t.tagName === 'SELECT' ||
    (t.tagName === 'INPUT' &&
      !NON_TEXT_INPUTS.has((t as HTMLInputElement).type))
  );
}

/** True while a modal dialog is open; it owns its own undo. */
export const modalOpen = (doc: Document): boolean =>
  doc.querySelector('[aria-modal="true"]') !== null;

/**
 * The undo or redo a key press asks for, or null. Cmd/Ctrl+Z undoes, Shift+Cmd/Ctrl+Z and Ctrl+Y redo. Nothing
 * when the event was already handled or focus is in a text field.
 */
export function undoKeyAction(e: KeyLike): UndoKeyAction | null {
  if (e.defaultPrevented || e.altKey || !(e.ctrlKey || e.metaKey)) return null;
  const k = e.key.toLowerCase();
  if (k !== 'z' && k !== 'y') return null;
  if (isTextEntry(e.target)) return null;
  return k === 'y' || e.shiftKey ? 'redo' : 'undo';
}

export interface UndoKeyTarget {
  undo(): unknown;
  redo(): unknown;
}

/** Listen on `doc` and drive `target`; skipped while a modal dialog is open. Returns the unbind function. */
export function bindUndoKeys(
  doc: Document,
  target: () => UndoKeyTarget,
): () => void {
  const onKey = (e: KeyboardEvent) => {
    const action = undoKeyAction(e);
    if (!action || modalOpen(doc)) return;
    e.preventDefault();
    target()[action]();
  };
  doc.addEventListener('keydown', onKey);
  return () => doc.removeEventListener('keydown', onKey);
}
