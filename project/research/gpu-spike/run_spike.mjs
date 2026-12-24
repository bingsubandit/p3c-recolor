// Runs kernel1d.wgsl in headless Chromium on the SwiftShader (CPU) WebGPU adapter and compares it with the
// reference values of app/tests/fixtures/kernel_v2_ref.json. From app/ (Playwright browsers installed):
//   node ../project/research/gpu-spike/run_spike.mjs [photons=200000] [seeds=4] [eps=1e-5]
// Env: SPIKE_CASES=a,b (subset of cases), SPIKE_WGSL=path (another shader file).
// Prints one row per supported case: GPU mean over seeds, the reference, z = (mean - ref) / combined se, and the
// GPU time per run (SwiftShader runs on the CPU: its timing says nothing about a real GPU).
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(`${process.cwd()}/package.json`);
const { chromium } = require('playwright');
const photons = Number(process.argv[2] ?? 200000);
const seeds = Number(process.argv[3] ?? 4);
const eps = Number(process.argv[4] ?? 1e-5);
const fixture = JSON.parse(
  readFileSync(
    join(process.cwd(), 'tests/fixtures/kernel_v2_ref.json'),
    'utf8',
  ),
);
const wgsl = readFileSync(
  process.env.SPIKE_WGSL ?? join(here, 'kernel1d.wgsl'),
  'utf8',
);
const only = process.env.SPIKE_CASES?.split(',');
const host = readFileSync(join(here, 'host.js'), 'utf8');
const srv = createServer((q, r) => {
  r.setHeader('content-type', 'text/html');
  r.end('<!doctype html><title>gpu spike</title>');
});
// any free port; localhost is a secure context, so navigator.gpu exists (a data: URL has none)
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const browser = await chromium.launch({
  headless: true,
  args: [
    '--no-sandbox',
    '--enable-unsafe-webgpu',
    '--use-webgpu-adapter=swiftshader',
  ],
});
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${srv.address().port}/`);
  await page.addScriptTag({ content: host });
  const adapter = await page.evaluate((w) => window.gpuSpike.init(w), wgsl);
  console.log(
    `adapter: ${adapter}; ${photons} photons x ${seeds} seeds; eps ${eps}`,
  );
  console.log(
    'case | gpu mean | ref | z | gpu sd/run (from kernel variance) | ms/run',
  );
  const zs = [];
  for (const c of fixture.cases) {
    if (only && !only.includes(c.name)) continue;
    if (c.geometry.window || 'zSplit' in c.geometry.backing) {
      console.log(`${c.name} | not ported (window or z-core)`);
      continue;
    }
    const vals = [];
    let v0 = 0;
    let ms = 0;
    for (let s = 0; s < seeds; s++) {
      const o = await page.evaluate(
        ([cc, n, seed, e]) => window.gpuSpike.run(cc, n, seed, { eps: e }),
        [c, photons, 7000 + s, eps],
      );
      vals.push(o.value);
      v0 += o.variance / seeds;
      ms += o.ms / seeds;
    }
    const mean = vals.reduce((a, b) => a + b, 0) / seeds;
    // standard error of the seed mean from the kernel's own variance estimate, plus the reference's
    const se = Math.sqrt(v0 / seeds + c.ref.se ** 2);
    const z = (mean - c.ref.value) / se;
    zs.push(z);
    console.log(
      `${c.name} | ${mean.toFixed(5)} | ${c.ref.value.toFixed(5)} | ${z.toFixed(2)} | ${Math.sqrt(v0).toExponential(2)} | ${ms.toFixed(0)}`,
    );
  }
  const rms = Math.sqrt(zs.reduce((a, z) => a + z * z, 0) / zs.length);
  console.log(
    `rms z ${rms.toFixed(2)}, max |z| ${Math.max(...zs.map(Math.abs)).toFixed(2)} over ${zs.length} cases`,
  );
} finally {
  await browser.close();
  srv.close();
}
