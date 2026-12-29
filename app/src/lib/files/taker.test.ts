import { describe, expect, it } from 'vitest';
import { takerOf, type Lacking } from './taker';

const files = (...names: string[]) => names.map((name) => ({ name }));
const lacking = (
  id: number,
  missing: Lacking['missing'],
  ...wants: string[]
): Lacking => ({ id, missing, wants, model: `${id}.obj` });

describe('takerOf', () => {
  const one = [lacking(1, ['mtl'], 'a.mtl')];

  it('gives the one open model any file of a kind it lacks, as the button does', () => {
    expect(takerOf(one, files('other.mtl'), [])).toBe(1);
    expect(takerOf(one, files('a.mtl', 't.png'), [])).toBe(1);
  });
  it('takes nothing of a kind that is not lacked, or along with a model', () => {
    expect(takerOf(one, files('t.png'), [])).toBeUndefined();
    expect(takerOf([lacking(1, [])], files('a.mtl'), [])).toBeUndefined();
    expect(takerOf(one, files('a.mtl', 'b.obj'), [])).toBeUndefined();
    expect(takerOf(one, files('notes.txt'), [])).toBeUndefined();
  });
  it('among several asks for a file the model refers to, the picked one first', () => {
    const two = [
      lacking(1, ['images'], 'tex\\A.png'),
      lacking(2, ['images'], 'b.png'),
      lacking(3, ['images'], 'b.png'),
    ];
    expect(takerOf(two, files('a.png'), [])).toBe(1);
    expect(takerOf(two, files('b.png'), [])).toBe(2);
    expect(takerOf(two, files('b.png'), [], 3)).toBe(3);
    expect(takerOf(two, files('c.png'), [])).toBeUndefined();
  });
  it('gives a BIN to the model that failed to open for want of it', () => {
    expect(takerOf([], files('cube.bin'), ['bin'])).toBe('pending');
    expect(takerOf([], files('t.png'), ['bin'])).toBeUndefined();
  });
});
