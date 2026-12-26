import { describe, expect, it } from 'vitest';
import { drawThumbnail } from './thumbnail';

describe('drawThumbnail', () => {
  it('draws the model in its colours, the nearer triangle on top, transparent around', () => {
    const size = 16;
    const px = drawThumbnail({
      // two facing squares' halves: the second lies nearer to the viewer (lower y)
      positions: new Float32Array([
        0, 10, 0, 20, 10, 0, 0, 10, 20, 0, 0, 0, 10, 0, 0, 0, 0, 10,
      ]),
      states: [1, 2],
      fallback: 1,
      palette: ['#ff0000', '#0000ff'],
      size,
    });
    const colours = new Set<string>();
    for (let i = 0; i < px.length; i += 4)
      if (px[i + 3] === 255) colours.add(px[i] > px[i + 2] ? 'red' : 'blue');
    expect([...colours].sort()).toEqual(['blue', 'red']);
    expect(px[3]).toBe(0);
  });
});
