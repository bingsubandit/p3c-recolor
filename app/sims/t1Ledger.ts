// Ledger rule (CLAUDE.md / docs/standing-rules.md): every swatch measurement goes into data/measurements/
// measurements.json and README.md in the same turn, with per-swatch values and the normalisation method.
// Writes the 16 window readings of one T1 photo (raw linear readings, pixel counts, standard errors, the K/W-normalised
// value, shadow flag, and for cap units the frozen-v1 prediction and dE00). Re-running for the same photo replaces its
// records and its README section.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { T1Reading } from './t1Measure';
import { V1_NORMALISATION, V1_PATH, type V1Score } from './t1V1';

export interface LedgerArgs {
  reading: T1Reading;
  v1: V1Score;
  tag: string;
  ledgerFile: string;
  readmeFile: string;
  normalise: (windowId: string) => number[];
}

export function ledgerT1(a: LedgerArgs): void {
  const printName = 'T1 (as printed), frozen v1 check (release plan R7)';
  const photo = a.reading.source.file.replace(/^.*\//, '');
  const key = `T1_${a.tag}`;
  const flagged = new Set(a.reading.excluded.units);
  const rowsOut = new Set(a.reading.excluded.rows);
  const date = new Date().toISOString().slice(0, 10);
  const recs = a.reading.windows.map((w) => {
    const v = a.v1.units.find((u) => u.label === w.id);
    return {
      print: printName,
      date,
      photo,
      photo_key: key,
      swatch: w.id,
      recipe: v?.recipe ?? null,
      measured: {
        lin_raw: w.mean,
        se: w.se,
        n_pixels: w.n,
        n_eff: w.nEff,
        lin_norm: a.normalise(w.id),
        shadowed: flagged.has(w.id),
        row_dropped: rowsOut.size > 0,
        normalisation: V1_NORMALISATION,
      },
      predicted: v ? { lin: v.predictedLin, hex: v.predictedHex } : null,
      dE: v ? v.dE00 : null,
      source: `app/sims/t1_score.sim.ts (clicks sha256 ${a.reading.source.sha256})`,
    };
  });
  const all = JSON.parse(readFileSync(a.ledgerFile, 'utf8')) as {
    print?: string;
    photo_key?: string;
  }[];
  const kept = all.filter(
    (r) => !(r.print === printName && r.photo_key === key),
  );
  writeFileSync(
    a.ledgerFile,
    JSON.stringify([...kept, ...recs], null, 2) + '\n',
  );
  const mark = `<!-- ${key} -->`;
  const sec =
    `${mark}\n### ${printName}: ${photo}\n\n` +
    `${recs.length} windows read from ${photo} (sha256 ${a.reading.source.sha256}) with the clicks of the dev page, by \`app/sims/t1_score.sim.ts\` (windows of \`src/lib/devT1.ts\`; mean of the linear sRGB of the pixels in the projected quad). ` +
    `Normalisation: none at the reading level (\`lin_raw\`); \`lin_norm\` = ${V1_NORMALISATION}. Prediction: ${V1_PATH}. ` +
    `Per-unit records are in \`measurements.json\` under print "${printName}", photo_key ${key}. Median dE00 over ${a.v1.units.length} cap units: ${Number.isNaN(a.v1.median) ? 'n/a' : a.v1.median.toFixed(2)}; flagged as shadowed: ${[...flagged].join(', ') || 'none'}.\n\n` +
    '| Unit | raw lin RGB | normalised lin RGB | predicted hex | dE00 |\n| --- | --- | --- | --- | --- |\n' +
    recs
      .map(
        (r) =>
          `| ${r.swatch} | ${r.measured.lin_raw.map((x) => x.toFixed(4)).join(' ')} | ${r.measured.lin_norm.map((x) => x.toFixed(4)).join(' ')} | ${r.predicted?.hex ?? ''} | ${r.dE === null ? '' : r.dE.toFixed(2)} |`,
      )
      .join('\n') +
    '\n';
  let md = existsSync(a.readmeFile) ? readFileSync(a.readmeFile, 'utf8') : '';
  const i = md.indexOf(mark);
  if (i >= 0) {
    const rest = md.slice(i + mark.length);
    const j = rest.indexOf('\n<!-- T1_');
    md = md.slice(0, i) + (j >= 0 ? rest.slice(j + 1) : '');
  }
  writeFileSync(a.readmeFile, md.replace(/\n*$/, '\n\n') + sec);
}
