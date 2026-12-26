import type { Recipe } from './types';

/** Identity of a mix: its slots and ratios. */
export const recipeKey = (r: Recipe): string =>
  r.slots.join('+') + '@' + r.ratios.map((x) => x.toFixed(4)).join('/');
