// Lighting robustness (model-free): the same print photographed several times. Each photo gives, per unit, its colour
// normalised by the K and W references of that photo (normalizeLin 'kw', the app's rule). The spread of a unit across the
// photos is the dE00 between each photo's value and the across-photo median (per channel median of the linear value).
// No model, no prediction. Units flagged as shadowed (or excluded) in a photo are left out of that photo.
import { deltaE00, linToLab, type RGB } from '../src/lib/color';

export interface PhotoValues {
  photo: string;
  /** lighting / angle, from the task's notes */
  note: string;
  /** unit id -> K/W-normalised linear RGB */
  values: Record<string, number[]>;
  /** units left out of this photo (shadow flags, exclusions): reported, never used */
  excluded?: string[];
}
export interface UnitSpread {
  unit: string;
  n: number;
  median: number[];
  perPhoto: { photo: string; dE00: number }[];
  maxDE: number;
  medianDE: number;
}
export interface PhotoSummary {
  photo: string;
  note: string;
  nUnits: number;
  excluded: number;
  medianDE: number;
  maxDE: number;
}
export interface Spread {
  units: UnitSpread[];
  photos: PhotoSummary[];
  /** median over the units of the per-unit max, and of the per-unit median */
  medianOfMax: number;
  medianOfMedian: number;
}

export const median = (v: number[]): number => {
  if (!v.length) return NaN;
  const s = [...v].sort((a, b) => a - b);
  const n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
};
const lab = (v: number[]) =>
  linToLab(v.map((x) => Math.min(1, Math.max(1e-4, x))) as RGB);

export function lightingSpread(photos: PhotoValues[]): Spread {
  const ids = [...new Set(photos.flatMap((p) => Object.keys(p.values)))];
  const units: UnitSpread[] = [];
  for (const unit of ids) {
    const have = photos.filter((p) => p.values[unit]);
    if (have.length < 2) continue;
    const med = [0, 1, 2].map((c) =>
      median(have.map((p) => p.values[unit][c])),
    );
    const perPhoto = have.map((p) => ({
      photo: p.photo,
      dE00: deltaE00(lab(med), lab(p.values[unit])),
    }));
    const d = perPhoto.map((x) => x.dE00);
    units.push({
      unit,
      n: have.length,
      median: med,
      perPhoto,
      maxDE: Math.max(...d),
      medianDE: median(d),
    });
  }
  const summaries = photos.map((p) => {
    const d = units.flatMap((u) =>
      u.perPhoto.filter((x) => x.photo === p.photo).map((x) => x.dE00),
    );
    return {
      photo: p.photo,
      note: p.note,
      nUnits: d.length,
      excluded: p.excluded?.length ?? 0,
      medianDE: median(d),
      maxDE: d.length ? Math.max(...d) : NaN,
    };
  });
  return {
    units,
    photos: summaries,
    medianOfMax: median(units.map((u) => u.maxDE)),
    medianOfMedian: median(units.map((u) => u.medianDE)),
  };
}

export function spreadMarkdown(title: string, s: Spread): string {
  const f = (x: number) => (Number.isNaN(x) ? 'n/a' : x.toFixed(2));
  let md = `# ${title}\n\nPer unit: dE00 between each photo's K/W-normalised colour and the across-photo median (per-channel median of the linear value). Shadowed or excluded units are left out of the photo they are flagged in. Model-free.\n\n`;
  md += `Median over ${s.units.length} units of the per-unit max: **${f(s.medianOfMax)}**; of the per-unit median: **${f(s.medianOfMedian)}**.\n\n`;
  md +=
    '| Photo | lighting / angle | units | excluded | median dE00 | max dE00 |\n| --- | --- | --- | --- | --- | --- |\n';
  for (const p of s.photos)
    md += `| ${p.photo} | ${p.note} | ${p.nUnits} | ${p.excluded} | ${f(p.medianDE)} | ${f(p.maxDE)} |\n`;
  md +=
    '\n| Unit | photos | max dE00 | median dE00 | per photo |\n| --- | --- | --- | --- | --- |\n';
  for (const u of s.units)
    md += `| ${u.unit} | ${u.n} | ${f(u.maxDE)} | ${f(u.medianDE)} | ${u.perPhoto.map((x) => `${x.photo} ${f(x.dE00)}`).join(', ')} |\n`;
  return md;
}
