import type { RGB } from './color';
import { PRINT_TOLERANCE_DE } from './matchLevel';
import { percentDistance } from './onestep/seeMatch';

/** Whether the two percentages of a part of the colour `target` look different (design section 3). */
export const visiblyOff = (target: RGB, wish: number, reached: number) =>
  percentDistance(target, wish, reached) > PRINT_TOLERANCE_DE;
