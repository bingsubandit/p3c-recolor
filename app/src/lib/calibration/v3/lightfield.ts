// One window of one v3 photo and its components of uncertainty (uncertainty.ts turns them into dE00).
import type { FeatureKind } from './types';
import type { RGB } from '../../color';

export interface WindowEstimate {
  id: string;
  feature: FeatureKind;
  unit?: number;
  piece?: number;
  /** Pin feature of the same height and orientation (the reference family). */
  family: FeatureKind;
  /** Value as a fraction of the local white of the family (per channel). */
  v: RGB;
  /** Black level of the family as a fraction of its white (per channel), at the window. */
  rho: RGB;
  /** White level of the family per channel at the reference position (absolute units of the frame). */
  scale: RGB;
  /** Component that changes from frame to frame: statistical (relative to v). */
  ind: { stat: number };
  /**
   * Components shared by the frames of one photo (one lamp, the phone moved a few cm): field and bleed (relative
   * to v), glare (additive, white units), black (additive on rho), frame disagreement (relative, set by the merge).
   */
  sh: {
    field: number;
    bleed: number;
    glare: number;
    K: number;
    frames: number;
  };
  /** Geometric mirror factor in [0, 1] (1 = at the mirror direction). */
  mirror: number;
  /** G6 (guards.ts frameAgreement): frame-to-frame scatter of this window as a chi-square over the frames' errors, and the flag chi2 > chi2_0.99(dof). Set by the merge; reported, no frame is dropped. */
  frameChi2?: { chi2: number; dof: number; flag: boolean };
  n: number;
  clipFrac: number;
  crushFrac: number;
}
