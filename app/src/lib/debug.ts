/** `?debug` in the URL shows the controls that are hidden from the normal UI (model-limit workarounds). */
export const isDebug = (): boolean =>
  typeof location !== 'undefined' &&
  new URLSearchParams(location.search).has('debug');

/** `?dev` in the URL opens the dev marking-task page (not linked from the normal UI; `?debug` links to it). */
export const isDev = (): boolean =>
  typeof location !== 'undefined' &&
  new URLSearchParams(location.search).has('dev');

/**
 * `?calphotons=N` in the URL runs the calibration fit and rebake with N photons instead of the accuracy
 * defaults (for the end-to-end test of the code path; the result is noisy, never use it for a real fit).
 */
export const calPhotonsOverride = (): number | undefined => {
  if (typeof location === 'undefined') return undefined;
  const v = Number(new URLSearchParams(location.search).get('calphotons'));
  return Number.isFinite(v) && v >= 10 ? Math.round(v) : undefined;
};

/**
 * `?toprecipe` in the URL turns on the stage 3B top method (off by default): faces flatter than 30 degrees are
 * predicted with the flat-top column and exported in a dedicated top recipe. Debug only until the tops job is scored
 * (`project/research/s3b-tops-design-2026-12-17.md`).
 */
export const topRecipeFlag = (): boolean =>
  typeof location !== 'undefined' &&
  new URLSearchParams(location.search).has('toprecipe');
