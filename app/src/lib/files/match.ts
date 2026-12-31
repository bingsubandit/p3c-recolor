// The file a model or material file refers to, among the files given: by path relative to the referring file
// first, then by name. Case, slash direction, percent encoding and Unicode form do not count.
import { parts } from './names';

const decoded = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s; // a lone "%" is part of the name
  }
};
const key = (path: string) =>
  parts(decoded(path).normalize('NFC').toLowerCase());

function resolve(dir: readonly string[], ref: readonly string[]): string {
  const out = [...dir];
  for (const s of ref) s === '..' ? out.pop() : out.push(s);
  return out.join('/');
}

/** The folders two paths share, counted from the top. */
export const commonDirs = (a: string, b: string) =>
  shared(key(a).slice(0, -1), key(b).slice(0, -1), false);

/** How many parts two paths share from one end. */
function shared(a: readonly string[], b: readonly string[], end: boolean) {
  let n = 0;
  while (
    n < a.length &&
    n < b.length &&
    a[end ? a.length - 1 - n : n] === b[end ? b.length - 1 - n : n]
  )
    n++;
  return n;
}

/**
 * `find(ref, from)`: the file `ref` means, as written in the file at `from`. Among several of the same name the one
 * whose folders agree most with `ref` wins, then the one nearest to `from`, then the first. A file marked as another
 * model's is taken only by its path.
 */
export function fileFinder<
  T extends { name: string; of?: 'theirs' | 'shared' },
>(files: readonly T[]) {
  const all = files.map((file) => ({ file, path: key(file.name) }));
  return (ref: string, from = ''): T | undefined => {
    const want = key(ref);
    const dir = key(from).slice(0, -1);
    const exact = resolve(dir, want);
    const hit = all.find((f) => f.path.join('/') === exact);
    if (hit) return hit.file;
    const name = want[want.length - 1];
    let best: T | undefined;
    let score = [-1, -1];
    for (const f of all) {
      if (f.file.of === 'theirs' || f.path[f.path.length - 1] !== name)
        continue;
      const s = [shared(f.path, want, true), shared(f.path, dir, false)];
      if (s[0] > score[0] || (s[0] === score[0] && s[1] > score[1])) {
        best = f.file;
        score = s;
      }
    }
    return best;
  };
}
