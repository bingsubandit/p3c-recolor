/** `?debug` in the URL shows the controls that are hidden from the normal UI (model-limit workarounds). */
export const isDebug = (): boolean =>
  typeof location !== 'undefined' &&
  new URLSearchParams(location.search).has('debug');

/** `?dev` in the URL opens the dev marking-task page (not linked from the normal UI; `?debug` links to it). */
export const isDev = (): boolean =>
  typeof location !== 'undefined' &&
  new URLSearchParams(location.search).has('dev');
