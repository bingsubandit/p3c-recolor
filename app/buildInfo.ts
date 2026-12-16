import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

function git(args: string[]): string | undefined {
  try {
    return execFileSync('git', args, {
      encoding: 'utf8',
      env: { ...process.env, TZ: 'UTC' },
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return undefined;
  }
}

/**
 * Short commit sha and date of the build. `BUILD_SHA` (the CI commit) wins over `git rev-parse`;
 * the date is `BUILD_DATE` or else the commit's own date (UTC), so a rebuild of one commit gives the
 * same bytes. Both fall back to "unknown" outside a git checkout.
 */
export function buildInfo(env: NodeJS.ProcessEnv = process.env): {
  sha: string;
  date: string;
} {
  const full = env.BUILD_SHA?.trim() || git(['rev-parse', 'HEAD']) || '';
  const sha = full ? full.slice(0, 7) : 'unknown';
  const date =
    env.BUILD_DATE?.trim() ||
    (full
      ? git([
          'show',
          '-s',
          '--format=%cd',
          '--date=format-local:%Y-%m-%d',
          full,
        ])
      : undefined) ||
    'unknown';
  return { sha, date };
}

/**
 * The sha256 recorded in the committed prediction-config manifest (config/prediction-config-v0.json, written from
 * code by `npm run config:write`). The build embeds it as `__PREDICTION_CONFIG_SHA__`; tools/check.sh and
 * scripts/check_bundle.mjs compare it with the hash the code gives and with the built page.
 */
export function predictionConfigSha(): string {
  const file = new URL('../config/prediction-config-v0.json', import.meta.url);
  return (JSON.parse(readFileSync(file, 'utf8')) as { sha256: string }).sha256;
}
