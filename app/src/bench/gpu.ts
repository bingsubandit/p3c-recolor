// GPU benchmark page (M1 of project/research/gpu-acceleration.md). One button: detects WebGPU, runs the reference
// cases of kernel_v2_ref.json on the GPU (benchmark's own WGSL copy, EPS 1e-5 mm) and on the shipped CPU kernel in a
// worker pool of navigator.hardwareConcurrency workers, then reports parity and photons/s. No network calls.
import fixture from '../../tests/fixtures/kernel_v2_ref.json';
import CpuWorker from './cpu.worker?worker&inline';
import type { CaseJson, CpuJob, CpuResult } from './cpu.worker';
import { GpuBench } from './gpuHost';

const SEED0 = 7000;
const $ = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const q = new URLSearchParams(location.search);
// ?photons=N&seeds=S&budget=seconds are for testing; the defaults size the run to about 5 minutes
const fixedPhotons = q.has('photons') ? Number(q.get('photons')) : 0;
const seedsN = Number(q.get('seeds') ?? 4);
const budgetS = Number(q.get('budget') ?? 60);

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
    page: 'gpu-benchmark-m1',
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
      const t0 = performance.now();
      await gpu.run(ported[0], probeN, SEED0);
      const t1 = performance.now();
      for (const c of ported) await gpu.run(c, probeN, SEED0);
      const gpuRate =
        (ported.length * probeN) / ((performance.now() - t1) / 1000);
      void t0;
      photons = Math.min(photons, (gpuRate * budgetS * 1.5) / nJobs);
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
  const cpu = await cpuBatch(
    jobs,
    nThreads,
    'CPU run',
    0.05,
    gpu ? 0.45 : 0.95,
  );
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
  };
  const rows: CaseRow[] = [];
  const cpuOf = (ci: number) =>
    cpu.results.slice(ci * seedsN, (ci + 1) * seedsN);
  let gpuMs = 0;
  let gpuPeak: {
    photons: number;
    seconds: number;
    photonsPerSecond: number;
    case: string;
  } | null = null;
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
      const vals: number[] = [];
      const vars: number[] = [];
      const t0 = performance.now();
      for (let s = 0; s < seedsN; s++) {
        check();
        const o = await gpu.run(c, photons, SEED0 + s);
        vals.push(o.value);
        vars.push(o.variance);
        setStatus(
          `GPU run: ${ci * seedsN + s + 1} of ${jobs.length}`,
          0.45 + (0.4 * (ci * seedsN + s + 1)) / jobs.length,
        );
      }
      const dt = performance.now() - t0;
      gpuMs += dt;
      const gMean = mean(vals);
      const gVar = mean(vars) / seedsN;
      row.gpuMean = gMean;
      row.gpuMs = dt / seedsN;
      row.zGpuVsCpu = (gMean - cMean) / Math.sqrt(gVar + cVar);
      row.zGpuVsRef = (gMean - c.ref.value) / Math.sqrt(gVar + c.ref.se ** 2);
    }
    rows.push(row);
  }
  res.cases = rows;

  if (gpu) {
    const gpuPhotonsPerS = (jobs.length * photons) / (gpuMs / 1000);
    res.gpu = { seconds: gpuMs / 1000, photonsPerSecond: gpuPhotonsPerS };
    log(
      `GPU: ${(gpuMs / 1000).toFixed(1)} s, ${(gpuPhotonsPerS / 1e6).toFixed(2)} M photons/s`,
    );
    // peak: one big dispatch, to see the speed with the GPU kept busy (limited to about 20 s on this GPU)
    setStatus('GPU peak speed...', 0.88);
    const c = ported.find((x) => x.name === 'wall90_mirror') ?? ported[0];
    let n = photons * 4;
    let best = 0;
    for (let k = 0; k < 3; k++) {
      check();
      const o = await gpu.run(c, n, SEED0, 131072);
      const rate = n / (o.ms / 1000);
      if (rate > best) {
        best = rate;
        gpuPeak = {
          photons: n,
          seconds: o.ms / 1000,
          photonsPerSecond: rate,
          case: c.name,
        };
      }
      if (o.ms > 8000) break;
      n *= 4;
    }
    res.gpuPeak = gpuPeak;
    log(
      `GPU peak: ${((gpuPeak?.photonsPerSecond ?? 0) / 1e6).toFixed(2)} M photons/s`,
    );
  }

  // parity
  const zs = rows
    .map((r) => r.zGpuVsCpu)
    .filter((z): z is number => z !== undefined);
  const rms = zs.length ? Math.sqrt(mean(zs.map((z) => z * z))) : NaN;
  const maxZ = zs.length ? Math.max(...zs.map(Math.abs)) : NaN;
  const pass = zs.length > 0 && maxZ < 4;
  const zRef = rows
    .map((r) => r.zGpuVsRef)
    .filter((z): z is number => z !== undefined);
  res.parity = {
    rmsZ: rms,
    maxAbsZ: maxZ,
    pass,
    rule: 'every |z| < 4, z = (GPU mean - CPU mean) / combined standard error, same seeds',
    rmsZGpuVsReference: zRef.length
      ? Math.sqrt(mean(zRef.map((z) => z * z)))
      : null,
    maxAbsZGpuVsReference: zRef.length ? Math.max(...zRef.map(Math.abs)) : null,
    rmsZCpuVsReference: Math.sqrt(mean(rows.map((r) => r.zCpuVsRef ** 2))),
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
  const gpu = res.gpu as { photonsPerSecond: number };
  const peak = res.gpuPeak as { photonsPerSecond: number } | null;
  const par = res.parity as { pass: boolean; maxAbsZ: number; rmsZ: number };
  const ratio = gpu.photonsPerSecond / cpu.photonsPerSecond;
  lines.push(
    `Processor speed: ${M(cpu.photonsPerSecond)} photons per second (all ${String(res.cpuThreads)} threads).`,
  );
  lines.push(
    `Graphics card speed: ${M(gpu.photonsPerSecond)} photons per second on the same jobs.`,
  );
  lines.push(
    ratio >= 1
      ? `The graphics card is ${ratio.toFixed(1)} times faster than the processor.`
      : `The graphics card is ${(1 / ratio).toFixed(1)} times SLOWER than the processor.`,
  );
  if (peak)
    lines.push(
      `With one very large job the graphics card reaches ${M(peak.photonsPerSecond)} photons per second (${(peak.photonsPerSecond / cpu.photonsPerSecond).toFixed(1)} times the processor).`,
    );
  lines.push(
    `Results agree with the processor: ${par.pass ? 'PASS' : 'FAIL'} (largest difference ${par.maxAbsZ.toFixed(1)} standard errors; the limit is 4).`,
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
