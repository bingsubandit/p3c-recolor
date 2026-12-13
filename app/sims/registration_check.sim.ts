// Registration guards G1 to G3 (set N Amendment 5) on exported clicks files: geometry only, no image is read and no
// colour is measured. CLICKS_DIR=<dir of *.json clicks files> (read only), OUT=<json path, optional>.
// Prints one row per file: chi2/dof (G1), the worst held-out z^2 and whether each check is visible (G2), the number of
// windows below their inset need and the tightest margin (G3).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { clickSigma, parseClicksFile } from '../src/lib/calibration/v3/clicks';
import { registerPhoto } from '../src/lib/calibration/v3/registration';
import { cmykwPlan } from '../src/lib/calibration/v3/synth';

it('registration check of the clicks files', () => {
  const dir = process.env.CLICKS_DIR!;
  const plan = cmykwPlan();
  const rows: Record<string, unknown>[] = [];
  for (const name of readdirSync(dir)
    .filter((n) => n.endsWith('.json'))
    .sort()) {
    const f = parseClicksFile(readFileSync(join(dir, name), 'utf8'));
    const pt = (p: {
      world: [number, number, number];
      px: [number, number];
      status: Parameters<typeof clickSigma>[0];
    }) => ({
      world: p.world,
      px: { x: p.px[0], y: p.px[1] },
      sigma: clickSigma(p.status),
    });
    const r = registerPhoto(plan, {
      view: f.view,
      piece: f.piece,
      clicks: f.points.map(pt),
      checks: f.checks.map(pt),
      principal: { x: f.image.width / 2, y: f.image.height / 2 },
    });
    const worst = r.g3.windows.reduce((m, w) =>
      w.inset - w.need < m.inset - m.need ? w : m,
    );
    const failed = r.g3.windows.filter((w) => !w.pass);
    rows.push({
      file: name,
      g1: r.g1.pass,
      chi2: +r.g1.chi2.toFixed(2),
      dof: r.g1.dof,
      limit: +r.g1.limit.toFixed(2),
      g2: r.g2.pass,
      checks: r.g2.checks.map((c) => ({
        z2: +c.z2.toFixed(2),
        limit: +c.limit.toFixed(2),
        visible: c.visible,
        err: c.err.map((v) => +v.toFixed(2)),
      })),
      g3: r.g3.pass,
      windows: r.g3.nWindows,
      failedWindows: failed.length,
      z: +r.g3.z.toFixed(2),
      scale: +r.g3.scale.toFixed(2),
      worst: {
        id: worst.id,
        inset: +worst.inset.toFixed(2),
        need: +worst.need.toFixed(2),
        u: +worst.u.toFixed(2),
      },
      accepted: r.accepted,
      reasons: r.reasons,
    });
  }
  console.log(JSON.stringify(rows, null, 1));
  if (process.env.OUT)
    writeFileSync(process.env.OUT, JSON.stringify(rows, null, 1));
});
