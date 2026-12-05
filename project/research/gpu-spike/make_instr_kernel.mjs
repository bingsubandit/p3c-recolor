// Copy of app/src/lib/lightmodel/v2/kernel.ts that pushes each photon's step count into globalThis.__PS (for
// diverge.sim.ts). Usage, from app/: node ../project/research/gpu-spike/make_instr_kernel.mjs gpuscratch/gen/kernelInstr.ts
import { readFileSync, writeFileSync } from 'node:fs';

const out = process.argv[2];
let src = readFileSync('src/lib/lightmodel/v2/kernel.ts', 'utf8')
  .replace("from '../mc'", "from '../../src/lib/lightmodel/mc'")
  .replace("from './types'", "from '../../src/lib/lightmodel/v2/types'");
const a =
  '    let escaped = false;\n    for (let step = 0; step < MAX_STEPS; step++) {';
const b = '    if (cv && wantAny) {\n      const we';
if (!src.includes(a) || !src.includes(b))
  throw new Error('kernel.ts changed: update the anchors');
src = src
  .replace(a, `    const __s0 = steps;\n${a}`)
  .replace(
    b,
    `    (globalThis as { __PS?: number[] }).__PS?.push(steps - __s0);\n${b}`,
  );
writeFileSync(out, src);
console.log(`wrote ${out}`);
