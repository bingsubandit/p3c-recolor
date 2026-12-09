/**
 * Not wired into fits. Matches the CPU kernel on software Vulkan (lavapipe) and on Metal (sims/gpu_equiv.sim.ts).
 *
 * WebGPU host of the photon loop (kernel.wgsl.ts): takes the same flat input as the WebAssembly kernel
 * (`prepareKernel(...).input`), runs the photons on the GPU and returns the same tallies. One code path for the browser
 * (`navigator.gpu`) and Node (the `webgpu` package, see gpuNode.ts).
 *
 * Threads each trace a strided share of the photons and write f32 partial tallies; the host sums them in f64.
 */
import { tallyLength, type PreparedKernel } from '../kernel';
import { wgslSource } from './kernel.wgsl';

const BIG = 1e30;
const HEADER = 32;

/** Offsets (in doubles) of the arrays in the input, in the order wasm/kernel.rs reads them. */
interface Offsets {
  mut: number;
  alb: number;
  gg: number;
  amut: number;
  stack: [number, number, number][]; // n, mat, zend
  lay: {
    n: number;
    term: number;
    termR: number;
    termFlag: number;
    start: number;
    end: number;
    kind: number;
    mat: number;
    scale: number;
    loops: number;
  }[];
  tail: {
    n: number;
    mu: number;
    w: number;
    edge: number;
    cq: number;
    r: number;
  }[];
  total: number;
}

export function parseOffsets(a: Float64Array): Offsets {
  const nm = a[22];
  let pos = HEADER;
  const take = (n: number) => {
    const at = pos;
    pos += n;
    return at;
  };
  const mut = take(nm);
  const alb = take(nm);
  const gg = take(nm);
  const amut = take(nm);
  const stack: Offsets['stack'] = [];
  for (let i = 0; i < 2; i++) {
    const n = a[take(1)];
    stack.push([n, take(n), take(n)]);
  }
  const lay: Offsets['lay'] = [];
  for (let i = 0; i < 2; i++) {
    const n = a[take(1)];
    const term = take(1);
    const termR = take(1);
    const termFlag = take(1);
    lay.push({
      n,
      term: a[term],
      termR,
      termFlag: a[termFlag],
      start: take(n + 1),
      end: take(n),
      kind: take(n + 1),
      mat: take(n),
      scale: take(n),
      loops: take(n),
    });
  }
  const tail: Offsets['tail'] = [];
  for (let i = 0; i < 2; i++) {
    const n = a[take(1)];
    if (n === 0) {
      tail.push({ n: 0, mu: 0, w: 0, edge: 0, cq: 0, r: 0 });
      continue;
    }
    tail.push({
      n,
      mu: take(n),
      w: take(n),
      edge: take(n + 1),
      cq: take(n),
      r: take(n * n),
    });
  }
  return { mut, alb, gg, amut, stack, lay, tail, total: pos };
}

