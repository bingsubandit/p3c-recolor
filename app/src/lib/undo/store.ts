import type { OptimizerParams } from '../optimizer';
import { emptyState, type PaletteState } from '../palette';
import { deepEqual } from './equal';
import { createHistory, type History } from './history';

/**
 * What undo restores. Recipes are part of it: they are what is exported, and undo must give a hand-set or
 * unlocked mix back exactly. Selection and the open colour are restored with a step and are never a step.
 * Derived data (previews, errors, tables, estimates) is not here.
 */
export interface ProjectDoc {
  pal: PaletteState;
  hidden: number[];
  params: OptimizerParams;
  selected: number[];
  active: number | null;
}

export type ProjectHistory = History<ProjectDoc>;

export const emptyDoc = (params: OptimizerParams): ProjectDoc => ({
  pal: emptyState([], {}),
  hidden: [],
  params,
  selected: [],
  active: null,
});

export const docEquals = (a: ProjectDoc, b: ProjectDoc): boolean =>
  deepEqual(a, b);

export const createProjectHistory = (initial: ProjectDoc): ProjectHistory =>
  createHistory(initial, { equals: docEquals });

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
