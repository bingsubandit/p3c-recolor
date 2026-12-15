/**
 * Writes dist/manifest.json after `vite build`: source sha, build id, enabled routes, config versions
 * and the sha256 of every dist asset. `assetsDigest` is the sha256 of the sorted "<sha256>  <path>" lines,
 * so one string identifies the whole tree. Run by `npm run build`.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildInfo } from '../buildInfo.ts';
import { formatBuildId } from '../src/lib/buildId.ts';
import { configVersions, enabledRoutes } from '../src/lib/release.ts';

const dist = join(fileURLToPath(new URL('..', import.meta.url)), 'dist');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');

const info = buildInfo();
const full =
  process.env.BUILD_SHA?.trim() ||
  execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();

const assets: Record<string, string> = {};
for (const p of walk(dist).sort()) {
  const rel = relative(dist, p).split('\\').join('/');
  if (rel === 'manifest.json') continue;
  assets[rel] = sha256(readFileSync(p));
}
const assetsDigest = sha256(
  Buffer.from(
    Object.entries(assets)
      .map(([p, h]) => `${h}  ${p}`)
      .join('\n'),
  ),
);

const manifest = {
  sourceSha: full,
  buildId: formatBuildId(info.sha, info.date),
  routes: enabledRoutes(),
  versions: configVersions(),
  assetsDigest,
  assets,
};
writeFileSync(
  join(dist, 'manifest.json'),
  JSON.stringify(manifest, null, 2) + '\n',
);
console.log(
  `manifest.json: ${manifest.buildId}, ${Object.keys(assets).length} assets, digest ${assetsDigest}`,
);
