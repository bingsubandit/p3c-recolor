// A file's name may be a path relative to the folder or ZIP it came from, with "/" between the parts.

/** The parts of a path as written by any tool: either slash, no drive, no empty or "." parts. */
export const parts = (path: string): string[] =>
  path
    .replace(/\\/g, '/')
    .split('/')
    .filter((s, i) => s && s !== '.' && !(i === 0 && /^[a-z]:$/i.test(s)));

export const leaf = (path: string): string => parts(path).pop() ?? path;
