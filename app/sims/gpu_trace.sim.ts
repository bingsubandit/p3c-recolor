// Per-photon trace of the WebGPU kernel (state at the start of every step) for comparing backends.
// Env: ONLY (name substring), NP (photons, one thread each), SEED, OUT (file), DAWN (comma list of dawn flags).
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { it } from 'vitest';
import { gpuInput } from '../src/lib/lightmodel/v2/gpu/kernelGpu';
import { wgslSource } from '../src/lib/lightmodel/v2/gpu/kernel.wgsl';
import { prepareKernel } from '../src/lib/lightmodel/v2/kernel';
import { equivConfigs } from '../tests/helpers/gpuEquiv';

const MAXEV = 96;
it('gpu trace', async () => {
  const dawn = await import('webgpu');
  Object.assign(globalThis, dawn.globals);
  const flags = (process.env.DAWN ?? '').split(',').filter(Boolean);
  const gpuApi = dawn.create(flags) as unknown as GPU;
  const adapter = (await gpuApi.requestAdapter())!;
  const device = await adapter.requestDevice();
  console.log('adapter', JSON.stringify(adapter.info), flags);
  const NP = Number(process.env.NP ?? 2000);
  const c = equivConfigs(1000, 7919).find((q) =>
    q.name.includes(process.env.ONLY ?? 'roofF solo +planes'),
  )!;
  const prep = prepareKernel({ ...c.input, photons: NP, seed: 11 });
  const g = gpuInput(prep.input);
  let src = wgslSource(g.nm);
  src = src.replace(
    '@group(0) @binding(3) var<uniform> ctl: vec4<u32>;',
    '@group(0) @binding(4) var<storage, read_write> dbg: array<f32>;\n@group(0) @binding(3) var<uniform> ctl: vec4<u32>;',
  );
  src = src.replace(
    '      steps += 1u;\n      if (!inside) {',
    `      steps += 1u;
      if (step_i < ${MAXEV}u && it < ${NP}u) {
        let o = (it * ${MAXEV}u + step_i) * 16u;
        dbg[o] = 1.0; dbg[o + 1u] = select(0.0, 1.0, inside); dbg[o + 2u] = x; dbg[o + 3u] = z;
        dbg[o + 4u] = ux; dbg[o + 5u] = uz; dbg[o + 6u] = w; dbg[o + 7u] = y;
      }
      if (!inside) {`,
  );
  const patch = (a: string, b: string) => {
    if (!src.includes(a)) throw new Error('patch failed: ' + a);
    src = src.replace(a, b);
  };
  patch(
    '      y += uy * s;\n      var stair_pass = false;',
    `      y += uy * s;
      var stair_pass = false;
      if (step_i < ${MAXEV}u && it < ${NP}u) {
        let o2 = (it * ${MAXEV}u + step_i) * 16u + 8u;
        dbg[o2] = f32(plane); dbg[o2 + 1u] = s; dbg[o2 + 2u] = x1; dbg[o2 + 3u] = z1; dbg[o2 + 4u] = r_lay; dbg[o2 + 5u] = f32(k);
      }`,
  );
  patch(
    'reflected = rr > 0.0 && rnd() < rr;',
    `var ur = 2.0; if (rr > 0.0) { ur = rnd(); }
          reflected = rr > 0.0 && ur < rr;
          if (step_i < ${MAXEV}u && it < ${NP}u) { dbg[(it * ${MAXEV}u + step_i) * 16u + 14u] = ur; dbg[(it * ${MAXEV}u + step_i) * 16u + 15u] = rr; }`,
  );
  if (!src.includes('dbg[o]')) throw new Error('patch failed');
  const module = device.createShaderModule({ code: src });
  const msgs = (await module.getCompilationInfo()).messages.filter(
    (m) => m.type === 'error',
  );
  if (msgs.length) throw new Error(msgs.map((m) => m.message).join('\n'));
  const pipeline = await device.createComputePipelineAsync({
    layout: 'auto',
    compute: { module, entryPoint: 'main' },
  });
  const stride = 16 + 3 * g.nm + 3 * (2 * g.nm + 1);
  const mk = (size: number, usage: number) =>
    device.createBuffer({ size: Math.max(16, size), usage });
  const S = GPUBufferUsage.STORAGE;
  const inpBuf = mk(g.f32.byteLength, S | GPUBufferUsage.COPY_DST);
  const metaBuf = mk(g.meta.byteLength, S | GPUBufferUsage.COPY_DST);
  const accBuf = mk(NP * stride * 4, S);
  const ctlBuf = mk(16, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
  const dbgSize = NP * MAXEV * 16 * 4;
  const dbgBuf = mk(dbgSize, S | GPUBufferUsage.COPY_SRC);
  const readBuf = mk(dbgSize, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);
  device.queue.writeBuffer(inpBuf, 0, g.f32);
  device.queue.writeBuffer(metaBuf, 0, g.meta);
  device.queue.writeBuffer(ctlBuf, 0, new Uint32Array([NP, NP, g.seed >>> 0, 0]));
  const bind = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [inpBuf, metaBuf, accBuf, ctlBuf, dbgBuf].map((buffer, binding) => ({
      binding,
      resource: { buffer },
    })),
  });
  const enc = device.createCommandEncoder();
  const pass = enc.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, bind);
  pass.dispatchWorkgroups(Math.ceil(NP / 64));
  pass.end();
  enc.copyBufferToBuffer(dbgBuf, 0, readBuf, 0, dbgSize);
  device.queue.submit([enc.finish()]);
  await readBuf.mapAsync(GPUMapMode.READ);
  const out = new Uint8Array(readBuf.getMappedRange().slice(0));
  writeFileSync(process.env.OUT ?? 'trace.bin.gz', gzipSync(out));
  console.log('wrote', process.env.OUT, out.length);
  device.destroy();
}, 600_000);