/** The f32 input, the metadata and the control words of one run. */
export function gpuInput(input: Float64Array): {
  f32: Float32Array;
  meta: Uint32Array;
  photons: number;
  seed: number;
  nm: number;
} {
  const o = parseOffsets(input);
  const nm = input[22];
  const f = new Float32Array(o.total + 4);
  for (let i = 0; i < o.total; i++) {
    const v = input[i];
    f[i] = Number.isFinite(v) ? v : 0;
  }
  const split = input[7];
  const zlo = input[10];
  f[7] = Number.isFinite(split) ? split : -BIG;
  f[29] = Number.isFinite(split) ? 1 : 0;
  f[10] = Number.isFinite(zlo) ? zlo : 0;
  f[11] = Number.isFinite(zlo) ? input[11] : 0;
  f[30] = Number.isFinite(zlo) ? 1 : 0;
  // largest coordinate any photon can reach, to size the nudge above one unit in the last place of f32
  let ext = Math.max(
    1,
    input[4],
    input[17],
    Math.abs(input[8]),
    Math.abs(input[9]),
  );
  for (const l of o.lay) {
    for (let k = 0; k < l.n; k++) ext = Math.max(ext, input[l.end + k]);
  }
  if (Number.isFinite(zlo))
    ext = Math.max(ext, Math.abs(input[10]), Math.abs(input[11]));
  if (Number.isFinite(split)) ext = Math.max(ext, Math.abs(split));
  f[31] = 2 ** -17 * 2 ** Math.ceil(Math.log2(ext));
  const meta = new Uint32Array(44);
  const gapSpan = o.lay.map((l) => {
    let a = Infinity;
    let b = -Infinity;
    for (let k = 0; k < l.n; k++) {
      if (input[l.kind + k] === 1) {
        a = Math.min(a, input[l.start + k]);
        b = Math.max(b, input[l.end + k]);
      }
    }
    return [Number.isFinite(a) ? a : BIG, Number.isFinite(b) ? b : -BIG];
  });
  f[o.total] = gapSpan[0][0];
  f[o.total + 1] = gapSpan[0][1];
  f[o.total + 2] = gapSpan[1][0];
  f[o.total + 3] = gapSpan[1][1];
  f[o.lay[0].start + o.lay[0].n] = 0;
  f[o.lay[1].start + o.lay[1].n] = 0;
  meta[0] = nm;
  meta[1] = o.mut;
  meta[2] = o.alb;
  meta[3] = o.gg;
  meta[4] = o.amut;
  meta.set(o.stack[0], 5);
  meta.set([o.stack[1][0], o.stack[1][1], o.stack[1][2]], 8);
  o.lay.forEach((l, i) => {
    meta.set(
      [
        l.n,
        l.term >>> 0,
        l.termR,
        l.termFlag,
        l.start,
        l.end,
        l.kind,
        l.mat,
        l.scale,
        l.loops,
      ],
      11 + 10 * i,
    );
  });
  o.tail.forEach((t, i) => {
    meta.set([t.n, t.mu, t.w, t.edge, t.cq, t.r], 31 + 6 * i);
  });
  meta[43] = o.total;
  return {
    f32: f,
    meta,
    photons: input[0],
    seed: input[1] | 0,
    nm,
  };
}

export interface GpuKernel {
  readonly instance: GPU;
  readonly adapterInfo: string;
  /** Tallies (the layout of wasm `run()`) of the photons of the prepared input. */
  tallies(input: Float64Array, threads?: number): Promise<Float64Array>;
  /**
   * Tallies and their Monte Carlo standard deviations, from the spread of the per-thread partial sums (the threads
   * trace independent photon streams; give a `threads` that divides the photon count for equal shares).
   */
  stats(
    input: Float64Array,
    threads?: number,
  ): Promise<{ sum: Float64Array; sd: Float64Array }>;
  run(prep: PreparedKernel): Promise<ReturnType<PreparedKernel['finish']>>;
  /** Per-thread partial tallies (f32, `stride` each), for debugging. */
  partials(
    input: Float64Array,
    threads: number,
  ): Promise<{ part: Float32Array; stride: number }>;
  destroy(): void;
}

interface Opts {
  /** threads per dispatch; default: about one thread per 32 photons, between 1024 and 65536 */
  threads?: number;
}

