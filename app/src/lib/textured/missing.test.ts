import { beforeAll, describe, expect, it } from 'vitest';
import { installNodeImageDecoder } from './nodeImage';
import { MissingFilesError, readTexturedFiles, type InputFile } from './read';
import { makeCubeGltf, makeCubeObj, makePng } from './testAssets';

beforeAll(() => installNodeImageDecoder());

const png = (rgb: [number, number, number]) => makePng(4, 4, () => rgb);
const enc = (s: string) => new TextEncoder().encode(s);
const [obj, mtl, tex] = makeCubeObj(png([255, 0, 0]));
const at = (name: string, f: InputFile) => ({ name, data: f.data });

describe('files a model lacks', () => {
  it('OBJ: the MTL first, then the images', async () => {
    expect((await readTexturedFiles([obj])).missing).toEqual(['mtl']);
    expect((await readTexturedFiles([obj, mtl])).missing).toEqual(['images']);
    const all = await readTexturedFiles([obj, mtl, tex]);
    expect(all.missing).toBeUndefined();
    expect(all.warnings).toEqual([]);
  });
  it('OBJ with vertex colours and no uv needs no MTL', async () => {
    const coloured = {
      name: 'c.obj',
      data: enc(
        'mtllib c.mtl\nusemtl m\nv 0 0 0 1 0 0\nv 1 0 0 0 1 0\nv 0 1 0 0 0 1\nf 1 2 3\n',
      ),
    };
    expect((await readTexturedFiles([coloured])).missing).toBeUndefined();
  });
  it('OBJ that uses no material needs no MTL', async () => {
    const plain = {
      name: 'p.obj',
      data: enc('mtllib p.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'),
    };
    expect((await readTexturedFiles([plain])).missing).toBeUndefined();
  });
  it('takes the texture beside the MTL among same-named ones', async () => {
    const colourOf = async (folder: string) => {
      const mesh = await readTexturedFiles([
        at(`${folder}/cube.obj`, obj),
        at(`${folder}/cube.mtl`, mtl),
        { name: 'red/tex.png', data: png([255, 0, 0]) },
        { name: 'blue/tex.png', data: png([0, 0, 255]) },
      ]);
      return mesh.materials[0].tex!.rgb[0];
    };
    expect(await colourOf('red')).toBe(0xff0000);
    expect(await colourOf('blue')).toBe(0x0000ff);
  });
  it('glTF: BIN stops the read, images do not', async () => {
    const [gltf, bin, image] = makeCubeGltf(png([0, 255, 0]), 'gltf').files;
    await expect(readTexturedFiles([gltf, image])).rejects.toMatchObject({
      missing: ['bin'],
    });
    await expect(readTexturedFiles([gltf])).rejects.toThrow(MissingFilesError);
    await expect(readTexturedFiles([gltf])).rejects.toMatchObject({
      missing: ['bin', 'images'],
    });
    const mesh = await readTexturedFiles([gltf, bin]);
    expect(mesh.missing).toEqual(['images']);
    expect(mesh.warnings).toEqual([]);
    expect(
      (await readTexturedFiles([gltf, bin, image])).missing,
    ).toBeUndefined();
  });
});
