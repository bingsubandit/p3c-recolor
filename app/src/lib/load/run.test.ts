// Reading in a worker gives exactly what reading on the page gives: models, mixes and exports.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { convertSource, loadSource } from '../textured';
import { recolour } from '../textured/bigModelsHelpers';
import { installNodeImageDecoder } from '../textured/nodeImage';
import { exportP3C } from '../threemf/export';
import { load } from '../threemf/load';
import type { LoadedModel } from '../types';
import { fakeWorkers } from './fakeWorkers';
import { readTextured, readThreemf, setLoadWorkers } from './run';

const APP = join(__dirname, '../../..');
const files = join(APP, 'tests/fixtures/files');
const examples = join(APP, 'public/examples');

const bytesOf = (path: string): ArrayBuffer =>
  new Uint8Array(readFileSync(path)).slice().buffer;

/** A model without its zip handle, and what the handle holds. */
async function shape({ raw, ...model }: LoadedModel) {
  const { zip, nSource } = raw as Awaited<ReturnType<typeof load>>['raw'] & {
    zip: import('jszip');
    nSource: number;
  };
  const entries: [string, string | undefined][] = [];
  for (const [name, f] of Object.entries(zip.files))
    entries.push([name, f.dir ? undefined : await f.async('base64')]);
  return { model, nSource, entries };
}

const fake = fakeWorkers();
beforeAll(() => installNodeImageDecoder());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fake.hold(false);
});
afterAll(() => setLoadWorkers(null));

const threemfs = [files, examples].flatMap((dir) =>
  readdirSync(dir)
    .filter((f) => f.endsWith('.3mf'))
    .map((f) => join(dir, f)),
);

describe('a 3MF read in a worker', () => {
  it.each(threemfs)(
    '%s is the model read on the page, and exports the same bytes',
    async (path) => {
      setLoadWorkers(fake.workers);
      const before = fake.all.length;
      const there = await readThreemf(bytesOf(path));
      expect(fake.all.length).toBe(before + 1);
      expect(fake.all[before].terminated).toBe(true);
      const here = await load(bytesOf(path));
      expect(await shape(there)).toStrictEqual(await shape(here));
      const mixes = recolour(here);
      expect(recolour(there)).toStrictEqual(mixes);
      vi.useFakeTimers({ toFake: ['Date'] });
      expect(await exportP3C(there, mixes)).toStrictEqual(
        await exportP3C(here, mixes),
      );
    },
  );

  it('rejects a broken file with the message of reading it on the page', async () => {
    setLoadWorkers(fake.workers);
    const broken = () => new TextEncoder().encode('not a zip').buffer;
    const message = await load(broken()).then(
      () => '',
      (e: Error) => e.message,
    );
    expect(message).not.toBe('');
    await expect(readThreemf(broken())).rejects.toThrow(message);
  });

  it('ends its worker when cancelled', async () => {
    setLoadWorkers(fake.workers);
    fake.hold(true);
    const ac = new AbortController();
    const read = readThreemf(
      bytesOf(join(files, 'painted_cube.3mf')),
      ac.signal,
    );
    ac.abort();
    await expect(read).rejects.toMatchObject({ name: 'AbortError' });
    expect(fake.all.at(-1)!.terminated).toBe(true);
  });
});

const textured: [string, string[]][] = [
  ['glb', ['textured_cube.glb']],
  [
    'gltf',
    ['cube.gltf', 'cube.bin', 'tex one.png'].map(
      (f) => `textured_cube_gltf/${f}`,
    ),
  ],
  [
    'obj',
    ['cube.obj', 'cube.mtl', 'tex.png'].map((f) => `textured_cube_obj/${f}`),
  ],
  ['fbx', ['textured_cube_fbx/cube.fbx']],
  ['ply', ['sphere_vertex_colors.ply']],
  ['example', [join(examples, 'beach-ball.glb')]],
];
const inputs = (names: string[]) =>
  names.map((n) => ({
    name: n.split('/').pop()!,
    data: new Uint8Array(bytesOf(n.startsWith('/') ? n : join(files, n))),
  }));
const params = { sizeMm: 80, paletteSize: 8 };

describe('a textured model read and converted in a worker', () => {
  it.each(textured)(
    '%s is what reading and converting on the page gives',
    async (_, names) => {
      setLoadWorkers(fake.workers);
      vi.stubGlobal('OffscreenCanvas', class {});
      const before = fake.all.length;
      const there = await readTextured(
        inputs(names),
        params,
        'baseline',
        new AbortController().signal,
      );
      expect(fake.all.length).toBe(before + 1);
      const src = await loadSource(inputs(names));
      const here = convertSource(src, params, { mappingMode: 'baseline' });
      expect(there.src).toStrictEqual(src);
      expect(there.converted.model).toStrictEqual(here.model);
    },
  );

  it.each(['glb', 'obj', 'ply', 'fbx'])(
    'says a broken %s could not be read',
    async (ext) => {
      setLoadWorkers(fake.workers);
      vi.stubGlobal('OffscreenCanvas', class {});
      const bad = () => [
        { name: `bad.${ext}`, data: new TextEncoder().encode('nonsense') },
      ];
      const message = await loadSource(bad()).then(
        () => '',
        (e: Error) => e.message,
      );
      await expect(
        readTextured(bad(), params, 'baseline', new AbortController().signal),
      ).rejects.toMatchObject({ stage: 'read', message });
    },
  );
});
