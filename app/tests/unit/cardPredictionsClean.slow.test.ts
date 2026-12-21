// The committed clean-arm predictions of the Dec 13 card (predictions-clean.json, registered Dec 15) reproduce.
// The sim pins the inversion kernel the record was made with (kernel 'v1', the default until the S1 change of
// Dec 16, project/decisions.md "S1 done"); the engine kernel is the default now and gives different estimate optics,
// so without the pin the output differs from the record. Runs the sim (about 90 s, 20000 photons) and compares
// parsed JSON (the committed file was re-indented by the formatter). Run alone:
//   npx vitest run -c vitest.slow.config.ts tests/unit/cardPredictionsClean.slow.test.ts
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const CARD = `${__dirname}/../../../project/test-prints/card-2026-12-13`;

it('predictions-clean.json reproduces from the sim at the current code', () => {
  const out = join(mkdtempSync(join(tmpdir(), 'pred-clean-')), 'out.json');
  execFileSync(
    'npx',
    [
      'vitest',
      'run',
      '-c',
      'sims/vitest.sims.config.ts',
      'sims/card_predictions_clean.sim.ts',
    ],
    {
      cwd: `${__dirname}/../..`,
      env: {
        ...process.env,
        LAYOUT: '../project/test-prints/card-2026-12-13/layout.json',
        OUT: out,
        PHOTONS: '20000',
      },
      stdio: 'pipe',
    },
  );
  expect(JSON.parse(readFileSync(out, 'utf8'))).toEqual(
    JSON.parse(
      readFileSync(`${CARD}/predictions/predictions-clean.json`, 'utf8'),
    ),
  );
});
