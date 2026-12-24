// Builds the CLICKS list of plate_a_measure.sim.ts from a folder of dev-page click exports (set N, plate A').
//   node sims/lighting_entries.mjs <clicks dir> <photos dir> <out entries.json>
// Entry: { clicksFile, file: <photos dir>/<image name stem>.dng, key: <export file stem> }. The sha256 of the DNG is checked
// against the clicks' image hash (a click made on another file is refused).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const [dir, photos, out] = process.argv.slice(2);
if (!dir || !photos || !out)
  throw new Error(
    'usage: lighting_entries.mjs <clicks dir> <photos dir> <out.json>',
  );
const entries = [];
for (const name of readdirSync(dir).sort()) {
  if (!name.endsWith('.json')) continue;
  const f = JSON.parse(readFileSync(join(dir, name), 'utf8'));
  if (f.format !== 'p3c-v3-clicks') continue;
  const stem = basename(f.image.name).replace(/\.[^.]+$/, '');
  const file = resolve(photos, `${stem}.dng`);
  const sha = createHash('sha256').update(readFileSync(file)).digest('hex');
  if (sha !== f.image.sha256)
    throw new Error(
      `${name}: the clicks were made on another file than ${file}`,
    );
  entries.push({
    clicksFile: resolve(dir, name),
    file,
    key: name.replace(/(\.clicks)?\.json$/, ''),
  });
}
writeFileSync(out, JSON.stringify(entries, null, 1) + '\n');
console.log(`${entries.length} entries -> ${out}`);
