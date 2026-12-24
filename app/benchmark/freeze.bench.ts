// Writes the frozen targets and mask of the Dec 13 card (stage 1 step 4) from the four accepted DNGs, plus HASHES.md.
//   FREEZE=1 npx vitest run -c benchmark/vitest.benchmark.config.ts benchmark/freeze.bench.ts
// Refuses to overwrite an existing frozen file: a change is a new version (edit the version names here), never an edit.
import { execSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { expect, it } from 'vitest';
import {
  FROZEN_FILES,
  FROZEN_FILES_V2,
  FROZEN_PHOTOS,
  HASHES_FILE,
  regenerate,
} from '../src/lib/benchmark/frozen';

const ROOT = resolve(__dirname, '../..');

it.skipIf(process.env.FREEZE !== '1')(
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

it.skipIf(process.env.FREEZE !== 'v2')(
  'freeze targets-v2 and mask-v2',
  () => {
    for (const f of [FROZEN_FILES_V2.targets, FROZEN_FILES_V2.mask])
      expect(existsSync(resolve(ROOT, f)), `${f} exists: never edit`).toBe(
        false,
      );
    const { builtV2: b, built } = regenerate(ROOT);
    // the guarantee of the version: the target values are v1's, bit for bit
    const vals = (t: typeof built.targets) =>
      JSON.stringify(
        t.regions.map((g) => [g.perPhoto, g.combined?.rel, g.combined?.spread]),
      );
    expect(vals(b.targets)).toBe(vals(built.targets));
    writeFileSync(resolve(ROOT, FROZEN_FILES_V2.targets), b.targetsJson);
    writeFileSync(resolve(ROOT, FROZEN_FILES_V2.mask), b.maskJson);
    const commit = execSync('git rev-parse --short HEAD', { cwd: ROOT })
      .toString()
      .trim();
    const bp = b.targets.header.betweenPhoto;
    const flagged = b.targets.regions.filter((g) => g.status === 'disagree');
    appendFileSync(
      resolve(ROOT, HASHES_FILE),
      `
## card-2026-12-13, version 2 (Dec 15 2026, between-photo variance term)

Rule change, decided on synthetic validity (false-alarm rate, power, coverage on synthetic photos with known se, tau and
photo offsets: \`app/src/lib/benchmark/targetsV2.test.ts\`), NOT on scores. The card is opened development data.
v1 flagged every region "disagree" (Cochran Q on luma with weights 1/se^2, no between-photo term). v2 tests each channel
with weights 1/(se^2 + tau^2), tau pooled per channel, leave-one-region-out, against F(K-1, nu), Bonferroni over the
three channels. The target values (rel, spread, perPhoto) are v1's bit for bit; combined.se and status differ.

| Hash line below | What |
| --- | --- |
| targets-v2 | targets-v1 values; combined.se with the between-photo term; status from the F test; tau, nu, Q, photo effects |
| mask-v2 | same rule as mask-v1 (every card cell calibrated: fit, estimate: development); the "photos disagree" reasons follow v2 |

\`\`\`
${b.targetsSha256}  ${FROZEN_FILES_V2.targets}
${b.maskSha256}  ${FROZEN_FILES_V2.mask}
\`\`\`

- pooled tau per channel (rel units) ${bp.tau.join(', ')}; nu ${bp.nu[0]}; ${bp.nCells} cells with two or more photos
- regions flagged disagree under v2: ${flagged.length} of ${b.targets.regions.length} (v1: ${built.targets.regions.filter((g) => g.status === 'disagree').length})
- combine rule ${b.targets.header.combineRuleId}; generated at commit ${commit} by \`app/benchmark/freeze.bench.ts\` (FREEZE=v2)
- mask-v2 differs from mask-v1 only in the reasons of regions whose status changed
`,
    );
    console.log(`frozen targets-v2 ${b.targetsSha256} mask-v2 ${b.maskSha256}`);
  },
  600_000,
);