export async function createGpuKernel(
  gpu: GPU,
  opts: Opts = {},
): Promise<GpuKernel | null> {
  const adapter = await gpu.requestAdapter();
  if (!adapter) return null;
  const device = await adapter.requestDevice({
    requiredLimits: {
      maxStorageBufferBindingSize: Math.min(
        adapter.limits.maxStorageBufferBindingSize,
        1 << 28,
      ),
      maxBufferSize: Math.min(adapter.limits.maxBufferSize, 1 << 28),
    },
  });
  const info = adapter.info;
  const pipelines = new Map<number, GPUComputePipeline>();
  const pipelineFor = async (nm: number) => {
    let p = pipelines.get(nm);
    if (!p) {
      const module = device.createShaderModule({ code: wgslSource(nm) });
      const msgs = (await module.getCompilationInfo()).messages.filter(
        (m) => m.type === 'error',
      );
      if (msgs.length)
        throw new Error(
          msgs.map((m) => `${m.lineNum}:${m.linePos} ${m.message}`).join('\n'),
        );
      p = await device.createComputePipelineAsync({
        layout: 'auto',
        compute: { module, entryPoint: 'main' },
      });
      pipelines.set(nm, p);
    }
    return p;
  };
  const dispatch = async (input: Float64Array, nThreads?: number) => {
    const g = gpuInput(input);
    const { nm } = g;
    const pipeline = await pipelineFor(nm);
    const stride = tallyLength(nm);
    const threads =
      nThreads ??
      opts.threads ??
      Math.min(65536, Math.max(1024, Math.ceil(g.photons / 32 / 64) * 64));
    const mk = (size: number, usage: number) =>
      device.createBuffer({ size: Math.max(16, size), usage });
    const inpBuf = mk(
      g.f32.byteLength,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    );
    const metaBuf = mk(
      g.meta.byteLength,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    );
    const accBuf = mk(
      threads * stride * 4,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    );
    const ctlBuf = mk(16, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    const readBuf = mk(
      threads * stride * 4,
      GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    );
    device.queue.writeBuffer(inpBuf, 0, g.f32);
    device.queue.writeBuffer(metaBuf, 0, g.meta);
    device.queue.writeBuffer(
      ctlBuf,
      0,
      new Uint32Array([g.photons, threads, g.seed >>> 0, 0]),
    );
    const bind = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [inpBuf, metaBuf, accBuf, ctlBuf].map((buffer, binding) => ({
        binding,
        resource: { buffer },
      })),
    });
    const enc = device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bind);
    pass.dispatchWorkgroups(Math.ceil(threads / 64));
    pass.end();
    enc.copyBufferToBuffer(accBuf, 0, readBuf, 0, threads * stride * 4);
    device.queue.submit([enc.finish()]);
    await readBuf.mapAsync(GPUMapMode.READ);
    const part = new Float32Array(readBuf.getMappedRange().slice(0));
    readBuf.unmap();
    for (const b of [inpBuf, metaBuf, accBuf, ctlBuf, readBuf]) b.destroy();
    return { part, threads, stride };
  };
  const tallies = async (input: Float64Array, nThreads?: number) => {
    const { part, threads, stride } = await dispatch(input, nThreads);
    const out = new Float64Array(stride);
    for (let t = 0; t < threads; t++) {
      const o = t * stride;
      for (let i = 0; i < stride; i++) out[i] += part[o + i];
    }
    return out;
  };
  const stats = async (input: Float64Array, nThreads?: number) => {
    const { part, threads, stride } = await dispatch(input, nThreads);
    const sum = new Float64Array(stride);
    const sq = new Float64Array(stride);
    for (let t = 0; t < threads; t++) {
      const o = t * stride;
      for (let i = 0; i < stride; i++) {
        sum[i] += part[o + i];
        sq[i] += part[o + i] * part[o + i];
      }
    }
    // variance of the total = threads x sample variance of the partial sums
    const sd = sum.map((s, i) => {
      const v = (sq[i] - (s * s) / threads) / (threads - 1);
      return Math.sqrt(Math.max(v, 0) * threads);
    });
    return { sum, sd };
  };
  return {
    // keeps the GPU object (the Dawn instance of the Node binding) alive as long as the device is used
    instance: gpu,
    adapterInfo: JSON.stringify(info),
    tallies,
    stats,
    partials: async (input, threads) => {
      const d = await dispatch(input, threads);
      return { part: d.part, stride: d.stride };
    },
    run: async (prep) => prep.finish(await tallies(prep.input)),
    destroy: () => device.destroy(),
  };
}
