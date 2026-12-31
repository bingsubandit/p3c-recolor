import { beforeAll, describe, expect, it } from 'vitest';
import { installNodeImageDecoder } from '../textured/nodeImage';
import { makeCubeObj, makePng } from '../textured/testAssets';
import { modelsIn, readModel } from './read';

beforeAll(() => installNodeImageDecoder());

const cube = (rgb: [number, number, number]) =>
  makeCubeObj(makePng(4, 4, () => rgb));
const [obj, mtl, tex] = cube([255, 0, 0]);
const [, , blue] = cube([0, 0, 255]);
const file = (name: string, data: Uint8Array) =>
  new File([data as Uint8Array<ArrayBuffer>], name);
const renamedObj = (mtllib: string) =>
  new TextEncoder().encode(
    new TextDecoder().decode(obj.data).replace(/mtllib .*/, `mtllib ${mtllib}`),
  );

async function readAll(files: File[]) {
  return Promise.all(
    modelsIn(files).map((m) =>
      readModel(m, { mode: 'baseline', signal: new AbortController().signal }),
    ),
  );
}
const stored = (r: Awaited<ReturnType<typeof readAll>>[number]) =>
  r.ref.files!.map((f) => f.name).sort();
const colourOf = (r: Awaited<ReturnType<typeof readAll>>[number]) =>
  r.ref.source!.materials[0].tex?.rgb[0];
const missing = (r: Awaited<ReturnType<typeof readAll>>[number]) =>
  r.ref.source!.missing;

describe('the files a model keeps', () => {
  it('only those it uses, and they read the same again', async () => {
    const [a, b] = await readAll([
      file('a/cube.obj', obj.data),
      file('a/cube.mtl', mtl.data),
      file('a/tex.png', tex.data),
      file('b/cube.obj', obj.data),
      file('b/cube.mtl', mtl.data),
      file('b/tex.png', blue.data),
      file('b/unused.png', blue.data),
    ]);
    expect(stored(a)).toEqual(['a/cube.mtl', 'a/cube.obj', 'a/tex.png']);
    expect(stored(b)).toEqual(['b/cube.mtl', 'b/cube.obj', 'b/tex.png']);
    const [again] = await readAll(
      b.ref.files!.map((f) => new File([f.data], f.name)),
    );
    expect(colourOf(again)).toBe(0x0000ff);
    expect(missing(again)).toBeUndefined();
  });
});

describe('a model that lacks a file among several', () => {
  it('does not take the texture of another folder', async () => {
    const [, b] = await readAll([
      file('a/cube.obj', obj.data),
      file('a/cube.mtl', mtl.data),
      file('a/tex.png', tex.data),
      file('b/cube.obj', obj.data),
      file('b/cube.mtl', mtl.data),
    ]);
    expect(missing(b)).toEqual(['images']);
  });
  it('does not take the MTL of another folder', async () => {
    const [, b] = await readAll([
      file('a/cube.obj', obj.data),
      file('a/cube.mtl', mtl.data),
      file('a/tex.png', tex.data),
      file('b/cube.obj', obj.data),
    ]);
    expect(missing(b)).toEqual(['mtl']);
    // and keeps none of the other's, so a reload asks too
    expect(stored(b)).toEqual(['b/cube.obj']);
  });
  it('does not take the MTL named like, or shared with, another beside it', async () => {
    for (const name of ['one.mtl', 'other.mtl']) {
      const [one, two] = await readAll([
        file('one.obj', renamedObj(name)),
        file(name, mtl.data),
        file('tex.png', tex.data),
        file('two.obj', renamedObj('two.mtl')),
      ]);
      expect(missing(one)).toBeUndefined();
      expect(missing(two)).toEqual(['mtl']);
      expect(stored(two)).not.toContain(name);
    }
  });
  it('takes what is shared, or in its own folder under another name', async () => {
    const [a, b] = await readAll([
      file('a/cube.obj', obj.data),
      file('a/renamed.mtl', mtl.data),
      file('b/cube.obj', obj.data),
      file('b/cube.mtl', mtl.data),
      file('textures/tex.png', tex.data),
    ]);
    expect([missing(a), missing(b)]).toEqual([undefined, undefined]);
    expect([colourOf(a), colourOf(b)]).toEqual([0xff0000, 0xff0000]);
  });
  it('alone takes files from odd folders, as before', async () => {
    const [only] = await readAll([
      file('source/cube.obj', obj.data),
      file('other/x.mtl', mtl.data),
      file('elsewhere/tex.png', tex.data),
    ]);
    expect(missing(only)).toBeUndefined();
  });
});
