// Runs tools/check_3mf.py on 3mf bytes (the structural check every exported 3mf must pass).
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = resolve(
  fileURLToPath(new URL('.', import.meta.url)),
  '../../tools/check_3mf.py',
);

export const hasPython = (): boolean =>
  spawnSync('python3', ['--version']).status === 0;

/** Returns the checker's output; throws (with its output) when it reports errors. */
export function check3mf(bytes: Uint8Array): string {
  const dir = mkdtempSync(join(tmpdir(), 'check3mf-'));
  try {
    const f = join(dir, 'plate.3mf');
    writeFileSync(f, bytes);
    return execFileSync('python3', [SCRIPT, f], { encoding: 'utf8' });
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string };
    throw new Error(
      `check_3mf.py failed:\n${err.stdout ?? ''}${err.stderr ?? ''}`,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
