/**
 * Colour-true lighting for the 3D viewer, one rig for every display mode.
 *
 * Derivation. three.js (r155+, physical units) shades a Lambertian surface as
 *   L = colour / PI * (PI * a  +  PI * k * max(0, cos t))  =  colour * (a + k * max(0, cos t)),
 * where `a` and `k` are the intensities of an AmbientLight and of a DirectionalLight in units of PI: a light
 * of intensity I gives irradiance I (ambient) or I * cos t (directional), and the Lambert BRDF is colour / PI,
 * so the PI cancels when I = PI * fraction. A face looking at the camera (t = 0) shows colour * (a + k), so
 * a + k = 1 makes it show exactly its own colour (the swatch). The key light is attached to the camera
 * (a headlight): the viewing direction is the light direction, and t is the angle between face and view.
 *
 * Split. Faces keep brightness a + (1 - a) cos t. The slicer convention treats faces steeper than 30 degrees
 * as walls, so a roof or wall face is seen at up to 60 degrees from the view direction; a = 1/2 keeps
 * 0.5 + 0.5 cos 60 = 75 % there and never goes below 50 % at grazing angles (the ambient share), so shape reads
 * (50 % spread between facing and grazing) with no face darker than half its colour and no black spots.
 * There is no tone mapping (NoToneMapping): the output stays linear until the sRGB encoding, so colours are
 * not compressed, and nothing here exceeds 1 (a + k cos t <= 1), so nothing clips either.
 */
export const AMBIENT_SHARE = 0.5;

export interface LightIntensities {
  /** AmbientLight intensity (three.js physical units) */
  ambient: number;
  /** headlight DirectionalLight intensity */
  key: number;
}

export function lightIntensities(
  ambientShare = AMBIENT_SHARE,
): LightIntensities {
  return {
    ambient: Math.PI * ambientShare,
    key: Math.PI * (1 - ambientShare),
  };
}

/** Brightness factor of a Lambertian face at angle `cosT` (cosine) to the view direction. */
export function shade(cosT: number, ambientShare = AMBIENT_SHARE): number {
  const { ambient, key } = lightIntensities(ambientShare);
  return (ambient + key * Math.max(0, cosT)) / Math.PI;
}

// ---------------------------------------------------------------------------------------------------------------
// Presets. Colour-true is the rig above. The others are the usual lighting set-ups of product photography, each a
// short list of stated numbers. They are lighting only: no colour grading (every light is white), no tone mapping,
// and the exposure is fixed by the same rule for all of them: the brightest a Lambertian face can get is exactly
// its own colour (peak shade 1, the white point of Colour-true), so nothing clips and none is dimmer in overall
// level by choice. Light directions follow the camera's side view (azimuth) so the light stays where it is
// relative to the screen while the model turns, and stay above the bed plane in elevation.
// ---------------------------------------------------------------------------------------------------------------

export type LightId =
  'colour-true' | 'studio' | 'window' | 'overhead' | 'backlit';

/** One white directional light; shares are relative (the preset is normalised, see `lightSetup`). */
export interface KeyLight {
  /** degrees around the vertical axis from the camera's side: 0 from the camera, + to the viewer's right */
  az: number;
  /** degrees above the bed plane (90 straight up) */
  el: number;
  /** relative strength */
  k: number;
}

export interface LightPreset {
  id: LightId;
  label: string;
  /** one line: why these numbers */
  rationale: string;
  /** hemisphere fill, relative strength of the sky (up) and of the ground (down) side */
  sky: number;
  ground: number;
  /** directional lights; the first is the key (the direction control moves it and carries the others along) */
  lights: KeyLight[];
  /** key attached to the camera (a headlight): Colour-true only */
  headlight?: boolean;
  /** viewer background, sRGB hex number */
  background: number;
}

export const LIGHT_PRESETS: readonly LightPreset[] = [
  {
    id: 'colour-true',
    label: 'Colour-true',
    rationale:
      'Ambient 1/2 and a headlight 1/2: a face toward the camera shows exactly its predicted colour.',
    sky: AMBIENT_SHARE,
    ground: AMBIENT_SHARE,
    lights: [{ az: 0, el: 0, k: 1 - AMBIENT_SHARE }],
    headlight: true,
    background: 0xdadada,
  },
  {
    id: 'studio',
    label: 'Studio',
    rationale:
      'Three-point: key 40 deg up and 35 deg left, fill 2.4 times weaker from the right, rim from behind, a little ambient.',
    sky: 0.2,
    ground: 0.2,
    lights: [
      { az: -35, el: 40, k: 0.6 },
      { az: 45, el: 15, k: 0.25 },
      { az: 180, el: 45, k: 0.3 },
    ],
    background: 0xdadada,
  },
  {
    id: 'window',
    label: 'Window',
    rationale:
      'One soft light 30 deg above the horizon from the left plus a sky fill; the floor bounces a third of the sky.',
    sky: 0.35,
    ground: 0.12,
    lights: [{ az: -60, el: 30, k: 0.55 }],
    background: 0xdadada,
  },
  {
    id: 'overhead',
    label: 'Overhead',
    rationale:
      'A ceiling lamp straight above with a weak sky fill and almost no bounce: top faces bright, walls dim.',
    sky: 0.25,
    ground: 0.05,
    lights: [{ az: 0, el: 90, k: 0.65 }],
    background: 0xdadada,
  },
  {
    id: 'backlit',
    label: 'Backlit',
    rationale:
      'A light panel behind the model (white background, key from behind and above): see-through material glows, opaque stays dark.',
    sky: 0.12,
    ground: 0.12,
    lights: [{ az: 180, el: 25, k: 0.8 }],
    background: 0xffffff,
  },
] as const;

