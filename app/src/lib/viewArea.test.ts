import { describe, expect, it } from 'vitest';
import { coveredArea } from './viewArea';

const box = (left: number, top: number, right: number, bottom: number) => ({
  left,
  top,
  right,
  bottom,
  width: right - left,
});

describe('coveredArea', () => {
  const view = box(0, 50, 400, 450);

  it('is the strip from the rail to the right edge and from the bar down', () => {
    expect(
      coveredArea(view, box(340, 60, 390, 300), box(50, 400, 300, 440)),
    ).toEqual({ right: 60, bottom: 50 });
  });

  it('takes the strip under a head over the top', () => {
    expect(
      coveredArea(view, undefined, undefined, box(0, 50, 400, 110)),
    ).toEqual({ right: 0, bottom: 0, top: 60 });
  });

  it('is nothing without them, with hidden ones or with ones outside', () => {
    expect(coveredArea(view)).toEqual({ right: 0, bottom: 0 });
    expect(coveredArea(view, box(0, 0, 0, 0), box(0, 0, 0, 0))).toEqual({
      right: 0,
      bottom: 0,
    });
    expect(
      coveredArea(view, box(500, 60, 550, 300), box(0, 460, 300, 500)),
    ).toEqual({ right: 0, bottom: 0 });
  });
});
