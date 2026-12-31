import { expect, it } from 'vitest';
import { loupePos } from './Loupe';

it('a touch loupe sits above the finger, centred and kept on the screen', () => {
  expect(loupePos(100, 400, true, 200, 1000, 800)).toEqual({
    left: 4,
    top: 172,
  });
});

it('near the top edge the touch loupe goes beside the finger', () => {
  expect(loupePos(500, 50, true, 200, 1000, 800).left).toBe(540);
});

it('a mouse loupe is down-right of the pointer and flips at the edges', () => {
  expect(loupePos(100, 100, false, 160, 1000, 800)).toEqual({
    left: 128,
    top: 128,
  });
  expect(loupePos(980, 780, false, 160, 1000, 800)).toEqual({
    left: 792,
    top: 592,
  });
});
