// T1 as a fresh check of the FROZEN shipped v1 model (release plan R7, project/test-prints/T1/preregistration.md
// "Use of T1 from 2026-12-12"). Nothing here fits or tunes anything.
//   measured   the cap window's raw linear reading of the photo, normalised by the K and W pads of the unit's row with
//              the app's own two-point rule (`normalizeLin` mode 'kw', measure.ts: K -> DEFAULT_BLACK_BASE, W ->
//              DEFAULT_WHITE_BASE per channel, gamma 1), then displayed as the app shows a colour (linear -> hex).
//   predicted  the prediction path of tools/bench.py / scripts/bench_ours.ts: `calibratedLin(shippedModel(), recipe at
//              90 degrees, 4000 photons)` (baked table recipes.json first, else simulated with seed 7), no black patch.
//   recipe     the as-printed one (Amendment 1: slot 3 printed magenta, slot 6 printed Y30W70).
//   shadows    Amendment 1: a flagged unit is not scored; a flagged K or W pad drops its row.
// Units scored: the six cap units (the shell colour seen from above). The tiles (1 mm shell over K or W blocks) are not a
// recipe the v1 model describes, and the pads are the references, so they are not scored here.
import { deltaE00, linToHex, linToLab, type RGB } from '../src/lib/color';
import { normalizeLin } from '../src/lib/calibration/measure';
import {
  calibratedLin,
  shippedModel,
  type RecipeQuery,
} from '../scripts/benchLib';
import { RECIPE, unitsOf, type T1Excluded, type T1Measured } from './t1Lib';

/** the unit rows to score: as-printed cap units (labels as printed) */
export const V1_UNITS = unitsOf('printed');
// slots 1..5 = C M Y K W -> 0-based material indices (t1Lib.ts)
const PHOTONS = 4000;

export interface V1UnitRow {
  label: string;
  recipe: string;
  row: number;
  measuredRaw: number[];
  measuredLin: number[];
  measuredHex: string;
  predictedLin: number[];
  predictedHex: string;
  dE00: number;
}
export interface V1Score {
  units: V1UnitRow[];
  /** median dE00 over the scored units; NaN when none is scored */
  median: number;
  /** units not scored because of the shadow flags */
  skipped: string[];
  normalisation: string;
  predictionPath: string;
}

export const V1_NORMALISATION =
  "per channel q = (raw - K pad) / (W pad - K pad) of the unit's own row, v = q (0.85 - Kbase) + Kbase with Kbase = (0.0221, 0.0223, 0.0255) (normalizeLin 'kw' of src/lib/calibration/measure.ts, gamma 1), then linear sRGB to hex (src/lib/color.ts) and dE00 (D65)";
export const V1_PATH =
  'calibratedLin(shippedModel(), recipe, angle 90, 4000 photons) of scripts/benchLib.ts (as tools/bench.py / scripts/bench_ours.ts: baked recipes.json table, else seed 7), no black patch';

const median = (v: number[]): number => {
  if (!v.length) return NaN;
  const s = [...v].sort((a, b) => a - b);
  const n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
};
const clamp = (v: number[]): RGB =>
  v.map((x) => Math.min(1, Math.max(1e-4, x))) as RGB;

const recipeQuery = (shell: keyof typeof RECIPE): RecipeQuery => ({
  comps: RECIPE[shell].comps,
  ratios: RECIPE[shell].ratios,
  angle: 90,
});

/** Frozen-v1 table of the cap units from the window readings (`T1Measured`) and the shadow flags. */
export function scoreT1V1(m: T1Measured, excluded?: T1Excluded): V1Score {
  const model = shippedModel();
  const flagged = new Set(excluded?.units ?? []);
  const rowsOut = new Set(excluded?.rows ?? []);
  const units: V1UnitRow[] = [];
  const skipped: string[] = [];
  for (const u of V1_UNITS) {
    if (rowsOut.has(u.row) || flagged.has(u.label)) {
      skipped.push(u.label);
      continue;
    }
    const row = m.rows[String(u.row)];
    const raw = m.samples[u.label].mean;
    const lin = normalizeLin(raw as RGB, 'kw', {
      white: row.W as RGB,
      black: row.K as RGB,
    });
    const pred = calibratedLin(model, recipeQuery(u.shell), PHOTONS);
    units.push({
      label: u.label,
      recipe: u.shell,
      row: u.row,
      measuredRaw: raw,
      measuredLin: [...lin],
      measuredHex: linToHex(clamp(lin)),
      predictedLin: [...pred],
      predictedHex: linToHex(clamp(pred)),
      dE00: deltaE00(linToLab(clamp(pred)), linToLab(clamp(lin))),
    });
  }
  return {
    units,
    median: median(units.map((u) => u.dE00)),
    skipped,
    normalisation: V1_NORMALISATION,
    predictionPath: V1_PATH,
  };
}

export function v1Markdown(s: V1Score, head: string): string {
  let md = `# T1 frozen v1 check\n\n${head}\n\nNormalisation: ${s.normalisation}.\nPrediction: ${s.predictionPath}.\nNot scored (shadow flags): ${s.skipped.join(', ') || 'none'}.\n\n| Unit | recipe (as printed) | measured hex | predicted hex | dE00 |\n| --- | --- | --- | --- | --- |\n`;
  for (const u of s.units)
    md += `| ${u.label} | ${u.recipe} | ${u.measuredHex} | ${u.predictedHex} | ${u.dE00.toFixed(2)} |\n`;
  md += `\nMedian dE00 over ${s.units.length} units: **${Number.isNaN(s.median) ? 'n/a' : s.median.toFixed(2)}**\n`;
  return md;
}
