// Big-model regression: a model of over 1.1M triangles must go through load -> recolour (palette
// solve) -> export for every input format without a stack overflow ("Maximum call stack size
// exceeded" came from spreading a multi-million-line array into push()). Slow tier
// (`npm run test:slow`, its own CI job): the four cases take about 60 s. The 250k-element
// buildTexturedPackage tests and the small synthetic exports stay in bigModels.test.ts (unit tier).
import { beforeAll, describe, it } from 'vitest';
import { load } from '../threemf/load';
import { convertSource, loadSource } from './index';
import { installNodeImageDecoder } from './nodeImage';
import { BIG, FORMATS, makeObj, pipeline, time } from './bigModelsHelpers';

beforeAll(() => installNodeImageDecoder());

describe('big models: load -> recolour -> export', () => {
  for (const [label, name, make] of FORMATS)
    it(`${label}, over 1.1M triangles`, async () => {
      const data = make(BIG.W, BIG.H);
      const src = await time(`${label} load`, () =>
        loadSource([{ name, data }]),
      );
      const { model } = await time(`${label} convert`, () =>
        convertSource(src, { sizeMm: 80, paletteSize: 8 }),
      );
      await pipeline(label, model, 1_100_000);
    }, 300_000);

  it('painted 3mf, over 1.1M triangles', async () => {
    const src = await loadSource([
      { name: 'big.obj', data: makeObj(BIG.W, BIG.H) },
    ]);
    const { model } = convertSource(src, { sizeMm: 80, paletteSize: 8 });
    const first = await pipeline('3mf source', model, 1_100_000);
    const re = await time('3mf load', () => load(first));
    await pipeline('painted 3mf', re, 1_100_000);
  }, 300_000);
});
