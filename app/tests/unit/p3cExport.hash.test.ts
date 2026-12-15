// The P3C export of the painted and unpainted cube must stay byte-identical, part by part, to the export
// of main before the UI stage 3 work (sha256 of every zip part, recorded in p3cExportSha256.golden.json).
// Part contents are compared, not the zip container, so the test does not depend on zip timestamps.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { expect, it } from 'vitest';
import { assignmentFor } from '../../src/lib/optimizer';
import { exportP3C } from '../../src/lib/threemf/export';
import { load } from '../../src/lib/threemf/load';
import { fixtureBytes } from '../helpers';
import { pinOwnerTable } from '../helpers/ownerTable';

// historical expectations of the owner's 2026-12-10 table (tests/helpers/ownerTable.ts)
pinOwnerTable();

const golden = JSON.parse(
  readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      'p3cExportSha256.golden.json',
    ),
    'utf8',
  ),
) as Record<string, string>;

it('P3C export parts of the painted and unpainted cube match the golden sha256', async () => {
  const out: Record<string, string> = {};
  for (const f of ['painted_cube.3mf', 'unpainted_cube.3mf']) {
    const m = await load(fixtureBytes(f));
    const ext = m.usedExtruders.length ? m.usedExtruders : [1];
    const recipes = [
      { slots: [1], ratios: [1] },
      { slots: [1, 3], ratios: [0.5, 0.5] },
      { slots: [2, 3, 5], ratios: [0.5, 0.3, 0.2] },
    ];
    const asg = ext.map((e, i) => assignmentFor(e, recipes[i % 3]));
    const zip = await JSZip.loadAsync(await exportP3C(m, asg));
    for (const n of Object.keys(zip.files).sort())
      if (!zip.files[n].dir)
        out[`${f}:${n}`] = createHash('sha256')
          .update(await zip.file(n)!.async('uint8array'))
          .digest('hex');
  }
  expect(out).toEqual(golden);
});
