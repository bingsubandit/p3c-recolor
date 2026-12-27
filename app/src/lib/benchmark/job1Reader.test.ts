// Amendment 8: job 1 does not read a patch whose own black strip is too bright as a whole (the app's rule).
import { describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { glareOnStrip, paint } from '../../../tests/helpers/damagedCard';
import { renderCardPhoto } from '../../../tests/helpers/cardPhoto';
import { planCard } from '../calibration/card';
import { measureCard } from '../calibration/cardMeasure';
import { BESIDE_BRIGHT_TEXT } from '../calibration/ownBlack';
import { blackStripPercent, job1Measure } from './job1Reader';

const plan = planCard();
const half = plan.height / 2;

/** A card photo whose black strip 0 is lit over its upper half. */
function shot() {
  const { png, corners } = renderCardPhoto(plan);
  const image = PNG.sync.read(png);
  paint(
    image,
    plan,
    corners,
    glareOnStrip(0, () => 0.3, 0, half),
  );
  return {
    image: { width: image.width, height: image.height, data: image.data },
    corners,
  };
}

describe('the job-1 reader', () => {
  it('leaves out the patches beside a strip that is too bright as a whole, and only those', () => {
    const photo = shot();
    const alone = measureCard(photo, plan);
    const job1 = job1Measure(measureCard)(photo, plan);
    const lost = [...job1.unreadable.keys()].filter(
      (i) => !alone.unreadable.has(i),
    );
    expect(lost.length).toBeGreaterThan(0);
    for (const i of lost) {
      expect(plan.nubs[i].col).toBe(0);
      expect(job1.unreadable.get(i)).toBe(BESIDE_BRIGHT_TEXT);
    }
    expect(job1.nubs).toEqual(
      alone.nubs.filter((n) => !lost.includes(n.index)),
    );
  });

  it('gives each black strip as a percentage of the white', () => {
    const percent = blackStripPercent(shot(), plan);
    expect(percent).toHaveLength(5);
    expect(percent[0]).toBeGreaterThan(percent[1]);
    for (const v of percent.slice(1)) expect(v).toBeLessThan(10);
  });
});
