// Shared wording of the calibration photo protocol (docs/standing-rules.md, "Calibration photo protocol"),
// used by the dialog and by the legend files so they cannot drift apart.

/** Photo protocol: what every calibration or swatch photo must follow, one step per entry. */
export const PHOTO_STEPS: readonly string[] = [
  'Turn Live Photo, every phone filter and beauty / HDR mode off.',
  'RAW (ProRAW or DNG) is preferred if your phone offers it and the app can read it; otherwise use the unprocessed JPEG. Phone processing makes dark colours look too light.',
  'Use even light from above the camera, with no glare and no direct sun.',
  'A sheet of white paper must be in the frame, also in a photo taken from overhead.',
];

export const PHOTO_PROTOCOL = PHOTO_STEPS.join(' ');

/** Glare advice: diffuse light, nothing at the camera's mirror angle. */
export const GLARE_NOTE =
  "Good light is a window on a cloudy day, or a lamp bounced off a white wall. Keep every lamp out of the camera's mirror angle: no lamp may show as a reflection on the print.";
