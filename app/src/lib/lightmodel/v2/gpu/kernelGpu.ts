/**
 * Matches the CPU kernel on software Vulkan (lavapipe) and on Metal (sims/gpu_equiv.sim.ts). Used by the fits through
 * `runBatch` (gpu/backend.ts); opt-in, the CPU kernel is the default.
 *
 * WebGPU host of the photon loop (kernel.wgsl.ts): takes the same flat input as the WebAssembly kernel
 * (`prepareKernel(...).input`), runs the photons on the GPU and returns the same tallies. One code path for the browser
 * (`navigator.gpu`) and Node (the `webgpu` package, see gpuNode.ts).
 *
 * Threads each trace a strided share of the photons and write f32 partial tallies; the host sums them in f64.
 */
import { tallyLength, type PreparedKernel } from '../kernel';
import type { KernelOutput } from '../types';
import { reduceWgsl, wgslSource } from './kernel.wgsl';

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
  run(prep: PreparedKernel): Promise<KernelOutput>;
  /**
   * Several runs in one go: the kernels and their reduction over the threads (compensated f32 sums) are queued on the
   * GPU together, buffers are reused, and one read-back returns every run's tallies. Deterministic for a fixed input.
   */
  batchTallies(
    inputs: Float64Array[],
    threads?: number,
  ): Promise<Float64Array[]>;
  runBatch(preps: PreparedKernel[]): Promise<KernelOutput[]>;
  /** Per-thread partial tallies (f32, `stride` each), for debugging. */
  partials(
    input: Float64Array,
    threads: number,
  ): Promise<{ part: Float32Array; stride: number }>;
  destroy(): void;
}

