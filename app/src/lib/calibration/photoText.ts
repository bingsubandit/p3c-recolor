// Shared wording of the calibration photo protocol (docs/standing-rules.md, "Calibration photo protocol"),
// used by the dialog and by the legend files so they cannot drift apart.

/** Photo protocol: what every calibration or swatch photo must follow, one step per entry. */
export const PHOTO_STEPS: readonly string[] = [
  'Turn Live Photo, every phone filter and beauty / HDR mode off.',
  'RAW (ProRAW or DNG) is preferred if your phone offers it and the app can read it; otherwise use the unprocessed JPEG. Phone processing makes dark colours look too light.',
  'Use even light from above the camera, with no glare and no direct sun.',
  'A sheet of white paper must be in the frame.',
];

export const PHOTO_PROTOCOL = PHOTO_STEPS.join(' ');

/** How many photos of a card (combine.ts combines any number of photos of one card). */
export const PHOTO_COUNT =
  'Each photo shows one card. Take at least one photo of every card; two or more are better, because the app combines them.';

/** Glare advice: diffuse light, nothing at the camera's mirror angle. */
export const GLARE_NOTE =
  "Good light is a window on a cloudy day, or a lamp bounced off a white wall. Keep every lamp out of the camera's mirror angle: no lamp may show as a reflection on the print.";

/** For the upright card only: the colour model has no light from behind (photo-session preregistration, Amendment 3). */
export const CARD_BACKING =
  'Something dark and matt right behind the card, light in front.';

/** For a card with white strips: the dark backing makes the phone brighten the picture until the white clips. */
export const EXPOSURE_NOTE =
  'Press and hold a white strip on the phone screen until it locks (on Android, tap it and use the padlock if there is one), then slide the brightness (sun) down until the white no longer glares.';

/** Which side to photograph: cards made since Dec 24 carry the word at the foot. */
export const FRONT_NOTE =
  'Photograph the front: newer cards have the word FRONT in front of the foot on that side.';
