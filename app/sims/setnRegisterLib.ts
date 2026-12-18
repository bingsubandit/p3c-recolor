// Report of one edge registration for the Amendment 6(d) table (set N): G1 to G3 after the refinement, the number of
// probes, the standard deviations of the focal length and the distance and their correlation (item 9).
import type { EdgeRegistration } from '../src/lib/calibration/v3/edgeRegister';
import type { RegistrationReport } from '../src/lib/calibration/v3/registration';

export function edgeRegisterReport(
  edge: EdgeRegistration,
  report: RegistrationReport,
) {
  return {
    /** G1 and G2 pass (per photo); G3 is per cell, see `g3.failed` */
    registered: report.registered,
    accepted: report.accepted,
    g1: report.g1,
    g2: {
      pass: report.g2.pass,
      checks: report.g2.checks.map((c) => ({
        z2: +c.z2.toFixed(2),
        limit: +c.limit.toFixed(2),
        visible: c.visible,
      })),
    },
    g3: {
      pass: report.g3.pass,
      windows: report.g3.nWindows,
      failed: report.g3.windows.filter((w) => !w.pass).length,
      scale: +report.g3.scale.toFixed(2),
    },
    starts: edge.starts.map((q) => ({
      k: q.k,
      objective: +q.objective.toFixed(3),
      iterations: q.iterations,
    })),
    chosenStart: edge.starts[edge.chosen].k,
    sigmaN: +edge.sigmaN.toFixed(3),
    biasPx: +edge.biasPx.toFixed(4),
    iterations: edge.iterations,
    converged: edge.converged,
    probes: edge.probeStats,
    observations: edge.nObs,
    inliers: edge.nInliers,
    clusters: edge.G,
    initialWindowPx: edge.initial.windowPx,
    finalWindowPx: edge.windowPx,
    intrinsics: edge.intrinsics,
    reasons: report.reasons,
  };
}
