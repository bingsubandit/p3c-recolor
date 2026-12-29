import { describe, expect, it } from 'vitest';
import { BLANK_HEX, spoolOptics } from './spoolTint';
import { CLEAR_MUS } from './transparent';

const Y = [0.2126, 0.7152, 0.0722];
const extinction = (mut: ArrayLike<number>) =>
  Y.reduce((s, w, c) => s + w * mut[c], 0);
const absorption = (f: Parameters<typeof spoolOptics>[0]) => {
  const o = spoolOptics(f);
  return [0, 1, 2].map((c) => o.mut[c] * (1 - o.alb[c]));
};

describe('spoolOptics', () => {
  it('reads the colour against the blank: colourless absorbs nothing, a pale blue takes red most', () => {
    for (const hex of [BLANK_HEX, '#ffffff', undefined])
      for (const a of absorption({ hex })) expect(a).toBeCloseTo(0, 12);
    const [r, g, b] = absorption({ hex: '#b8cde9' });
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
    // no switch: a slightly darker grey absorbs slightly more
    expect(absorption({ hex: '#c0c0c0' })[0]).toBeGreaterThan(
      absorption({ hex: '#d0d0d0' })[0],
    );
  });

  it('a dark grey without a TD is smoke, and a floor bounds a channel of zero', () => {
    const smoke = absorption({ hex: '#232323' });
    expect(smoke[1]).toBeGreaterThan(0.5);
    for (const a of absorption({ hex: '#000000' }))
      expect(a).toBeCloseTo(-Math.log(0.01) / 5, 6);
  });

  it('a TD is the luminance-weighted extinction, the rest of it scattering', () => {
    const red = spoolOptics({ hex: '#b54230', td: 6 });
    expect(extinction(red.mut)).toBeCloseTo(14 / 6, 9);
    expect(red.alb[0]).toBeGreaterThan(red.alb[1]);
    // the picture is darker than the TD allows: its grey gives way, the hue stays
    const smoke = spoolOptics({ hex: '#000000', td: 40 });
    expect(extinction(smoke.mut)).toBeCloseTo(14 / 40, 9);
  });

  it('TD 100 leaves no grey absorption and keeps the hue', () => {
    for (const a of absorption({ hex: '#c0c1b7', td: 100 }).slice(0, 2))
      expect(a).toBeLessThan(0.02);
    const blue = spoolOptics({ hex: '#0066d9', td: 100 });
    expect(blue.mut[0]).toBeGreaterThan(blue.mut[2] + 0.5);
    expect(blue.mut[2]).toBeCloseTo(CLEAR_MUS, 9);
  });

  it('a stated attenuation length is taken as it is', () => {
    expect(spoolOptics({ hex: '#909090', td: 40, attenuationMm: 5 })).toEqual(
      spoolOptics({ hex: '#909090' }),
    );
  });
});
