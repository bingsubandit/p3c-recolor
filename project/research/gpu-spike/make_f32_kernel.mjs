// Builds an f32-emulating copy of app/src/lib/lightmodel/v2/kernel.ts: every float arithmetic result is rounded
// with Math.fround (as WGSL f32 would), integer RNG and seed arithmetic is left alone. Usage, from app/:
//   node ../project/research/gpu-spike/make_f32_kernel.mjs <out.js>
// Modes are runtime globals read by the generated file:
//   globalThis.__F32_ACC = 'f32' | 'f64'  accumulators across photons in f32 (naive) or f64 (GPU tree reduction)
//   globalThis.__F32_EPS = number          boundary nudge (kernel.ts uses 1e-9 mm, below f32 resolution at 1 mm)
//   globalThis.__F32_ULP = number          random relative error (in f32 ulps) added to sqrt/log/sin/cos results
//   globalThis.__F32_OFF = true            no rounding at all (f64 arithmetic with the 24-bit RNG)
//   globalThis.__BASE32 = true             photon-stream base as kernel.ts (paired with the shipped kernel and the WGSL)
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

// resolve the build tools from app/node_modules (run from app/)
const require = createRequire(`${process.cwd()}/package.json`);
const { transformSync } = require('esbuild');
const { parse } = require('@babel/parser');
const MagicString = require('magic-string').default ?? require('magic-string');

const out = process.argv[2];
const ts = readFileSync('src/lib/lightmodel/v2/kernel.ts', 'utf8')
  .replace(
    "import { COSC, Rng } from '../mc';",
    "import { COSC, Rng, base32 } from './rng32.mjs';",
  )
  .replace('const EPS = 1e-9;', 'let EPS = 1e-9;')
  // globalThis.__BASE32: the photon-stream base from the 32-bit first draw, as kernel.ts and the WGSL host do
  .replace(
    'const base = (rng.random() * 4294967296) | 0;',
    'const base = (globalThis as any).__BASE32 ? base32(inp.seed) : (rng.random() * 4294967296) | 0;',
  )
  // read the nudge per call (a module-level const would freeze the first value)
  .replace(
    'export function runKernel(inp: KernelInput): KernelOutput {',
    'export function runKernel(inp: KernelInput): KernelOutput {\n  EPS = globalThis.__F32_EPS ?? 1e-9;',
  );
const js = transformSync(ts, { loader: 'ts', format: 'esm', target: 'es2022' })
  .code;
const ast = parse(js, { sourceType: 'module' });
if (!js.includes('base32(inp.seed)'))
  throw new Error('kernel.ts changed: update the base hook');
const s = new MagicString(js);
const ARITH = new Set(['+', '-', '*', '/', '%']);
const BIT = new Set(['|', '&', '^', '<<', '>>', '>>>']);
const COMPOUND = new Set(['+=', '-=', '*=', '/=']);
const TRANS = new Set(['sqrt', 'log', 'sin', 'cos', 'exp', 'tan']);
const EXACT = new Set(['floor', 'abs', 'max', 'min', 'ceil', 'round']);
const ACC = new Set([
  'tot',
  'norm',
  'sWW',
  'sWG',
  'sGG',
  'tMut',
  'tAlb',
  'tG',
  'tRi',
  'tRb',
  'tLam',
  'cvU',
  'cvA',
  'cvB',
  'steps',
]);
const rootName = (n) =>
  n.type === 'Identifier'
    ? n.name
    : n.type === 'MemberExpression'
      ? rootName(n.object)
      : null;
const isMath = (c, set) =>
  c.type === 'MemberExpression' &&
  c.object.type === 'Identifier' &&
  c.object.name === 'Math' &&
  set.has(c.property.name);
const isIntCall = (n) =>
  n.type === 'CallExpression' &&
  n.callee.type === 'MemberExpression' &&
  ['imul', 'reseed'].includes(n.callee.property.name);
let nWrap = 0;
function walk(n, intCtx) {
  if (!n || typeof n.type !== 'string') return;
  const childInt =
    intCtx ||
    (n.type === 'BinaryExpression' && BIT.has(n.operator)) ||
    isIntCall(n);
  for (const k of Object.keys(n)) {
    if (
      [
        'loc',
        'start',
        'end',
        'extra',
        'leadingComments',
        'trailingComments',
      ].includes(k)
    )
      continue;
    const v = n[k];
    if (Array.isArray(v))
      v.forEach((c) => c && typeof c.type === 'string' && walk(c, childInt));
    else if (v && typeof v.type === 'string') walk(v, childInt);
  }
  if (intCtx) return;
  if (n.type === 'BinaryExpression' && ARITH.has(n.operator)) {
    s.prependRight(n.start, 'F(');
    s.appendLeft(n.end, ')');
    nWrap++;
  } else if (n.type === 'CallExpression' && isMath(n.callee, TRANS)) {
    s.prependRight(n.start, 'FT(');
    s.appendLeft(n.end, ')');
    nWrap++;
  } else if (n.type === 'CallExpression' && isMath(n.callee, EXACT)) {
    s.prependRight(n.start, 'F(');
    s.appendLeft(n.end, ')');
    nWrap++;
  } else if (n.type === 'AssignmentExpression' && COMPOUND.has(n.operator)) {
    const L = js.slice(n.left.start, n.left.end);
    const op = n.operator[0];
    const acc = ACC.has(rootName(n.left));
    // accumulators: F32ACC(x) rounds only in naive mode
    s.overwrite(
      n.left.end,
      n.right.start,
      ` = ${acc ? 'FA' : 'F'}(${L} ${op} (`,
    );
    s.appendLeft(n.right.end, '))');
    nWrap++;
  }
}
walk(ast.program, false);
const header = `const __fr = Math.fround;
let __u = 12345;
const F = (x) => (globalThis.__F32_OFF ? x : __fr(x));
const FA = (x) => (globalThis.__F32_ACC === 'f32' && !globalThis.__F32_OFF ? __fr(x) : x);
const FT = (x) => {
  const ulp = globalThis.__F32_ULP ?? 0;
  if (globalThis.__F32_OFF) return x;
  if (!ulp) return __fr(x);
  __u = (Math.imul(__u, 1664525) + 1013904223) | 0;
  const e = ((__u >>> 8) / 16777216 * 2 - 1) * ulp * 1.1920929e-7;
  return __fr(__fr(x) * (1 + e));
};
`;
const body = s.toString();
writeFileSync(out, header + body);
copyFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'rng32.mjs'),
  join(dirname(out), 'rng32.mjs'),
);
console.log(`wrapped ${nWrap} expressions -> ${out}`);
