// WebGPU host of the benchmark page. Port of project/research/gpu-spike/host.js (buffers, dispatch, f64 final sums)
// in TypeScript. The shader is the benchmark's own copy of the spike kernel (kernel1d.wgsl) with its EPS of 1e-5 mm
// (a uniform): the shipped kernel.ts keeps 1e-9 and is not changed by this page.
import wgsl from './kernel1d.wgsl?raw';
import type { CaseJson } from './cpu.worker';

const COSC = Math.cos((19.47 * Math.PI) / 180);
// GPUBufferUsage / GPUMapMode constants (not in the TypeScript DOM lib)
const U_MAP_READ = 1;
const U_COPY_SRC = 4;
const U_COPY_DST = 8;
const U_UNIFORM = 64;
const U_STORAGE = 128;
const MAP_READ = 1;

type Backing = Record<string, unknown> & { kind: string };
interface Reg {
  start: number;
  stop: number;
  kind: number;
  mat: number;
  scale: number;
}

function compileLayout(backing: Backing, depth: number) {
  const regs: Reg[] = [{ start: 0, stop: depth, kind: 0, mat: 0, scale: 1 }];
  let pos = depth;
  const push = (len: number, kind: number, mat: number, scale: number) => {
    regs.push({ start: pos, stop: pos + len, kind, mat, scale });
    pos += len;
  };
  let b = backing;
  let term = 1;
  let termR = 0;
  for (let guard = 0; guard < 32; guard++) {
    if (b.kind === 'mirror') {
      term = 0;
      termR = (b.r as number | undefined) ?? 1;
      break;
    }
    if (b.kind === 'escape') break;
    if (b.kind === 'lambert') {
      term = 2;
      termR = b.r as number;
      break;
    }
    if (b.kind === 'solid') {
      push(b.thickness as number, 2, b.material as number, 1);
    } else if (b.kind === 'cavity') {
      push(b.gap as number, 1, 0, 0);
      push((b.farWall as { depth: number }).depth, 3, 0, 1);
    } else {
      push(b.thickness as number, 3, 0, b.density as number);
    }
    b = b.then as Backing;
  }
  return { regs, term, termR };
}

// Rng(seed).random() of mc.ts (32-bit): the photon-stream base, as the CPU kernel derives it
function baseOf(seed: number): number {
  let x = seed | 0;
  const sm = () => {
    x = (x + 0x9e3779b9) | 0;
    let z = x ^ (x >>> 16);
    z = Math.imul(z, 0x21f0aaad);
    z ^= z >>> 15;
    z = Math.imul(z, 0x735a2d97);
    return (z ^ (z >>> 15)) | 0;
  };
  sm();
  const s1 = sm();
  sm();
  sm();
  let m = Math.imul(s1, 5);
  m = (m << 7) | (m >>> 25);
  const r = Math.imul(m, 9);
  return r | 0;
}

export interface GpuInfo {
  vendor: string;
  architecture: string;
  device: string;
  description: string;
  isFallback: boolean;
  features: string[];
  limits: Record<string, number>;
}

/** Photons each lane of the shared queue should pull on average (fewer lanes are launched when photons are few). */
export const queueSetting = { perLane: 32 };

export type Variant = 'thread' | 'queue';

/** Lanes actually launched: the queue never gets fewer than `queueSetting.perLane` photons per lane on average. */
export function launchThreads(photons: number, threads: number, v: Variant) {
  if (v === 'thread') return threads;
  return Math.max(
    64,
    Math.min(threads, Math.floor(photons / queueSetting.perLane / 64) * 64),
  );
}

export interface GpuRun {
  value: number;
  variance: number;
  ms: number;
  /** Photon steps summed over all lanes (atomic counters in the kernel). */
  steps: number;
  /** Lane slots the workgroups occupied: 64 x the longest lane, per workgroup. steps / slots = lane utilisation. */
  slots: number;
  /** Steps of every photon (index order), only when run with `record`. */
  photonSteps?: Uint32Array;
}

export class GpuBench {
  private readonly device: GPUDevice;
  private readonly pipelines: Record<Variant, GPUComputePipeline>;
  readonly info: GpuInfo;
  private constructor(
    device: GPUDevice,
    pipelines: Record<Variant, GPUComputePipeline>,
    info: GpuInfo,
  ) {
    this.device = device;
    this.pipelines = pipelines;
    this.info = info;
  }

