// Synthetic photos only: a card photographed from the back, mirrored, reads the cells its front reads.
import '../helpers/oldTable';
import { expect, it } from 'vitest';
import { mirrorBack, sessionDecoder } from '../../sims/lib/mirrorBack';
import { captureCard } from '../../src/lib/benchmark/evalSet';
import { planCard, type CardPlan } from '../../src/lib/calibration/card';
import { calibrationInputs } from '../../src/lib/calibration/inputs';
import { currentModel } from '../../src/lib/calibration/store';
import { BUILTIN_SET } from '../../src/lib/filaments';
import { renderCardPhoto } from '../helpers/cardPhoto';
import { decodePng } from '../helpers/platePhoto';
import { installMemStorage } from '../helpers/memStorage';

installMemStorage();

/** the card as its back shows it: every cell at the mirrored column */
function backOf(plan: CardPlan): CardPlan {
  const p = structuredClone(plan);
  p.nubs.slice(0, p.cells).forEach((n) => {
    n.hex = plan.nubs
      .slice(0, plan.cells)
      .find((m) => m.row === n.row && m.col === plan.cols - 1 - n.col)!.hex;
  });
  return p;
}

it('reads a mirrored back as the front, and leaves an unmarked set unchanged', () => {
  const plan = planCard();
  const bases = calibrationInputs(currentModel(), BUILTIN_SET).bases;
  const photo = (p: CardPlan) => [
    {
      name: 'x.png',
      bytes: new Uint8Array(renderCardPhoto(p, { gradientX: 0 }).png),
    },
  ];
  const front = captureCard('f', plan, photo(plan), bases, decodePng);
  const back = captureCard(
    'b',
    plan,
    photo(backOf(plan)),
    bases,
    mirrorBack(decodePng),
  );
  expect(back.accepted).toEqual(front.accepted);
  back.readings.forEach((r, i) => {
    expect(r.index).toBe(front.readings[i].index);
    r.rel.forEach((v, c) =>
      expect(Math.abs(v - front.readings[i].rel[c])).toBeLessThan(0.02),
    );
  });
  expect(() =>
    captureCard('u', plan, photo(backOf(plan)), bases, decodePng),
  ).toThrow('the back of the card');

  expect(sessionDecoder({}, decodePng)).toBe(decodePng);
  expect(sessionDecoder({})).toBeUndefined();
});
