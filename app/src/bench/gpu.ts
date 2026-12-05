// GPU benchmark page (M1 of project/research/gpu-acceleration.md). One button: detects WebGPU, runs the reference
// cases of kernel_v2_ref.json on the GPU (benchmark's own WGSL copy, EPS 1e-5 mm) and on the shipped CPU kernel in a
// worker pool of navigator.hardwareConcurrency workers, then reports parity and photons/s. No network calls.
import fixture from '../../tests/fixtures/kernel_v2_ref.json';
import CpuWorker from './cpu.worker?worker&inline';
import type { CaseJson, CpuJob, CpuResult } from './cpu.worker';
import { GpuBench, launchThreads, queueSetting, type Variant } from './gpuHost';
import { queueUtilisation, threadUtilisation } from './laneModel';

const VARIANTS: Variant[] = ['thread', 'queue'];
const VNAME: Record<Variant, string> = {
  thread: 'one photon per thread',
  queue: 'shared queue',
};

const SEED0 = 7000;
const $ = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const q = new URLSearchParams(location.search);
// ?photons=N&seeds=S&budget=seconds are for testing; the defaults size the run to about 5 minutes
const fixedPhotons = q.has('photons') ? Number(q.get('photons')) : 0;
const seedsN = Number(q.get('seeds') ?? 4);
const budgetS = Number(q.get('budget') ?? 60);
if (q.has('qlane')) queueSetting.perLane = Number(q.get('qlane'));

const ported = (fixture.cases as unknown as CaseJson[]).filter(
  (c) => !c.geometry.window && !('zSplit' in c.geometry.backing),
);

let cancelled = false;
const log = (s: string) => {
  $('log').textContent += `${s}\n`;
};
const setStatus = (s: string, frac?: number) => {
  $('status').textContent = s;
  const bar = $<HTMLProgressElement>('bar');
  bar.hidden = false;
  if (frac !== undefined) bar.value = frac;
};

class Cancelled extends Error {}
const check = () => {
  if (cancelled) throw new Cancelled('cancelled');
};

async function cpuBatch(
  jobs: { c: CaseJson; photons: number; seed: number }[],
  nThreads: number,
  label: string,
  p0: number,
  p1: number,
) {
  const results: CpuResult[] = new Array(jobs.length);
  const workers = Array.from({ length: nThreads }, () => new CpuWorker());
  let next = 0;
  let done = 0;
  const t0 = performance.now();
  try {
    await new Promise<void>((resolve, reject) => {
      const feed = (w: Worker) => {
        if (cancelled) return reject(new Cancelled('cancelled'));
        if (next >= jobs.length) {
          if (done === jobs.length) resolve();
          return;
        }
        const id = next++;
        const m: CpuJob = { id, ...jobs[id] };
        w.postMessage(m);
      };
      for (const w of workers) {
        w.onmessage = (e: MessageEvent<CpuResult>) => {
          results[e.data.id] = e.data;
          done++;
          setStatus(
            `${label}: ${done} of ${jobs.length}`,
            p0 + ((p1 - p0) * done) / jobs.length,
          );
          feed(w);
        };
        w.onerror = (e) => reject(new Error(`CPU worker failed: ${e.message}`));
        feed(w);
      }
    });
  } finally {
    for (const w of workers) w.terminate();
  }
  return { results, ms: performance.now() - t0 };
}

const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;