export const DEFAULT_LIGHT: LightId = 'colour-true';

/**
 * Preset in effect before the user has picked one. Both views share one material (Lambert, vertex colours) and one
 * rig; the predicted view starts on Colour-true (a face toward the camera shows its predicted colour). The painted
 * view has no angle-dependent colour of its own, so under the headlight preset a flat-coloured part reads almost
 * flat; it starts on Studio (key, fill and rim from the side) so the shape reads. Once the user picks a preset it
 * applies to both views.
 */
export const defaultLightFor = (mode: 'painted' | 'predicted'): LightId =>
  mode === 'painted' ? 'studio' : DEFAULT_LIGHT;

export const presetOf = (id: LightId): LightPreset =>
  LIGHT_PRESETS.find((p) => p.id === id) ?? LIGHT_PRESETS[0];

/** Direction of the key light (the first one), degrees. */
export interface LightDir {
  az: number;
  el: number;
}

export const presetDir = (p: LightPreset): LightDir => ({
  az: p.lights[0].az,
  el: p.lights[0].el,
});

/** Lights of a preset in three.js units (PI times the normalised share), with the key moved to `dir` if given. */
export interface LightSetup {
  /** hemisphere light, intensities of the sky and ground colours */
  sky: number;
  ground: number;
  lights: { az: number; el: number; intensity: number }[];
}

/** Unit vector, bed Z-up, from the model toward a light at (az, el) when the camera is at azimuth `camAz` (radians). */
export function lightVector(
  az: number,
  el: number,
  camAz = 0,
): [number, number, number] {
  const a = (az * Math.PI) / 180,
    e = (el * Math.PI) / 180;
  // horizontal unit vectors: toward the camera, and to the viewer's right (viewer looks along -toward)
  const tx = Math.cos(camAz),
    ty = Math.sin(camAz);
  const rx = -ty,
    ry = tx;
  const h = Math.cos(e);
  return [
    h * (Math.cos(a) * tx + Math.sin(a) * rx),
    h * (Math.cos(a) * ty + Math.sin(a) * ry),
    Math.sin(e),
  ];
}

/** Shade (radiance / colour) of a face with unit normal `n` under the preset, before normalisation, camera at azimuth 0. */
function rawShade(
  p: LightPreset,
  dir: LightDir | undefined,
  n: [number, number, number],
  camAz = 0,
): number {
  let s = hemi(p.sky, p.ground, n[2]);
  const d = dir ?? presetDir(p);
  const dAz = d.az - p.lights[0].az;
  p.lights.forEach((l, i) => {
    const v =
      i === 0
        ? lightVector(d.az, d.el, camAz)
        : lightVector(l.az + dAz, l.el, camAz);
    const c = n[0] * v[0] + n[1] * v[1] + n[2] * v[2];
    s += l.k * Math.max(0, c);
  });
  return s;
}

/** three.js hemisphere light: sky colour above, ground below, blended by the normal's vertical component. */
const hemi = (sky: number, ground: number, nz: number) =>
  ground + (sky - ground) * (0.5 + 0.5 * nz);

/**
 * The brightest shade any face can get under the preset (over all normals, camera at azimuth 0): a Fibonacci
 * sphere of 2000 normals, then the best one refined by pattern search on (polar, azimuth) angles until the step is
 * below 1e-9 rad, so the number is the maximum, not a grid estimate.
 */
export function peakShade(p: LightPreset, dir?: LightDir): number {
  if (p.headlight) return 1; // by construction: the headlight is the view direction
  const at = (th: number, ph: number) =>
    rawShade(p, dir, [
      Math.sin(th) * Math.cos(ph),
      Math.sin(th) * Math.sin(ph),
      Math.cos(th),
    ]);
  let best = -1,
    th = 0,
    ph = 0;
  const N = 2000;
  for (let i = 0; i < N; i++) {
    const z = 1 - (2 * (i + 0.5)) / N,
      t = i * Math.PI * (3 - Math.sqrt(5));
    const v = at(Math.acos(z), t);
    if (v > best) {
      best = v;
      th = Math.acos(z);
      ph = t;
    }
  }
  for (let step = 0.1; step > 1e-9;) {
    let moved = false;
    for (const [a, b] of [
      [step, 0],
      [-step, 0],
      [0, step],
      [0, -step],
    ]) {
      const v = at(th + a, ph + b);
      if (v > best) {
        best = v;
        th += a;
        ph += b;
        moved = true;
      }
    }
    if (!moved) step /= 2;
  }
  return best;
}

/**
 * Normalised lights for a preset: every share divided by the preset's peak shade (the exposure rule above), times
 * PI for three.js. Colour-true comes out as `lightIntensities()`.
 */
export function lightSetup(p: LightPreset, dir?: LightDir): LightSetup {
  const peak = p.headlight ? 1 : peakShade(p, dir) || 1;
  const f = Math.PI / peak;
  const d = dir ?? presetDir(p);
  const dAz = d.az - p.lights[0].az;
  return {
    sky: p.sky * f,
    ground: p.ground * f,
    lights: p.lights.map((l, i) => ({
      az: i === 0 ? d.az : l.az + dAz,
      el: i === 0 ? d.el : l.el,
      intensity: l.k * f,
    })),
  };
}

/** Shade of a face with unit normal `n` (Z-up) under the normalised preset, camera at azimuth `camAz`. */
export function presetShade(
  p: LightPreset,
  n: [number, number, number],
  dir?: LightDir,
  camAz = 0,
): number {
  return rawShade(p, dir, n, camAz) / (peakShade(p, dir) || 1);
}
