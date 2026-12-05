// Browser host of the WebGPU spike: lays out one reference case (tests/fixtures/kernel_v2_ref.json shape) for
// kernel1d.wgsl, runs it and returns value and variance with the CPU kernel's estimators (f64 final sums).
// compileLayout mirrors app/src/lib/lightmodel/v2/kernel.ts. Exposes window.gpuSpike.
(() => {
  const COSC = Math.cos((19.47 * Math.PI) / 180);
  function compileLayout(backing, depth) {
    const regs = [{ start: 0, stop: depth, kind: 0, mat: 0, scale: 1 }];
    let pos = depth;
    const push = (len, kind, mat, scale) => {
      regs.push({ start: pos, stop: pos + len, kind, mat, scale });
      pos += len;
    };
    let b = backing;
    let term = 1;
    let termR = 0;
    for (let guard = 0; guard < 32; guard++) {
      if (b.kind === 'mirror') {
        term = 0;
        termR = b.r ?? 1;
        break;
      }
      if (b.kind === 'escape') break;
      if (b.kind === 'lambert') {
        term = 2;
        termR = b.r;
        break;
      }
      if (b.kind === 'solid') {
        push(b.thickness, 2, b.material, 1);
        b = b.then;
      } else if (b.kind === 'cavity') {
        push(b.gap, 1, 0, 0);
        push(b.farWall.depth, 3, 0, 1);
        b = b.then;
      } else {
        push(b.thickness, 3, 0, b.density);
        b = b.then;
      }
    }
    return { regs, term, termR };
  }
  // Rng(seed).random() of mc.ts (32-bit), for the photon-stream base, exactly as the CPU kernel derives it
  function baseOf(seed) {
    let x = seed | 0;
    const sm = () => {
      x = (x + 0x9e3779b9) | 0;
      let z = x ^ (x >>> 16);
      z = Math.imul(z, 0x21f0aaad);
      z ^= z >>> 15;
      z = Math.imul(z, 0x735a2d97);
      return (z ^ (z >>> 15)) | 0;
    };
    const s0 = sm();
    const s1 = sm();
    sm();
    sm();
    void s0;
    let m = Math.imul(s1, 5);
    m = (m << 7) | (m >>> 25);
    const r = Math.imul(m, 9);
    return (((r >>> 0) / 4294967296) * 4294967296) | 0;
  }
  let pipe = null;
  async function init(wgsl) {
    const adapter = await navigator.gpu.requestAdapter();
    const device = await adapter.requestDevice();
    const module = device.createShaderModule({ code: wgsl });
    const info = await module.getCompilationInfo();
    const errs = info.messages.filter((m) => m.type === 'error');
    if (errs.length)
      throw new Error(
        errs.map((m) => `${m.lineNum}:${m.linePos} ${m.message}`).join('\n'),
      );
    pipe = {
      device,
      pipeline: device.createComputePipeline({
        layout: 'auto',
        compute: { module, entryPoint: 'main' },
      }),
    };
    return adapter.info
      ? `${adapter.info.vendor} ${adapter.info.architecture}`
      : 'adapter';
  }
  async function run(c, photons, seed, opts = {}) {
    const { device, pipeline } = pipe;
    const geo = c.geometry;
    if (geo.window || 'zSplit' in geo.backing)
      throw new Error('windows and z-cores are not ported');
    const P = geo.layer;
    const top = geo.mode === 'top' || geo.theta <= 0;
    const wst =
      geo.theta >= 89.999 || geo.theta <= 0
        ? 0
        : P / Math.tan((geo.theta * Math.PI) / 180);
    const L = Math.sqrt(P * P + wst * wst);
    const lay = compileLayout(geo.backing, geo.depth);
    let mumax = opts.mumax ?? 60;
    if (opts.mumax === undefined)
      for (const m of c.materials.mut) mumax = Math.max(mumax, m);
    const threads = opts.threads ?? 16384;
    const perThread = Math.ceil(photons / threads);
    const nWg = Math.ceil(threads / 64);
    const u = new ArrayBuffer(112);
    const U = new Uint32Array(u);
    const F = new Float32Array(u);
    const stack = c.stack;
    const farStack = c.farStack ?? c.stack;
    U.set(
      [
        photons,
        baseOf(seed) >>> 0,
        top ? 1 : 0,
        geo.mode === 'transmit' ? 1 : 0,
        stack.mat.length,
        farStack.mat.length,
        lay.regs.length,
        lay.term,
      ],
      0,
    );
    F.set(
      [
        P,
        wst,
        L,
        -P / L,
        wst / L,
        wst / L,
        P / L,
        Math.cos((geo.psi * Math.PI) / 180),
        Math.sin((geo.psi * Math.PI) / 180),
        c.ri,
        mumax,
        lay.termR,
        1 - COSC * COSC,
        opts.eps ?? 1e-5,
        0,
        0,
      ],
      8,
    );
    U.set([opts.lambertWeight ? 1 : 0, perThread, threads, 0], 24);
    const buf = (data, usage) => {
      const b = device.createBuffer({
        size: Math.max(16, data.byteLength),
        usage: usage | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(b, 0, data);
      return b;
    };
    const mats = new Float32Array(c.materials.mut.length * 4);
    c.materials.mut.forEach((m, i) =>
      mats.set([m, c.materials.alb[i], c.materials.g[i], 0], 4 * i),
    );
    const rb = new ArrayBuffer(32 * lay.regs.length);
    lay.regs.forEach((r, i) => {
      new Float32Array(rb, 32 * i, 3).set([r.start, r.stop, r.scale]);
      new Uint32Array(rb, 32 * i + 12, 2).set([r.kind, r.mat]);
    });
    const subs = (s) => {
      const ab = new ArrayBuffer(8 * s.mat.length);
      s.mat.forEach((m, i) => {
        new Float32Array(ab, 8 * i, 1)[0] = s.zend[i];
        new Uint32Array(ab, 8 * i + 4, 1)[0] = m;
      });
      return new Uint8Array(ab);
    };
    const out = device.createBuffer({
      size: nWg * 5 * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });
    const read = device.createBuffer({
      size: nWg * 5 * 4,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    const bind = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        buf(new Uint8Array(u), GPUBufferUsage.UNIFORM),
        buf(mats, GPUBufferUsage.STORAGE),
        buf(new Uint8Array(rb), GPUBufferUsage.STORAGE),
        buf(subs(stack), GPUBufferUsage.STORAGE),
        buf(subs(farStack), GPUBufferUsage.STORAGE),
        out,
      ].map((b, i) => ({ binding: i, resource: { buffer: b } })),
    });
    const t0 = performance.now();
    const enc = device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bind);
    pass.dispatchWorkgroups(nWg);
    pass.end();
    enc.copyBufferToBuffer(out, 0, read, 0, nWg * 5 * 4);
    device.queue.submit([enc.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const p = new Float32Array(read.getMappedRange().slice(0));
    read.unmap();
    const ms = performance.now() - t0;
    const s = [0, 0, 0, 0, 0];
    for (let i = 0; i < p.length; i++) s[i % 5] += p[i];
    const [tot, norm, sWW, sWG, sGG] = s;
    const nrm = Math.max(norm, 1e-12);
    const value = tot / nrm;
    const variance = Math.max(
      (sWW - 2 * value * sWG + value * value * sGG) / (nrm * nrm),
      0,
    );
    return { value, variance, ms };
  }
  window.gpuSpike = { init, run };
})();
