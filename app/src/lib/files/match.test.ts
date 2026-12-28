import { describe, expect, it } from 'vitest';
import { fileFinder } from './match';
import { leaf } from './names';

const files = (...names: string[]) => names.map((name) => ({ name }));
const found = (names: string[], ref: string, from?: string) =>
  fileFinder(files(...names))(ref, from)?.name;

describe('fileFinder', () => {
  const two = ['a/model.obj', 'a/tex.png', 'b/model.obj', 'b/tex.png'];

  it('takes the file beside the referring one among same-named ones', () => {
    expect(found(two, 'tex.png', 'a/model.obj')).toBe('a/tex.png');
    expect(found(two, 'tex.png', 'b/model.obj')).toBe('b/tex.png');
  });
  it('follows the relative path, also upwards', () => {
    const set = ['m/obj/a.obj', 'm/dark/t.png', 'm/light/t.png'];
    expect(found(set, '../light/t.png', 'm/obj/a.obj')).toBe('m/light/t.png');
    expect(found(set, 'dark/t.png', 'm/x.mtl')).toBe('m/dark/t.png');
  });
  it('reads Windows paths, percent encoding, spaces and any case', () => {
    const set = ['Model/Textures/Tex One.PNG', 'Model/other/tex one.png'];
    for (const ref of [
      'textures\\tex one.png',
      'C:\\Users\\me\\Textures\\tex one.png',
      'Textures/Tex%20One.png',
      '.\\TEXTURES\\TEX ONE.PNG',
    ])
      expect(found(set, ref, 'Model/m.obj')).toBe('Model/Textures/Tex One.PNG');
  });
  it('falls back to the name, and keeps a lone percent sign', () => {
    expect(found(['100%.png'], '/abs/elsewhere/100%.png')).toBe('100%.png');
    expect(found(['a.png'], 'b.png')).toBeUndefined();
  });
  it('gives the last part of a path', () => {
    expect(leaf('a\\b/c.obj')).toBe('c.obj');
  });
});
