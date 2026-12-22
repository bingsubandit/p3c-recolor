import type { OptimizerParams } from '../optimizer';
import { ROT_IDENT, type Rot } from '../orientation';
import { emptyState, type PaletteState } from '../palette';
import { deepEqual } from './equal';
import {
  createHistory,
  keepLast,
  DEFAULT_STEP_LIMIT,
  type History,
} from './history';
import type { SetupState } from '../sets';
import { retainModels, type ModelRef } from './modelRef';

/**
 * What undo restores. Recipes are part of it: they are what is exported, and undo must give a hand-set or
 * unlocked mix back exactly. Selection and the open colour are restored with a step and are never a step.
 * Derived data (previews, errors, tables, estimates) is not here.
 */
export interface ProjectDoc {
  /** the open model's geometry, shared by reference (never copied); null = nothing open */
  model: ModelRef | null;
  /** display and export base name */
  name: string;
  /** print orientation applied on top of the loaded model */
  rot: Rot;
  pal: PaletteState;
  /**
   * Printers, filament sets and the active choice of both (an immutable value shared between steps), so undoing
   * a set change brings back the set and the palette drawn with it in one step. Stored calibrations and fits,
   * corrections and imported files are not part of it: they are facts that outlive a step. null = not tracked.
   */
  setup: SetupState | null;
  hidden: number[];
  params: OptimizerParams;
  selected: number[];
  active: number | null;
}

export type ProjectHistory = History<ProjectDoc>;

export const emptyDoc = (
  params: OptimizerParams,
  setup: SetupState | null = null,
): ProjectDoc => ({
  model: null,
  name: 'model',
  rot: ROT_IDENT,
  pal: emptyState([], {}),
  setup,
  hidden: [],
  params,
  selected: [],
  active: null,
});

/** The model is compared by identity (it is never copied, and its arrays are far too large to walk). */
export const docEquals = (a: ProjectDoc, b: ProjectDoc): boolean => {
  if (a.model !== b.model) return false;
  const { model: _a, ...ra } = a;
  const { model: _b, ...rb } = b;
  return deepEqual(ra, rb);
};

/** Newest `limit` steps, and no more than one model besides the open one (see `retainModels`). */
export const createProjectHistory = (
  initial: ProjectDoc,
  limit = DEFAULT_STEP_LIMIT,
): ProjectHistory => {
  const byCount = keepLast<ProjectDoc>(limit);
  return createHistory(initial, {
    equals: docEquals,
    retain: (past, present) => retainModels(byCount(past, present), present),
  });
};

type Update<T> = T | ((prev: T) => T);

/** `useState`-style setters that change the present document without making a step. */
export function docSetters(history: ProjectHistory) {
  const field =
    <K extends keyof ProjectDoc>(key: K) =>
    (v: Update<ProjectDoc[K]>) => {
      const d = history.state;
      const next =
        typeof v === 'function'
          ? (v as (p: ProjectDoc[K]) => ProjectDoc[K])(d[key])
          : v;
      // an unchanged field leaves the document as it is: a new object would no longer be the state a load, an undo
      // or a redo installed
      if (Object.is(next, d[key])) return;
      history.replace({ ...d, [key]: next });
    };
  return {
    setPal: field('pal'),
    setHidden: field('hidden'),
    setParams: field('params'),
    setSelected: field('selected'),
    setActive: field('active'),
  };
}
