// Fails the build when code that is not wired into the UI ships again: the v2 bake worker, the 2D cell solver,
// the anchor GP and adding-doubling (stage 0 loose ends, item 3). Each needle is a string literal unique to its
// module (error messages survive minification). Their source, tests and sims stay; only the bundle is checked.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const NEEDLES = {
  'v2 cell solver (cell2d.ts)': 'cell2d: face rows only',
  'anchor GP (anchorGp.ts)': 'anchor GP: covariance not positive definite',
  'adding-doubling (ad.ts)': 'enclosure terminal without its input',
  'v2 bake geometry guard (anchorGp.ts)':
    'cell solver does not support this bake geometry',
};
const file = fileURLToPath(new URL('../dist/index.html', import.meta.url));
const html = readFileSync(file, 'utf8');
const bad = Object.entries(NEEDLES).filter(([, s]) => html.includes(s));
if (bad.length) {
  console.error(
    `check_bundle: dist/index.html contains modules that must not ship: ${bad.map(([k]) => k).join('; ')}`,
  );
  process.exit(1);
}
console.log(`check_bundle: OK (${Object.keys(NEEDLES).length} modules absent)`);

// The page carries the hash of the committed prediction-config manifest (config/prediction-config-v1.json), and the
// manifest's own sha256 is the one of its canonical form (checked against the code by `npm run config:check`).
import { readFileSync as read } from 'node:fs';
const cfg = JSON.parse(
  read(
    fileURLToPath(
      new URL('../../config/prediction-config-v1.json', import.meta.url),
    ),
    'utf8',
  ),
);
if (!/^[0-9a-f]{64}$/.test(cfg.sha256) || !html.includes(cfg.sha256)) {
  console.error(
    `check_bundle: dist/index.html does not embed the prediction-config hash ${cfg.sha256}`,
  );
  process.exit(1);
}
console.log(`check_bundle: prediction config ${cfg.sha256} embedded`);

// The full OpenPrintTag list is served beside index.html and fetched when the filament picker opens; it must
// not be inlined (a brand that only the full list has is the needle).
if (html.includes('Fiberlogy')) {
  console.error(
    'check_bundle: dist/index.html contains the full OpenPrintTag list (it must stay a separate file)',
  );
  process.exit(1);
}
console.log('check_bundle: full OpenPrintTag list not inlined');