  /** Returns a ready host, or the plain reason it is unavailable. */
  static async create(): Promise<GpuBench | string> {
    const nav = navigator as Navigator & { gpu?: GPU };
    if (!nav.gpu)
      return 'This browser does not offer WebGPU (navigator.gpu is missing).';
    let adapter: GPUAdapter | null;
    try {
      adapter = await nav.gpu.requestAdapter();
    } catch (e) {
      return `WebGPU adapter request failed: ${String(e)}`;
    }
    if (!adapter)
      return 'WebGPU exists, but the browser found no usable GPU adapter.';
    let device: GPUDevice;
    try {
      device = await adapter.requestDevice();
    } catch (e) {
      return `The GPU device could not be opened: ${String(e)}`;
    }
    const module = device.createShaderModule({ code: wgsl });
    const ci = await module.getCompilationInfo();
    const errs = ci.messages.filter((m) => m.type === 'error');
    if (errs.length)
      return `The GPU kernel did not compile: ${errs.map((m) => `${m.lineNum}:${m.linePos} ${m.message}`).join('; ')}`;
    const make = (entryPoint: string) =>
      device.createComputePipeline({
        layout: 'auto',
        compute: { module, entryPoint },
      });
    const pipelines = { thread: make('main'), queue: make('main_queue') };
    const ai = adapter.info;
    const limits: Record<string, number> = {};
    for (const k of [
      'maxComputeInvocationsPerWorkgroup',
      'maxComputeWorkgroupSizeX',
      'maxComputeWorkgroupsPerDimension',
      'maxStorageBufferBindingSize',
      'maxBufferSize',
      'maxComputeWorkgroupStorageSize',
    ])
      limits[k] = (device.limits as unknown as Record<string, number>)[k];
    const info: GpuInfo = {
      vendor: ai.vendor,
      architecture: ai.architecture,
      device: ai.device,
      description: ai.description,
      isFallback: Boolean(
        (ai as unknown as { isFallbackAdapter?: boolean }).isFallbackAdapter ??
          (adapter as unknown as { isFallbackAdapter?: boolean })
            .isFallbackAdapter,
      ),
      features: [...adapter.features],
      limits,
    };
    return new GpuBench(device, pipelines, info);
  }

  /**
   * One reference case, one seed. `threads` is a multiple of 64. The shared queue gives each lane at least about 32
   * photons to pull (fewer lanes than `threads` when there are few photons), so the queue can even out the tail.
   */
  async run(
    c: CaseJson,
    photons: number,
    seed: number,
    threads = 32768,
    variant: Variant = 'thread',
    record = false,
  ): Promise<GpuRun> {
    const { device } = this;
    const pipeline = this.pipelines[variant];
    threads = launchThreads(photons, threads, variant);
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
    const lay = compileLayout(geo.backing as unknown as Backing, geo.depth);
    let mumax = 60;
    for (const m of c.materials.mut) mumax = Math.max(mumax, m);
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
        1e-5,
        0,
        0,
      ],
      8,
    );
    U.set([0, perThread, threads, record ? 1 : 0], 24);
    const made: GPUBuffer[] = [];
    const buf = (data: Uint8Array | Float32Array, usage: number) => {
      const b = device.createBuffer({
        size: Math.max(16, data.byteLength),
        usage: usage | U_COPY_DST,
      });
      device.queue.writeBuffer(
        b,
        0,
        data as unknown as AllowSharedBufferSource,
      );
      made.push(b);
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
    const subs = (s: { mat: number[]; zend: number[] }) => {
      const ab = new ArrayBuffer(8 * s.mat.length);
      s.mat.forEach((m, i) => {
        new Float32Array(ab, 8 * i, 1)[0] = s.zend[i];
        new Uint32Array(ab, 8 * i + 4, 1)[0] = m;
      });
      return new Uint8Array(ab);
    };
    const out = device.createBuffer({
      size: nWg * 5 * 4,
      usage: U_STORAGE | U_COPY_SRC,
    });
    const read = device.createBuffer({
      size: nWg * 5 * 4,
      usage: U_MAP_READ | U_COPY_DST,
    });
    const cnt = device.createBuffer({
      size: nWg * 2 * 4,
      usage: U_STORAGE | U_COPY_SRC,
    });
    const cntRead = device.createBuffer({
      size: nWg * 2 * 4,
      usage: U_MAP_READ | U_COPY_DST,
    });
    const psBytes = record ? photons * 4 : 16;
    const ps = device.createBuffer({
      size: psBytes,
      usage: U_STORAGE | U_COPY_SRC,
    });
    const psRead = device.createBuffer({
      size: psBytes,
      usage: U_MAP_READ | U_COPY_DST,
    });
    made.push(out, read, cnt, cntRead, ps, psRead);
    const bind = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        buf(new Uint8Array(u), U_UNIFORM),
        buf(mats, U_STORAGE),
        buf(new Uint8Array(rb), U_STORAGE),
        buf(subs(stack), U_STORAGE),
        buf(subs(farStack), U_STORAGE),
        out,
        cnt,
        ps,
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
    enc.copyBufferToBuffer(cnt, 0, cntRead, 0, nWg * 2 * 4);
    if (record) enc.copyBufferToBuffer(ps, 0, psRead, 0, psBytes);
    device.queue.submit([enc.finish()]);
    await read.mapAsync(MAP_READ);
    await cntRead.mapAsync(MAP_READ);
    const p = new Float32Array(read.getMappedRange().slice(0));
    const cc = new Uint32Array(cntRead.getMappedRange().slice(0));
    let photonSteps: Uint32Array | undefined;
    if (record) {
      await psRead.mapAsync(MAP_READ);
      photonSteps = new Uint32Array(psRead.getMappedRange().slice(0));
      psRead.unmap();
    }
    read.unmap();
    cntRead.unmap();
    let steps = 0;
    let slots = 0;
    for (let i = 0; i < cc.length; i += 2) {
      steps += cc[i];
      slots += cc[i + 1];
    }
    const ms = performance.now() - t0;
    for (const b of made) b.destroy();
    const s = [0, 0, 0, 0, 0];
    for (let i = 0; i < p.length; i++) s[i % 5] += p[i];
    const [tot, norm, sWW, sWG, sGG] = s;
    const nrm = Math.max(norm, 1e-12);
    const value = tot / nrm;
    const variance = Math.max(
      (sWW - 2 * value * sWG + value * value * sGG) / (nrm * nrm),
      0,
    );
    return { value, variance, ms, steps, slots, photonSteps };
  }
}
