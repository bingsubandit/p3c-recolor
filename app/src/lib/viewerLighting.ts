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
