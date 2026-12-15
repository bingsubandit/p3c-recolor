// "Real LFS file present": the file exists and is not a Git LFS pointer. A clone made with GIT_LFS_SKIP_SMUDGE=1 holds
// pointer files (text starting with the line below) for every LFS path that was not pulled. Tests that need the real
// bytes (data/photos, ...) skip with this instead of failing.
import { closeSync, existsSync, openSync, readSync } from 'node:fs';

export const LFS_POINTER_PREFIX = 'version https://git-lfs.github.com/spec/v1';

export function realLfsFile(path: string | URL): boolean {
  if (!existsSync(path)) return false;
  const fd = openSync(path, 'r');
  try {
    const buf = Buffer.alloc(LFS_POINTER_PREFIX.length);
    const n = readSync(fd, buf, 0, buf.length, 0);
    return buf.toString('utf8', 0, n) !== LFS_POINTER_PREFIX;
  } finally {
    closeSync(fd);
  }
}
