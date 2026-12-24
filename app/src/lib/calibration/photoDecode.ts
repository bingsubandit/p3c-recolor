// Photo pixel decoding: carry the colour space of the decoded pixels and convert to linear sRGB in
// float. Display P3 shares the sRGB transfer curve; only the primaries differ (matrix below). Values
// outside the sRGB gamut come out below 0 or above 1 and are NOT clamped here.
import { srgbToLinear, type RGB } from '../color';

export type PhotoColorSpace = 'srgb' | 'display-p3';

/** Linear Display P3 to linear sRGB (D65, both). */
export const P3_TO_SRGB: readonly [RGB, RGB, RGB] = [
  [1.2249401762805598, -0.2249401762805598, 0],
  [-0.042056954700447, 1.042056954700447, 0],
  [-0.019637554594589, -0.078636045486689, 1.098273600081278],
];

/** 8-bit encoded channels (0..255) in `space` to linear sRGB, unclamped. sRGB is a pure passthrough. */
export function encodedToLinearSrgb(
  r: number,
  g: number,
  b: number,
  space: PhotoColorSpace = 'srgb',
): RGB {
  const l: RGB = [
    srgbToLinear(r / 255),
    srgbToLinear(g / 255),
    srgbToLinear(b / 255),
  ];
  if (space === 'srgb') return l;
  return P3_TO_SRGB.map((m) => m[0] * l[0] + m[1] * l[1] + m[2] * l[2]) as RGB;
}

/** True when this browser can hand out a Display P3 canvas (feature-detected, never assumed). */
export function supportsDisplayP3Canvas(): boolean {
  try {
    const ctx = document
      .createElement('canvas')
      .getContext('2d', { colorSpace: 'display-p3' });
    return ctx?.getContextAttributes?.().colorSpace === 'display-p3';
  } catch {
    return false;
  }
}
