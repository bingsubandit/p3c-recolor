// Lane use of the two kernel variants, modelled from the measured steps of every photon (GpuRun.photonSteps). Needs no
// real GPU: it is the scheduling the kernels would follow if the 64 lanes of a workgroup ran in lockstep, one step
// per tick. Utilisation = total steps / (64 x the workgroup's longest lane), summed over workgroups.
export const WG = 64;

/** One photon per thread: lane `t` of the launch traces photons t, t + threads, ...; workgroup g owns lanes 64g..64g+63. */
export function threadUtilisation(steps: ArrayLike<number>, threads: number) {
  let total = 0;
  let slots = 0;
  const nWg = Math.ceil(threads / WG);
  for (let g = 0; g < nWg; g++) {
    let longest = 0;
    for (let l = 0; l < WG; l++) {
      let s = 0;
      for (let i = g * WG + l; i < steps.length; i += threads) s += steps[i];
      total += s;
      longest = Math.max(longest, s);
    }
    slots += WG * longest;
  }
  return total / slots;
}

/** Shared queue: workgroup g owns photons [g*perWg, (g+1)*perWg); the lane that frees first takes the next photon. */
export function queueUtilisation(steps: ArrayLike<number>, perWg: number) {
  let total = 0;
  let slots = 0;
  for (let lo = 0; lo < steps.length; lo += perWg) {
    const free = new Float64Array(WG);
    const hi = Math.min(lo + perWg, steps.length);
    for (let i = lo; i < hi; i++) {
      let m = 0;
      for (let l = 1; l < WG; l++) if (free[l] < free[m]) m = l;
      free[m] += steps[i];
      total += steps[i];
    }
    slots += WG * Math.max(...free);
  }
  return total / slots;
}
