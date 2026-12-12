// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StepExample } from '../../src/components/StepExample';
import { drawSolids } from '../../src/lib/devScene';
import { devSteps } from '../../src/lib/devSteps';
import { devPlate } from '../../src/lib/devTasks';
import './setup';

describe('StepExample', () => {
  it('draws every point at the marker corner, the current one large, with a close-up', () => {
    const plate = devPlate({ plate: 'A' });
    const slot = plate.slots.find((s) => s.key === 'A_F')!;
    const ex = devSteps('A', plate, slot, 'normal')!;
    const worlds = [...plate.targets(slot)!, ...plate.checks(slot)];
    const { container, getByTestId } = render(
      <StepExample
        ex={ex}
        worlds={worlds}
        placed={worlds.map(() => false)}
        cur={4}
      />,
    );
    const overview = container.querySelector('svg')!;
    expect(overview.querySelectorAll('[data-corner]')).toHaveLength(8);
    expect(overview.querySelectorAll('[data-current]')).toHaveLength(1);
    const dr = drawSolids(ex.solids, ex.view, 320);
    const cur = overview.querySelector('[data-current] circle:nth-of-type(2)')!;
    const p = dr.project(worlds[4]);
    expect(Number(cur.getAttribute('cx'))).toBeCloseTo(p.x, 6);
    expect(Number(cur.getAttribute('cy'))).toBeCloseTo(p.y, 6);
    // the part the point is on is outlined, and the close-up is there
    expect(overview.querySelector('[data-on]')).toBeTruthy();
    expect(getByTestId('step-closeup')).toBeTruthy();
  });
});
