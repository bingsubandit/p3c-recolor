import { describe, expect, it } from 'vitest';
import { planCard } from '../calibration/card';
import { cardHomography, project } from '../calibration/cardMeasure';
import { renderCardPhoto } from '../../../tests/helpers/cardPhoto';
import { decodePng, registryText } from '../../../tests/helpers/cloth1';
import { intakePhoto, type Decoder } from './intake';
import { sha256Hex } from './registrationCache';
import { loadRegistry } from './registry';
import { buildTargetsV2 } from './targetsV2';

const plan = planCard();
const piece = loadRegistry(registryText()).pieces.find(
  (p) => p.pieceId === 'card-2026-12-13',
)!;
const photo = renderCardPhoto(plan);
const H = cardHomography(plan.width, plan.height, photo.corners)!;

/** The rendered card with its white strips over-exposed: no white reference can be read. */
const blownWhite: Decoder = (bytes) => {
  const d = decodePng(bytes);
  const data = Uint8Array.from(d.image.data as ArrayLike<number>);
  for (const s of plan.strips.filter((s) => s.kind !== 'black'))
    for (let u = s.u0 - 0.3; u <= s.u1 + 0.3; u += 0.05)
      for (let v = -0.3; v <= plan.height + 0.3; v += 0.05) {
        const p = project(H, u, v);
        const i = 4 * (Math.round(p.y) * d.image.width + Math.round(p.x));
        data.fill(255, i, i + 3);
      }
  return { ...d, image: { ...d.image, data } };
};

describe('a photo without a usable white reference', () => {
  const read = (name: string, decode: Decoder) =>
    intakePhoto(
      piece,
      { name, storedSha256: sha256Hex(new Uint8Array(photo.png)) },
      new Uint8Array(photo.png),
      { plan, decode },
    );

  it('is listed as refused with its reason, and the other photos still give the targets', () => {
    const bad = read('A_1.dng', blownWhite);
    expect(bad.status).toBe('refused');
    expect(bad.reasons.join(' ')).toMatch(/no usable white reference/);
    expect(bad.cells).toEqual([]);
    const good = read('A_2.dng', decodePng);
    expect(good.status).toBe('accepted');
    const built = buildTargetsV2(piece, [bad, good]);
    expect(built.targets.regions.every((r) => r.combined)).toBe(true);
  }, 300_000);
});
