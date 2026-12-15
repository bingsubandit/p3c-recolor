/** Build id: short commit sha and date, injected by vite.config.ts (`__BUILD_SHA__`, `__BUILD_DATE__`). */
declare const __BUILD_SHA__: string | undefined;
declare const __BUILD_DATE__: string | undefined;

/** Format the id shown to people: `abc1234 · 2026-12-15`. */
export function formatBuildId(sha: string, date: string): string {
  return `${sha} · ${date}`;
}

export const BUILD_SHA: string =
  typeof __BUILD_SHA__ === 'string' ? __BUILD_SHA__ : 'unknown';
export const BUILD_DATE: string =
  typeof __BUILD_DATE__ === 'string' ? __BUILD_DATE__ : 'unknown';
export const BUILD_ID: string = formatBuildId(BUILD_SHA, BUILD_DATE);
