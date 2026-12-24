/**
 * Scores the pre-registered Dec 13 card predictions (arms E0, E2, H, E2c, E2c-rb1) against the opened card
 * measurements. Deterministic; no model, constant or detector is touched. Rule and arms:
 * project/test-prints/card-2026-12-13/predictions/README.md. The photos are combined by the rule frozen at
 * registration (lib/combineRegistered2026-12-13.ts), so the committed scores reproduce at every later commit
 * (tests/unit/cardScoreReproduces.test.ts).
 * Run: CARD=../project/test-prints/card-2026-12-13 OUT=<dir> npx vitest run -c sims/vitest.sims.config.ts sims/card_score.sim.ts
 * Writes OUT/scores.json and OUT/tables.md.
 * Optional, for another set of readings (the back-lit detector's, Dec 15): MEASURED (a file under CARD, default
 * intake/measured.json; its hash is checked only for the default), RERUN (the measureCard re-run on the E2c bases,
 * default intake/measured-e2c-bases.json), NAME (output stem, default scores / tables: NAME.json, NAME.md) and
 * COMBOS (photo names joined by +, several separated by a comma: further combinations next to the combination of all).
 * CURRENT=1 combines by the app's present combine.ts instead and writes NAME-current.json / NAME-current.md,
 * labelled "current pipeline (not the registered rule)".
 */
import { it } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { scoreCard } from './lib/cardScore';

it('card score', () => {
  const out = process.env.OUT!;
  mkdirSync(out, { recursive: true });
  const currentRule = process.env.CURRENT === '1';
  const { scores, md } = scoreCard({
    dir: process.env.CARD!,
    measuredFile: process.env.MEASURED,
    rerunFile: process.env.RERUN,
    combos: (process.env.COMBOS ?? '').split(',').filter(Boolean),
    currentRule,
  });
  const sfx = currentRule ? '-current' : '';
  writeFileSync(
    `${out}/${process.env.NAME ?? 'scores'}${sfx}.json`,
    `${JSON.stringify(scores, null, 1)}\n`,
  );
  writeFileSync(
    `${out}/${process.env.NAME ?? 'tables'}${sfx}.md`,
    currentRule ? `current pipeline (not the registered rule)\n${md}` : md,
  );
});
