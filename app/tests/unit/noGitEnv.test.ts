import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dropGitEnv } from '../noGitEnv';

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    cwd,
    encoding: 'utf8',
  });

describe('the git variables a hook exports', () => {
  it('do not reach the repository they name from a test that makes its own', () => {
    dropGitEnv();
    const outer = mkdtempSync(join(tmpdir(), 'outer-'));
    const own = mkdtempSync(join(tmpdir(), 'own-'));
    try {
      git(outer, 'init', '-q');
      process.env.GIT_DIR = join(outer, '.git');
      process.env.GIT_WORK_TREE = outer;
      // as inherited, git in the test's own directory would act on the outer repository
      expect(git(own, 'rev-parse', '--absolute-git-dir').trim()).toContain(
        'outer-',
      );
      dropGitEnv();
      git(own, 'init', '-q');
      writeFileSync(join(own, 'f'), 'x');
      git(own, 'add', 'f');
      git(own, 'commit', '-qm', 'x');
      expect(git(own, 'log', '--format=%s').trim()).toBe('x');
      expect(git(outer, 'count-objects').trim()).toMatch(/^0 objects/);
      expect(git(outer, 'status', '--porcelain')).toBe('');
      expect(readdirSync(outer)).toEqual(['.git']);
    } finally {
      dropGitEnv();
      rmSync(outer, { recursive: true, force: true });
      rmSync(own, { recursive: true, force: true });
    }
  });
});
