# P3C Recolor

P3C Recolor is a web tool that recolours multicolour 3MF and textured models with mixed filaments, previews the result and exports a Bambu Studio 3MF. It is built for the Bambu Lab P3C and designed for other printers and filament sets. The site is https://bingsubandit.github.io/p3c-recolor/.

## Start here

1. `AGENTS.md` is the contributor start sequence, for people and AI agents alike.
2. `project/tracker.md` says which plan step is open and what finishes it.
3. `project/handoff.md` gives the current state, open work and blockers.
4. `project/release-plan-v2.md` is the plan of record.
5. `project/decisions.md` records decisions and closed investigations.
6. `docs/standing-rules.md` holds the owner's rules and their reasons.

## Build and test

The app is in `app/` (Vite, React, TypeScript). You need Node 20 or later and Git LFS.

```bash
git lfs install
GIT_LFS_SKIP_SMUDGE=1 git clone https://github.com/bingsubandit/p3c-recolor.git
cd p3c-recolor
git lfs pull --include="app/public,app/src/assets,app/tests/fixtures"
git config core.hooksPath .githooks
cd app && npm ci && npm run check
```

`npm run check` runs the same quick gates as CI. See `docs/testing.md` for the test tiers. Run `python3 tools/check_3mf.py FILE` on every 3MF.
