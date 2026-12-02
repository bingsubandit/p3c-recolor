// Writes the tiny test fixtures to tests/fixtures/files/. Run: npm run fixtures
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFixtures } from '../tests/fixtures/build';

const out = fileURLToPath(new URL('../tests/fixtures/files/', import.meta.url));
for (const f of await buildFixtures()) {
  const p = out + f.name;
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, f.data);
  console.log(p, f.data.length);
}
