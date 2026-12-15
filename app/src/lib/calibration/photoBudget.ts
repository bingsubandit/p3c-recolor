// How many card photos the dialog holds before it warns (a soft warning, never a refusal: combine.ts takes any number).
//
// Every photo stays decoded in its own CardMarker (the grid of at most 2400 px on the long side, 4 float channels), so the
// page's memory grows linearly with the photos. Measured with scripts/photo_memory.ts (Chromium headless on a Linux 4-core
// box, preview build; one card photo per slot, ten slots, renderer process RSS, baseline 207 MB). Two sets of photos:
//   12 MP (Dec 15): a 4032 x 3024 JPEG and a 4032 x 3024 linear-raw DNG of 24 MB (an iPhone ProRAW):
//     JPEG: peak 725, 884, 992, 1182, 1305, 1518, 1683, 1832, 1996, 2150 MB after photo 1..10, settled 451 ... 1888 MB;
//           a line through the peaks 565 + 158 k, settled 291 + 160 k.
//     DNG:  peak 682, 808, 930, 1170, 1293, 1394, 1435, 1679, 1803, 1922 MB (slope 138), settled 439 ... 1580 MB.
//   48 MP (Dec 15, review item D; synthetic card photo made by scripts/synth_48mp.ts): an 8064 x 6048 JPEG (4.5 MB)
//   and an 8064 x 6048 linear-raw DNG with lossless-JPEG tiles (93 MB, the size of a 48 MP ProRAW):
//     JPEG: peak 966, 1238, 1319, 1411, 1513, 1706, 1823, 1831, 2054, 2105 MB, settled 688 ... 1654 MB;
//           least squares 932 + 121 k (the first photo carries the decode of the full 48 MP frame, which is released
//           after the reduction to the grid: later photos add less).
//     DNG:  peak 647, 792, 1106, 1208, 1322, 1492, 1634, 1746, 1852, 1990 MB, settled 444 ... 1579 MB;
//           least squares 574 + 146 k.
// A 48 MP photo therefore costs no more per photo than a 12 MP one (the grid is capped), but the first one peaks
// 240 MB higher than the 12 MP line (966 against 723 MB).
// Time per photo is constant (13 to 30 s for 48 MP, 9 to 20 s for 12 MP, 4 cores shared with the browser; it does not
// grow with the number of photos already loaded); the combination itself takes under a second for 10 photos of 16 cells.
// The JS heap stays at 11 to 12 MB: the cost is in the image buffers, not in the application's objects.
//
// Constants: the upper envelope of the four series, so that the line covers every measured peak after photo 1..10: the
// slope is the largest least-squares slope (158, the 12 MP JPEG) and the intercept is the largest residual of any series
// against that slope (922, the 48 MP JPEG after photo 2: 1238 - 2 x 158 = 922; the 12 MP intercept was 565).
//
// Budget: a phone's browser tab is killed by the system well before the device's RAM is used up; the budget assumed here is
// 1500 MB for the page, a conservative figure for a 4 GB phone (a stated assumption, not a measurement: raise it by changing
// DEVICE_BUDGET_MB). The warning comes with the photo whose PEAK would pass it:
//   PHOTO_WARN_AFTER = floor((DEVICE_BUDGET_MB - PEAK_BASE_MB) / PHOTO_PEAK_MB) = floor((1500 - 922) / 158) = 3.
// Statistically more photos only help: the lighting scatter between photos shrinks as 1 / sqrt(n) (3 photos: 0.58 x one
// photo, 5: 0.45 x, 10: 0.32 x), so each photo beyond 3 gains less, but it still gains.

/** Memory the page may use, in MB (assumed, see above). */
export const DEVICE_BUDGET_MB = 1500;
/** Peak resident memory of the page with one photo loaded, minus one photo's share: the line's intercept (upper envelope of the 12 MP and 48 MP series), MB. */
export const PEAK_BASE_MB = 922;
/** Peak resident memory added per photo (the largest slope of the four measured series), MB. */
export const PHOTO_PEAK_MB = 158;

/** Photos up to which the page is expected to stay inside DEVICE_BUDGET_MB; more photos get a warning. */
export const PHOTO_WARN_AFTER = Math.floor(
  (DEVICE_BUDGET_MB - PEAK_BASE_MB) / PHOTO_PEAK_MB,
);

/** The soft warning for `count` photos, or undefined while within the budget. */
export function photoCountWarning(count: number): string | undefined {
  return count > PHOTO_WARN_AFTER
    ? `${count} photos use a lot of memory (about ${Math.round((PEAK_BASE_MB + PHOTO_PEAK_MB * count) / 100) / 10} GB on a computer; a phone may reload the page). Each photo beyond ${PHOTO_WARN_AFTER} adds less accuracy than the one before: if the page gets slow, remove the extra ones.`
    : undefined;
}
