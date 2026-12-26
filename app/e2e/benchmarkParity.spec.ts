import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import JSZip from 'jszip';
import { createHash } from 'node:crypto';
import { exportOk, loadCube, oldSpools } from './helpers';

// Stage 1 step 10, browser parity: the production scorecard's Node run (app/benchmark/cube.bench.ts: assignModel
// and exportP3C on the shipped estimate table) and the browser (the public UI: load the bundled painted cube, read
// the palette rows, export through the dialog) must give the same recipes and the same exported assignments. Only
// this tier may claim "browser route" for the assignment and export (stage 1 plan, section 2).
test.setTimeout(240_000);

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');

// the files of a 3MF whose bytes are the export's assignment and slot plan (not the zip's own bookkeeping)
const sha = (b: Uint8Array | string) =>
  createHash('sha256').update(b).digest('hex');
async function entries(bytes: Uint8Array) {
  const zip = await JSZip.loadAsync(bytes);
  const out: Record<string, string> = {};
  for (const [name, f] of Object.entries(zip.files))
    if (!f.dir) out[name] = sha(await f.async('uint8array'));
  return out;
}

test.beforeEach(({ context }) => oldSpools(context));

test('Node assignments and export equal the browser for the same table', async ({ page }) => {
  const out = mkdtempSync(join(tmpdir(), 'bench-parity-'));
  execFileSync(
    'npx',
    [
      'vitest',
      'run',
      '-c',
      'benchmark/vitest.benchmark.config.ts',
      'benchmark/cube.bench.ts',
    ],
    { cwd: APP, env: { ...process.env, OUT: out }, stdio: 'pipe' },
  );
  const node = JSON.parse(
    readFileSync(join(out, 'cube-node.json'), 'utf8'),
  ) as {
    attempt: { sha256: string; assignments: Record<string, string> };
    rows: { extruder: number; text: string }[];
  };

  // the browser starts on the shipped table (no calibration, no bake): the same table as the Node arm
  await loadCube(page, '/');
  const rows = () =>
    page
      .locator('.palette .row .mixbar')
      .evaluateAll((els) =>
        els.map((e) =>
          [...e.querySelectorAll('.seg')]
            .map((s) => s.getAttribute('title'))
            .join(' · '),
        ),
      );
  // the rows are in palette order; compare as lists sorted by text so a row order change is not a false alarm.
  // Polled: the old set's table is fetched at start, and a model opened before it arrives is solved again then
  await expect
    .poll(async () => (await rows()).sort())
    .toEqual(node.rows.map((r) => r.text).sort());

  const { path } = await exportOk(page);
  const browserFile = new Uint8Array(readFileSync(path));
  const nodeFile = new Uint8Array(
    readFileSync(join(out, 'painted_cube-estimate.3mf')),
  );
  const [b, n] = [await entries(browserFile), await entries(nodeFile)];
  expect(Object.keys(b).sort()).toEqual(Object.keys(n).sort());
  const differ = Object.keys(n).filter((k) => b[k] !== n[k]);
  expect(differ).toEqual([]);
});
