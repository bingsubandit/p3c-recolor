// Git hooks set GIT_DIR and friends. Inherited by a test's `git` child (run from a linked worktree), they would
// point it at the outer repository instead of the test's own directory.
for (const name of Object.keys(process.env))
  if (name.startsWith('GIT_')) delete process.env[name];
