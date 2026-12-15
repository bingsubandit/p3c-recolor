// Writes the frozen targets and mask of the Dec 13 card (stage 1 step 4) from the four accepted DNGs, plus HASHES.md.
//   FREEZE=1 npx vitest run -c benchmark/vitest.benchmark.config.ts benchmark/freeze.bench.ts
// Refuses to overwrite an existing frozen file: a change is a new version (edit the version names here), never an edit.
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { expect, it } from 'vitest';
import {
  FROZEN_FILES,
  FROZEN_PHOTOS,
  HASHES_FILE,
  regenerate,
} from '../src/lib/benchmark/frozen';

const ROOT = resolve(__dirname, '../..');

it.skipIf(!process.env.FREEZE)(
  'freeze targets-v1 and mask-v1',
  () => {
    for (const f of [FROZEN_FILES.targets, FROZEN_FILES.mask, HASHES_FILE])
      expect(existsSync(resolve(ROOT, f)), `${f} exists: never edit`).toBe(
        false,
      );
    const { piece, readings, built } = regenerate(ROOT);
    const h = built.targets.header;
    for (const f of [FROZEN_FILES.targets, FROZEN_FILES.mask])
      mkdirSync(dirname(resolve(ROOT, f)), { recursive: true });
    writeFileSync(resolve(ROOT, FROZEN_FILES.targets), built.targetsJson);
    writeFileSync(resolve(ROOT, FROZEN_FILES.mask), built.maskJson);
    const commit = execSync('git rev-parse --short HEAD', { cwd: ROOT })
      .toString()
      .trim();
    writeFileSync(
      resolve(ROOT, HASHES_FILE),
      `# Frozen benchmark targets and masks

Pinned by \`app/src/lib/benchmark/frozen.test.ts\` (the committed bytes must hash to these lines) and recorded in every
run manifest. A frozen file is never edited: a changed detector, decoder, measure version or combination rule is a new
version (\`targets-v2\`, \`mask-v2\`) with its own line here. Hash format: \`sha256sum\` (hash, two spaces, path).

## card-2026-12-13, version 1 (Dec 15 2026, stage 1 step 4)

| Hash line below | What |
| --- | --- |
| targets-v1 | per-photo and combined reference-relative readings of every card cell, all four accepted photos |
| mask-v1 | every card cell: \`calibrated: fit\`, \`estimate: development\` (from pieces.json), valid where a reading exists |

\`\`\`
${built.targetsSha256}  ${FROZEN_FILES.targets}
${built.maskSha256}  ${FROZEN_FILES.mask}
\`\`\`

Inputs (all in the header of targets-v1.json too):

- photos (stored sha256): ${readings.map((r) => `${r.photo} ${r.storedSha256}`).join('; ')}
- photos in the targets: ${FROZEN_PHOTOS.join(', ')} (APC_0058, oblique, is refused at intake and not used)
- design sha256 ${h.designSha256}; layout sha256 ${h.layoutSha256}
- detector ${h.detectorVersion}; decoder ${h.decoderVersion}; measure ${h.measureVersion}; combine rule ${h.combineRuleId}
- generated at commit ${commit} by \`app/benchmark/freeze.bench.ts\`; piece ${piece.pieceId}
- note: four-photo combination is a new version, not a reproduction of the registered Dec 13 three-photo combined
  figure (stage 1 plan, section 3 item 8)
`,
    );
    console.log(
      `frozen targets ${built.targetsSha256} mask ${built.maskSha256}`,
    );
  },
  600_000,
);