async function main() {
  cancelled = false;
  $('log').textContent = '';
  $('out').hidden = true;
  const nThreads = Math.max(1, navigator.hardwareConcurrency || 1);
  const res: Record<string, unknown> = {
    page: 'gpu-benchmark-m1-queue',
    date: new Date().toISOString(),
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    cpuThreads: nThreads,
  };
  setStatus('Looking for WebGPU...', 0);
  const g = await GpuBench.create();
  const gpu = typeof g === 'string' ? null : g;
  res.webgpu = gpu
    ? { available: true, adapter: gpu.info }
    : { available: false, reason: g };
  log(
    gpu
      ? `GPU: ${gpu.info.vendor} ${gpu.info.architecture} ${gpu.info.device} ${gpu.info.description}${gpu.info.isFallback ? ' (software adapter)' : ''}`
      : `No WebGPU: ${g as string}`,
  );
  log(`CPU threads: ${nThreads}`);

  // size the run: photons per kernel run so the CPU batch takes about `budgetS` seconds and the GPU batch at most
  // about 1.5 times that
  let photons = fixedPhotons;
  const nJobs = ported.length * seedsN;
  if (!photons) {
    setStatus('Timing a short run to size the test...', 0.02);
    const probeN = 20000;
    const probe = await cpuBatch(
      ported.map((c) => ({ c, photons: probeN, seed: SEED0 })),
      nThreads,
      'Sizing (CPU)',
      0.02,
      0.05,
    );
    const cpuRate = (ported.length * probeN) / (probe.ms / 1000);
    photons = (cpuRate * budgetS) / nJobs;
    if (gpu) {
      // slowest variant sets the size, so both finish within about 0.9 x the budget
      let gpuRate = Infinity;
      for (const v of VARIANTS) {
        await gpu.run(ported[0], probeN, SEED0, 32768, v);
        const t1 = performance.now();
        for (const c of ported) await gpu.run(c, probeN, SEED0, 32768, v);
        gpuRate = Math.min(
          gpuRate,
          (ported.length * probeN) / ((performance.now() - t1) / 1000),
        );
      }
      photons = Math.min(photons, (gpuRate * budgetS * 0.9) / nJobs);
    }
    photons = Math.round(Math.min(2e6, Math.max(20000, photons)) / 1000) * 1000;
  }
  res.photonsPerRun = photons;
  res.seedsPerCase = seedsN;
  log(
    `${ported.length} reference cases x ${seedsN} seeds x ${photons} photons per run`,
  );
  check();

  const jobs = ported.flatMap((c) =>
    Array.from({ length: seedsN }, (_, s) => ({ c, photons, seed: SEED0 + s })),
  );
  const cpu = await cpuBatch(jobs, nThreads, 'CPU run', 0.05, gpu ? 0.3 : 0.95);
  const cpuPhotonsPerS = (jobs.length * photons) / (cpu.ms / 1000);
  const cpuStepsPerS =
    cpu.results.reduce((a, r) => a + r.steps, 0) / (cpu.ms / 1000);
  log(
    `CPU: ${(cpu.ms / 1000).toFixed(1)} s, ${(cpuPhotonsPerS / 1e6).toFixed(2)} M photons/s on ${nThreads} threads`,
  );
  res.cpu = {
    seconds: cpu.ms / 1000,
    photonsPerSecond: cpuPhotonsPerS,
    stepsPerSecond: cpuStepsPerS,
  };
  check();

  type CaseRow = {
    name: string;
    cpuMean: number;
    gpuMean?: number;
    ref: number;
    zGpuVsCpu?: number;
    zCpuVsRef: number;
    zGpuVsRef?: number;
    cpuMs: number;
    gpuMs?: number;
    queue?: {
      mean: number;
      ms: number;
      zVsCpu: number;
      zVsRef: number;
    };
  };
  const rows: CaseRow[] = [];
  const cpuOf = (ci: number) =>
    cpu.results.slice(ci * seedsN, (ci + 1) * seedsN);
  const gpuMs: Record<Variant, number> = { thread: 0, queue: 0 };
  const gpuSteps: Record<Variant, number> = { thread: 0, queue: 0 };
  const gpuSlots: Record<Variant, number> = { thread: 0, queue: 0 };
  const peaks: Partial<
    Record<
      Variant,
      {
        photons: number;
        seconds: number;
        photonsPerSecond: number;
        stepsPerSecond: number;
        case: string;
      }
    >
  > = {};
  for (let ci = 0; ci < ported.length; ci++) {
    const c = ported[ci];
    const cr = cpuOf(ci);
    const cMean = mean(cr.map((r) => r.value));
    const cVar = mean(cr.map((r) => r.variance)) / seedsN;
    const row: CaseRow = {
      name: c.name,
      cpuMean: cMean,
      ref: c.ref.value,
      zCpuVsRef: (cMean - c.ref.value) / Math.sqrt(cVar + c.ref.se ** 2),
      cpuMs: mean(cr.map((r) => r.ms)),
    };
    if (gpu) {
      for (const v of VARIANTS) {
        const vals: number[] = [];
        const vars: number[] = [];
        const t0 = performance.now();
        for (let s = 0; s < seedsN; s++) {
          check();
          const o = await gpu.run(c, photons, SEED0 + s, 32768, v);
          vals.push(o.value);
          vars.push(o.variance);
          gpuSteps[v] += o.steps;
          gpuSlots[v] += o.slots;
          if (s === 0)
            log(
              `  ${c.name} ${v}: lanes busy ${((100 * o.steps) / o.slots).toFixed(0)} %, ${(o.steps / photons).toFixed(0)} steps per photon`,
            );
          setStatus(
            `GPU run (${VNAME[v]}): ${ci * seedsN + s + 1} of ${jobs.length}`,
            0.3 +
              (0.25 * (ci * seedsN + s + 1)) / jobs.length +
              (v === 'queue' ? 0.25 : 0),
          );
        }
        const dt = performance.now() - t0;
        gpuMs[v] += dt;
        const gMean = mean(vals);
        const gVar = mean(vars) / seedsN;
        const zc = (gMean - cMean) / Math.sqrt(gVar + cVar);
        const zr = (gMean - c.ref.value) / Math.sqrt(gVar + c.ref.se ** 2);
        if (v === 'thread') {
          row.gpuMean = gMean;
          row.gpuMs = dt / seedsN;
          row.zGpuVsCpu = zc;
          row.zGpuVsRef = zr;
        } else
          row.queue = { mean: gMean, ms: dt / seedsN, zVsCpu: zc, zVsRef: zr };
      }
    }
    rows.push(row);
  }
  res.cases = rows;

  if (gpu) {
    const per: Record<string, unknown> = {};
    for (const v of VARIANTS) {
      const pps = (jobs.length * photons) / (gpuMs[v] / 1000);
      per[v] = {
        seconds: gpuMs[v] / 1000,
        photonsPerSecond: pps,
        stepsPerSecond: gpuSteps[v] / (gpuMs[v] / 1000),
        steps: gpuSteps[v],
        laneUtilisation: gpuSteps[v] / gpuSlots[v],
      };
      log(
        `GPU, ${VNAME[v]}: ${(gpuMs[v] / 1000).toFixed(1)} s, ${(pps / 1e6).toFixed(2)} M photons/s, ${(gpuSteps[v] / (gpuMs[v] / 1000) / 1e6).toFixed(0)} M steps/s, lanes busy ${((100 * gpuSteps[v]) / gpuSlots[v]).toFixed(0)} %`,
      );
    }
    // lane use modelled from the measured steps of every photon: hardware independent (a software GPU runs the
    // lanes one after another, so the in-kernel busy figure above only means something on a real GPU)
    const mp = Math.min(photons, 50000);
    const model: Record<Variant, { steps: number; slots: number }> = {
      thread: { steps: 0, slots: 0 },
      queue: { steps: 0, slots: 0 },
    };
    for (const c of ported) {
      check();
      for (const v of VARIANTS) {
        const o = await gpu.run(c, mp, SEED0, 32768, v, true);
        const ps = o.photonSteps!;
        let tot = 0;
        for (let i = 0; i < ps.length; i++) tot += ps[i];
        const th = launchThreads(mp, 32768, v);
        const u =
          v === 'thread'
            ? threadUtilisation(ps, th)
            : queueUtilisation(ps, Math.ceil(mp / th) * 64);
        model[v].steps += tot;
        model[v].slots += tot / u;
      }
    }
    for (const v of VARIANTS) {
      (per[v] as Record<string, number>).modelledLaneUtilisation =
        model[v].steps / model[v].slots;
      log(
        `Modelled lane use, ${VNAME[v]}: ${((100 * model[v].steps) / model[v].slots).toFixed(0)} %`,
      );
    }
    res.gpu = per;
    // peak: one big dispatch, to see the speed with the GPU kept busy (limited to about 20 s on this GPU)
    const c = ported.find((x) => x.name === 'wall90_mirror') ?? ported[0];
    for (const v of VARIANTS) {
      setStatus(`GPU peak speed (${VNAME[v]})...`, v === 'thread' ? 0.8 : 0.9);
      let n = photons * 4;
      let best = 0;
      for (let k = 0; k < 3; k++) {
        check();
        const o = await gpu.run(c, n, SEED0, 131072, v);
        const rate = n / (o.ms / 1000);
        if (rate > best) {
          best = rate;
          peaks[v] = {
            photons: n,
            seconds: o.ms / 1000,
            photonsPerSecond: rate,
            stepsPerSecond: o.steps / (o.ms / 1000),
            case: c.name,
          };
        }
        if (o.ms > 6000) break;
        n *= 4;
      }
      log(
        `GPU peak, ${VNAME[v]}: ${((peaks[v]?.photonsPerSecond ?? 0) / 1e6).toFixed(2)} M photons/s`,
      );
    }
    res.gpuPeak = peaks;
  }

  // parity, per variant
  const parityOf = (
    get: (r: CaseRow) => [number | undefined, number | undefined],
  ) => {
    const zs = rows
      .map((r) => get(r)[0])
      .filter((z): z is number => z !== undefined);
    const zRef = rows
      .map((r) => get(r)[1])
      .filter((z): z is number => z !== undefined);
    const maxZ = zs.length ? Math.max(...zs.map(Math.abs)) : NaN;
    return {
      rmsZ: zs.length ? Math.sqrt(mean(zs.map((z) => z * z))) : NaN,
      maxAbsZ: maxZ,
      pass: zs.length > 0 && maxZ < 4,
      rmsZGpuVsReference: zRef.length
        ? Math.sqrt(mean(zRef.map((z) => z * z)))
        : null,
      maxAbsZGpuVsReference: zRef.length
        ? Math.max(...zRef.map(Math.abs))
        : null,
    };
  };
  res.parity = {
    rule: 'every |z| < 4, z = (GPU mean - CPU mean) / combined standard error, same seeds',
    rmsZCpuVsReference: Math.sqrt(mean(rows.map((r) => r.zCpuVsRef ** 2))),
    thread: parityOf((r) => [r.zGpuVsCpu, r.zGpuVsRef]),
    queue: parityOf((r) => [r.queue?.zVsCpu, r.queue?.zVsRef]),
  };

  const text = summary(res, gpu !== null);
  res.summary = text;
  $('text').textContent = text;
  $('out').hidden = false;
  setStatus('Done.', 1);
  (window as unknown as { benchResult: unknown }).benchResult = res;
  $('dl').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(res, null, 2)], { type: 'application/json' }),
    );
    a.download = 'gpu-benchmark.json';
    a.click();
  };
  $('copy').onclick = () => {
    void navigator.clipboard
      .writeText(text)
      .then(() => ($('copy').textContent = 'Copied'))
      .catch(() => {
        const r = document.createRange();
        r.selectNodeContents($('text'));
        getSelection()?.removeAllRanges();
        getSelection()?.addRange(r);
        $('copy').textContent = 'Select and copy by hand';
      });
  };
}

