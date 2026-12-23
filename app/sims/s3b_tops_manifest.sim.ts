// Builds the scorer's manifest (s3b-tops-manifest-v1) for the real stage 3B run from a folder of DNGs
// (P<piece>_<overhead|frontal|perp45>_<n>.dng) and the exported `tops_*.clicks.json` files (same folder by default).
// It reads file names, the clicks files' image name and hash, and hashes the DNG bytes; it decodes nothing and reads no colour.
// Problems (a photo without clicks, clicks made on another file, a name that does not parse) are printed and nothing is written.
// Env: PHOTOS (folder of DNGs), CLICKS (folder of clicks files, default PHOTOS), OUT (manifest file, default PHOTOS/manifest.json;
// photo and clicks paths in it are relative to OUT's folder, so keep OUT in the PHOTOS folder).
// Run (from app/): PHOTOS=... npx vitest run -c sims/vitest.sims.config.ts sims/s3b_tops_manifest.sim.ts
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { expect, it } from 'vitest';
import {
  buildTopsManifest,
  type LocalClicksInfo,
} from '../src/lib/devTopsLocal';

it.skipIf(!process.env.PHOTOS)('build the tops manifest', () => {
  const photos = resolve(process.env.PHOTOS!);
  const clicks = resolve(process.env.CLICKS ?? process.env.PHOTOS!);
  const out = resolve(process.env.OUT ?? join(photos, 'manifest.json'));
  const rel = (dir: string, f: string) =>
    relative(resolve(out, '..'), join(dir, f));
  const dngs = readdirSync(photos).filter((f) => /\.dng$/i.test(f));
  const cl: LocalClicksInfo[] = readdirSync(clicks)
    .filter((f) => /\.clicks\.json$/.test(f))
    .map((f) => {
      const j = JSON.parse(readFileSync(join(clicks, f), 'utf8'));
      return {
        file: rel(clicks, f),
        slot: j.slot,
        imageName: j.image.name,
        imageSha256: j.image.sha256,
        scheme: j.scheme,
        overlayConfirmed: j.overlayConfirmed,
      };
    });
  const r = buildTopsManifest(
    dngs.map((f) => ({
      file: f,
      sha256: createHash('sha256')
        .update(readFileSync(join(photos, f)))
        .digest('hex'),
    })),
    cl,
  );
  // photo paths are relative to the manifest too
  for (const c of r.manifest.captures) c.photo = rel(photos, c.photo);
  console.log(`${r.manifest.captures.length} captures`);
  for (const p of r.problems) console.log(`PROBLEM ${p}`);
  expect(r.problems).toEqual([]);
  writeFileSync(out, JSON.stringify(r.manifest, null, 2) + '\n');
  console.log(`wrote ${out}`);
});
