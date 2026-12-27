// Landing page or editor while the app starts. The stored session is in localStorage, so whether a model is coming
// back is known before the first render; its files (IndexedDB) and their reading come later.
import type { SessionState } from './session';

/** The stored model the editor's frame is drawn for while it is read back. */
export interface Expected {
  name: string;
  /** how many more objects are on the plate */
  more: number;
  /** a colour was selected: the inspector takes its column */
  inspector: boolean;
}

export function expectedModel({ project }: SessionState): Expected | null {
  if (!project) return null;
  const [first] = project.objects;
  // all split from one file: named after it, as the top bar names it
  const file = project.objects.every((o) => o.file && o.record === first.record)
    ? first.file
    : undefined;
  return {
    name: file ?? first.name,
    more: file ? 0 : project.objects.length - 1,
    inspector: project.active !== null,
  };
}

/**
 * Whether the wait is over: the model is drawn, or the start has finished, nothing is being read and nothing is on
 * the plate (the files are gone, unreadable or the read was cancelled). Objects not drawn yet are still coming.
 */
export function waitOver(s: {
  drawn: boolean;
  started: boolean;
  reading: boolean;
  objects: number;
}): boolean {
  return s.drawn || (s.started && !s.reading && !s.objects);
}