function summary(res: Record<string, unknown>, haveGpu: boolean): string {
  const cpu = res.cpu as { photonsPerSecond: number; seconds: number };
  const w = res.webgpu as {
    adapter?: {
      vendor: string;
      architecture: string;
      device: string;
      description: string;
      isFallback: boolean;
    };
    reason?: string;
  };
  const lines: string[] = ['GPU speed test result'];
  lines.push(`Browser: ${String(res.userAgent)}`);
  lines.push(`Processor threads: ${String(res.cpuThreads)}`);
  const M = (x: number) => `${(x / 1e6).toFixed(2)} million`;
  if (!haveGpu) {
    lines.push('Graphics card: not usable from this browser.');
    lines.push(`Reason: ${w.reason ?? ''}`);
    lines.push(
      `Processor speed: ${M(cpu.photonsPerSecond)} photons per second.`,
    );
    lines.push(
      'The GPU comparison could not be made on this browser. Try Chrome or Edge, up to date.',
    );
    return lines.join('\n');
  }
  const a = w.adapter!;
  const name = [a.vendor, a.architecture, a.device, a.description]
    .filter(Boolean)
    .join(' ');
  lines.push(
    `Graphics card: ${name || 'unknown'}${a.isFallback ? ' (software emulation, not a real GPU)' : ''}`,
  );
  type V = {
    photonsPerSecond: number;
    stepsPerSecond: number;
    laneUtilisation: number;
    modelledLaneUtilisation: number;
  };
  const gpu = res.gpu as Record<Variant, V>;
  const peak = res.gpuPeak as Partial<Record<Variant, V>>;
  const par = res.parity as Record<
    Variant,
    { pass: boolean; maxAbsZ: number; rmsZ: number }
  >;
  lines.push(
    `Processor speed: ${M(cpu.photonsPerSecond)} photons per second (all ${String(res.cpuThreads)} threads).`,
  );
  const times = (r: number) =>
    r >= 1
      ? `${r.toFixed(1)} times faster`
      : `${(1 / r).toFixed(1)} times SLOWER`;
  for (const v of VARIANTS) {
    const g = gpu[v];
    lines.push(
      `Graphics card, ${VNAME[v]}: ${M(g.photonsPerSecond)} photons per second (${M(g.stepsPerSecond)} simulation steps per second), ${times(g.photonsPerSecond / cpu.photonsPerSecond)} than the processor. Lanes busy, modelled from the measured step counts: ${(100 * g.modelledLaneUtilisation).toFixed(0)} %; counted inside the kernel on this card: ${(100 * g.laneUtilisation).toFixed(0)} %.`,
    );
    const pk = peak[v];
    if (pk)
      lines.push(
        `  With one very large job: ${M(pk.photonsPerSecond)} photons per second (${times(pk.photonsPerSecond / cpu.photonsPerSecond)} than the processor).`,
      );
  }
  lines.push(
    `The shared queue is ${(gpu.queue.photonsPerSecond / gpu.thread.photonsPerSecond).toFixed(2)} times the speed of one photon per thread.`,
  );
  for (const v of VARIANTS)
    lines.push(
      `Results agree with the processor, ${VNAME[v]}: ${par[v].pass ? 'PASS' : 'FAIL'} (largest difference ${par[v].maxAbsZ.toFixed(1)} standard errors; the limit is 4).`,
    );
  if (a.isFallback)
    lines.push(
      'Note: this is a software GPU. The speed says nothing about a real graphics card.',
    );
  lines.push(
    `Sample: ${String(res.photonsPerRun)} photons per run, ${String(res.seedsPerCase)} runs for each of 9 test cases.`,
  );
  return lines.join('\n');
}

$('start').onclick = () => {
  $<HTMLButtonElement>('start').disabled = true;
  $<HTMLButtonElement>('cancel').disabled = false;
  main()
    .catch((e: unknown) => {
      if (e instanceof Cancelled) setStatus('Cancelled.');
      else {
        setStatus('The test stopped with an error.');
        $('status').className = 'bad';
        log(String(e instanceof Error ? (e.stack ?? e.message) : e));
      }
    })
    .finally(() => {
      $<HTMLButtonElement>('start').disabled = false;
      $<HTMLButtonElement>('cancel').disabled = true;
    });
};
$('cancel').onclick = () => {
  cancelled = true;
};
