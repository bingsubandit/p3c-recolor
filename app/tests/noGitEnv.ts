// A git hook exports GIT_DIR and friends. Inherited by a test's `git` child (hook run from a linked worktree), they
// point it at the outer repository instead of the test's own directory. Set up before every test file.
import { execFileSync } from 'node:child_process';

export function dropGitEnv(): void {
  const names = execFileSync('git', ['rev-parse', '--local-env-vars'], {
    encoding: 'utf8',
  });
  for (const name of names.split('\n')) if (name) delete process.env[name];
}

dropGitEnv();
