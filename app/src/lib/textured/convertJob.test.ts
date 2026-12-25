// The worker's conversion (convertJob.ts) against the main-thread one. The job is copied the way postMessage
// copies it, so nothing but its data reaches the conversion.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { convertJob, runConvertJob } from './convertJob';
import { bedCenter, convertSource, loadSource } from './index';
import { installNodeImageDecoder } from './nodeImage';

const FIX = fileURLToPath(
  new URL('../../../tests/fixtures/files/', import.meta.url),
);
const file = (n: string) => ({
  name: n,
  data: new Uint8Array(readFileSync(join(FIX, n))),
});

beforeAll(() => installNodeImageDecoder());

describe('conversion as a worker job', () => {
  const params = { sizeMm: 60, paletteSize: 4 };
  it.each([
    ['cube_vertex_colors.ply', 'baseline'],
    ['cube_vertex_colors.ply', 'none'],
    ['textured_cube.glb', 'baseline'],
  ] as const)(
    '%s (%s): the same model and figures as on the main thread',
    async (name, mode) => {
      const src = await loadSource([file(name)]);
      const main = convertSource(src, params, { mappingMode: mode });
      const job = structuredClone(convertJob(src, params, mode, bedCenter()));
      const out = structuredClone(runConvertJob(job));
      expect(out.model).toEqual(main.model);
      expect({ ...out.stats, ms: 0 }).toEqual({ ...main.stats, ms: 0 });
    },
    120_000,
  );
  it('takes the printable colours from the job, not from this thread', async () => {
    const src = await loadSource([file('cube_vertex_colors.ply')]);
    const job = convertJob(src, params, 'baseline', bedCenter());
    const few = { ...job, candidates: job.candidates.slice(0, 3) };
    expect(runConvertJob(few).model.sourcePalette).not.toEqual(
      runConvertJob(job).model.sourcePalette,
    );
  }, 120_000);
});