interface Opts {
  /** threads per dispatch; default: photons / photonsPerThread, between 1024 and 65536 */
  threads?: number;
  /** photons traced by each thread (default 4; 32 took twice as long per fit pass on Metal, 1 is 10 % faster): fewer keep the GPU's cores busy on small runs */
  photonsPerThread?: number;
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
    const threads = threadsFor(g.photons, nThreads);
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
  const threadsFor = (photons: number, nThreads?: number) =>
    nThreads ??
    opts.threads ??
    Math.min(
      65536,
      Math.max(
        1024,
        Math.ceil(photons / (opts.photonsPerThread ?? 4) / 64) * 64,
      ),
    );
  // Batch path: grow-only buffers reused from batch to batch; one thread-sum pass per run, one read-back per chunk.
  const align = Math.max(
    device.limits.minStorageBufferOffsetAlignment,
    device.limits.minUniformBufferOffsetAlignment,
    16,
  );
  const up = (n: number) => Math.ceil(n / align) * align;
  const CHUNK = 32;
  let reducePipe: GPUComputePipeline | undefined;
  const pool = new Map<string, { buf: GPUBuffer; size: number }>();
  const buffer = (name: string, size: number, usage: number) => {
    const want = Math.max(16, size);
    const have = pool.get(name);
    if (have && have.size >= want) return have.buf;
    have?.buf.destroy();
    const buf = device.createBuffer({ size: want, usage });
    pool.set(name, { buf, size: want });
    return buf;
  };
  const batchOne = async (
    inputs: Float64Array[],
    nThreads?: number,
  ): Promise<Float64Array[]> => {
    reducePipe ??= await device.createComputePipelineAsync({
      layout: 'auto',
      compute: {
        module: device.createShaderModule({ code: reduceWgsl() }),
        entryPoint: 'main',
      },
    });
    const gs = inputs.map(gpuInput);
    const pipes = await Promise.all(gs.map((g) => pipelineFor(g.nm)));
    const th = gs.map((g) => threadsFor(g.photons, nThreads));
    const strides = gs.map((g) => tallyLength(g.nm));
    const inOff: number[] = [];
    const metaOff: number[] = [];
    let inBytes = 0;
    let metaBytes = 0;
    gs.forEach((g) => {
      inOff.push(inBytes);
      inBytes += up(g.f32.byteLength);
      metaOff.push(metaBytes);
      metaBytes += up(g.meta.byteLength);
    });
    const inAll = new Uint8Array(inBytes);
    const metaAll = new Uint8Array(metaBytes);
    const ctlAll = new Uint32Array((align / 4) * gs.length);
    const rctlAll = new Uint32Array((align / 4) * gs.length);
    const outOff: number[] = [];
    let outN = 0;
    gs.forEach((g, i) => {
      inAll.set(
        new Uint8Array(g.f32.buffer, g.f32.byteOffset, g.f32.byteLength),
        inOff[i],
      );
      metaAll.set(
        new Uint8Array(g.meta.buffer, g.meta.byteOffset, g.meta.byteLength),
        metaOff[i],
      );
      ctlAll.set([g.photons, th[i], g.seed >>> 0, 0], (align / 4) * i);
      outOff.push(outN);
      rctlAll.set([th[i], strides[i], outN, 0], (align / 4) * i);
      outN += strides[i];
    });
    const maxAcc = Math.max(...th.map((t, i) => t * strides[i])) * 4;
    const S = GPUBufferUsage.STORAGE;
    const inBuf = buffer('in', inBytes, S | GPUBufferUsage.COPY_DST);
    const metaBuf = buffer('meta', metaBytes, S | GPUBufferUsage.COPY_DST);
    const ctlBuf = buffer(
      'ctl',
      ctlAll.byteLength,
      GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    );
    const rctlBuf = buffer(
      'rctl',
      rctlAll.byteLength,
      GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    );
    const accBuf = buffer('acc', maxAcc, S);
    const outBuf = buffer('out', outN * 8, S | GPUBufferUsage.COPY_SRC);
    const readBuf = buffer(
      'read',
      outN * 8,
      GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    );
    device.queue.writeBuffer(inBuf, 0, inAll);
    device.queue.writeBuffer(metaBuf, 0, metaAll);
    device.queue.writeBuffer(ctlBuf, 0, ctlAll);
    device.queue.writeBuffer(rctlBuf, 0, rctlAll);
    const enc = device.createCommandEncoder();
    const pass = enc.beginComputePass();
    gs.forEach((g, i) => {
      const bind = device.createBindGroup({
        layout: pipes[i].getBindGroupLayout(0),
        entries: [
          {
            binding: 0,
            resource: {
              buffer: inBuf,
              offset: inOff[i],
              size: g.f32.byteLength,
            },
          },
          {
            binding: 1,
            resource: {
              buffer: metaBuf,
              offset: metaOff[i],
              size: g.meta.byteLength,
            },
          },
          {
            binding: 2,
            resource: { buffer: accBuf, size: th[i] * strides[i] * 4 },
          },
          {
            binding: 3,
            resource: { buffer: ctlBuf, offset: align * i, size: 16 },
          },
        ],
      });
      pass.setPipeline(pipes[i]);
      pass.setBindGroup(0, bind);
      pass.dispatchWorkgroups(Math.ceil(th[i] / 64));
      const rbind = device.createBindGroup({
        layout: reducePipe!.getBindGroupLayout(0),
        entries: [
          {
            binding: 0,
            resource: { buffer: accBuf, size: th[i] * strides[i] * 4 },
          },
          { binding: 1, resource: { buffer: outBuf } },
          {
            binding: 2,
            resource: { buffer: rctlBuf, offset: align * i, size: 16 },
          },
        ],
      });
      pass.setPipeline(reducePipe!);
      pass.setBindGroup(0, rbind);
      pass.dispatchWorkgroups(strides[i]);
    });
    pass.end();
    enc.copyBufferToBuffer(outBuf, 0, readBuf, 0, outN * 8);
    device.queue.submit([enc.finish()]);
    await readBuf.mapAsync(GPUMapMode.READ, 0, outN * 8);
    const flat = new Float32Array(readBuf.getMappedRange(0, outN * 8).slice(0));
    readBuf.unmap();
    return gs.map((_, i) => {
      const t = new Float64Array(strides[i]);
      for (let k = 0; k < strides[i]; k++)
        t[k] = flat[(outOff[i] + k) * 2] + flat[(outOff[i] + k) * 2 + 1];
      return t;
    });
  };
  let queue: Promise<unknown> = Promise.resolve();
  const batchTallies = (inputs: Float64Array[], nThreads?: number) => {
    const job = async () => {
      const out: Float64Array[] = [];
      for (let i = 0; i < inputs.length; i += CHUNK)
        out.push(...(await batchOne(inputs.slice(i, i + CHUNK), nThreads)));
      return out;
    };
    const p = queue.then(job, job);
    queue = p.catch(() => undefined);
    return p;
  };
  const tallies = async (input: Float64Array, nThreads?: number) =>
    (await batchTallies([input], nThreads))[0];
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
    batchTallies,
    run: async (prep) => prep.finish(await tallies(prep.input)),
    runBatch: async (preps) => {
      const t = await batchTallies(preps.map((p) => p.input));
      return preps.map((p, i) => p.finish(t[i]));
    },
    destroy: () => {
      for (const b of pool.values()) b.buf.destroy();
      device.destroy();
    },
  };
}
