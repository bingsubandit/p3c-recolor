/** `?debug` in the URL shows the controls that are hidden from the normal UI (model-limit workarounds). */
export const isDebug = (): boolean =>
  typeof location !== 'undefined' &&
  new URLSearchParams(location.search).has('debug');
