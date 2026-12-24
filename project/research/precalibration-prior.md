# Pre-calibration prior: published hex + TD → (μt, albedo)

_P3C Recolor research note, 2026-12-03. Goal 3 (best-effort accuracy before calibration, from published data only) and goal 4 (beat existing methods). Scripts: `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior/` (scratchpad, not durable). The app code was not changed._

## 1. Result in one paragraph

The uncalibrated prior gets a lot better with one change to the extinction rule. The albedo inversion stays as it is. Today the rule is grey `μt = 14 / TD`, with TD 2.15 when it is missing. The new rule is grey `μt = 3.06 · (TD/2.5)^-0.4 · (1.02 − max_c lin(hex))^-0.375`, with TD 2.5 when it is missing, plus a dark floor `μt ≥ 14/TD` for filaments with L* < 25. A filament whose brightest linear channel is near full scale (white, orange, yellow, pink) is a _strong_ scatterer, even when its TD is high. TD by itself is a weak and partly misleading predictor. The constants were fitted on Prusa's fitting set only, which is Prusa's own protocol. Five filament names also appear in the holdout; with them excluded from the fit, the holdout median is 7.4–7.7, still below 7.8. Our two P3C prints were never used for fitting:

| Data set (held out)                                                | Prusa ColorMix zero-shot                                            | App prior today | **Proposed prior**      |
| ------------------------------------------------------------------ | ------------------------------------------------------------------- | --------------- | ----------------------- |
| Prusa holdout, 97 mixes, 15 filaments: median / p90 ΔE00           | 7.8 / 15.3                                                          | 8.7 / 17.0      | **6.8–7.1 / 15.2–15.4** |
| Our calibration check print, 11 mixes: median / p90                | 11.0 / 30.0 (absolute Lab); 7.8 / 26.1 (scaled to our white = 0.85) | 9.2–9.8 / 17–18 | **5.8–7.6 / 8.7–10.9**  |
| P3C model test print, 24 mixes (same five filaments): median / p90 | 16.2 / 46.8 (abs); 14.8 / 42.9 (scaled)                             | 8.3–9.6 / 15–19 | **7.4–8.2 / 10.7–12.0** |

Ranges are two Monte Carlo seeds at 20 000 photons, plus the app path at 3000 photons (Section 5).

- **Prusa holdout: beaten** on the median (6.8–7.1 vs 7.8) and tied on p90.
- **Check print: beaten** against Prusa in absolute Lab (11.0) and against Prusa rescaled to our white normalisation (7.8), on both the median and p90. The margin over the rescaled 7.8 is small for 11 mixes (seed noise about ±0.7).
- **Model test print: beaten**, and better than today on both the median and p90.

## 2. Correcting the starting numbers

- **"12.9 on the check print" is not what the app does.** That figure comes from `zeroshot.ts`, which (a) skips the app's `WHITE_LEVEL = 0.85` target scaling and (b) turns off the black patch. The real app path, `modelFromSet` with the published inputs (CMY Snapmaker nominal hex with no TD, K Overture `#0d110e` TD 0.7, W Bambu `#ffffff` TD 5) and `predict(..., patch=true)`, gives a **median of 9.8** (`ck_app.ts`). My Python port reproduces it (9.9).
- **Prusa on the check print: 11.0 vs 10.1–11.** 11.0 uses the same published hex we use. `prusa_cmp.py` used `#000000` for K, which also gives 11.0. Prusa predicts absolute Lab, so its white is L 100. Our measurement sets the W nub to linear 0.85 (L 93.9). If Prusa's output is scaled by 0.85 the same way, it scores **7.8**. That is the fairest bar, so I report both.
- **Prusa holdout 7.8** reproduces exactly (`prusa_ds.py`). Prusa on its own fitting set scores 6.7 in-sample.

## 3. Method

- **Forward model.** I ported `reflectSlope` to C (`mcc.c`, OpenMP) with the same xoshiro RNG and per-photon reseeding. It matches the TS model **bit for bit** (`parity.py` vs `par.ts`). Solo-wall albedo inversion uses a precomputed table R(μt, 1−albedo) at 8000 photons (35×44 grid). I checked it against direct MC inversion. The final numbers were also re-run through the real TS code path (`app_check.ts`).
- **Shared terms** are unchanged from `model_cone.json`: rback, ri, depth 1.2 mm, cone, layer 0.2, `WHITE_LEVEL` 0.85, and the black patch on P3C sets.
- **Prusa data.** Mixes alternate whole layers. I modelled them as a stack with period = (ratio denominator) × 0.15 mm, with no black patch. Prusa reports absolute colorimeter Lab, so predictions are divided by 0.85 before scoring. The layer height (0.10 / 0.15 / 0.20) moves the baseline by about 0.3, which is within noise. I kept 0.15 and did not tune it.
- **Published TDs.** The OpenPrintTag database, cloned and parsed: 125 materials have `transmission_distance`, and they match the HueForge library values. 19 of the 39 Prusa filament prints have a Prusament PLA TD. Fiberlogy Easy PLA, Noctua Brown, Blood Red, Pistachio and Chalky Blue (PLA) have none, which is a useful "TD missing" test like our Snapmaker CMY.
- **Protocol.** I fitted global constants on Prusa's fitting set (24 filament prints, 121 mixes) and scored the holdout set and our two P3C prints. This is the same protocol Prusa used for its own 11 global constants. There is also a strict variant ("PFclean"): it fits only on the 38 fitting mixes that use none of the five filament names that also appear in the holdout (Prusa Orange, Azure Blue, Fiberlogy Cyan and Magenta, Simply Green). I also ran the reverse direction (fit on holdout, score fitting set) as a sanity check.

## 4. What I tried, and what happened

All rows are at 3000 photons, seed 7, unless marked. That setting carries about ±0.4 noise in the median (see Section 6).

| Idea                                                                                                                                                                         | Prusa fitting set | Prusa holdout                             | Check print         | Verdict                                                                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | ----------------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App today (14/TD, default 2.15)                                                                                                                                              | 7.0               | 8.3 (8.7 @20k)                            | 9.9                 | baseline                                                                                                                                                                                           |
| TD→μ constant K = 7 / 28                                                                                                                                                     | 7.4 / 7.1         | 8.5 / 8.6                                 | 9.6 / 12.7          | no gain                                                                                                                                                                                            |
| Default TD 1.0 / 4.0                                                                                                                                                         | 7.0 / 7.2         | 9.0 / 8.5                                 | 15.2 / 9.3          | check print is very sensitive to the CMY default                                                                                                                                                   |
| Default TD from a hex regression (log TD = −1.01 + 0.021 L* + 0.013 C*, fitted on 378 HueForge PLA entries; leave-one-brand-out error 0.67 in log TD vs 0.79 for a constant) | 7.1               | 7.4                                       | **18.4**            | helps Prusa, breaks the check print: the Snapmaker CMY get predicted TDs of 3–8 and become far too weak                                                                                            |
| Per-channel μt from hex, μ_c ∝ (t_c/t_max)^−γ, γ = 0.25 / 0.5 / 1                                                                                                            | 6.5 / 7.3 / 8.4   | 8.6 / 9.0 / 10.5                          | 12–15               | **worse**: "dark channels absorb more" through μt does not help                                                                                                                                    |
| Grey scattering μs = K/TD, per-channel absorption μa inverted from hex (μt = μs + μa)                                                                                        | 7.2–9.2           | 8.7–9.0                                   | 11–14               | **worse**                                                                                                                                                                                          |
| TD as a diffusion constraint, μt·√(3(1−a_best)) = c/TD, solved by fixed point                                                                                                | 6.2–10            | 7.9–14                                    | 8.6–15              | unstable; it makes blacks translucent (μ ≈ 3)                                                                                                                                                      |
| Darken or saturate the hex target (×0.8, ×0.9, power 1.1–1.25)                                                                                                               | 7.3–8.0           | 8.3–8.7                                   | 9.8–10.9            | no gain. Published Prusament hexes are about 10 % lighter than the measured prints (median ΔE 4.4, down to 2.8 after ×0.9), but the check print is white-normalised, so a global darkening cancels |
| Oracle: per-filament grey μ fitted on the scored set itself (in-sample upper bound)                                                                                          | 4.2               | 4.8                                       | –                   | the per-filament μ matters a lot. The fitted μ is noisy (Azure Blue 0.9 / 6.4 / 1.7 across three prints), and L*, C* and TD explain little of it                                                   |
| log μ = linear(log TD, L*, C*) fitted on the fitting set                                                                                                                     | 6.8               | 8.8                                       | 9.6                 | no transfer                                                                                                                                                                                        |
| **log μ = b0 + b1·log(TD/2.5) + b3·log(1.02 − t_max)**, fitted on the fitting set (`fit3.py`)                                                                                | 5.4 (fit)         | **6.8**                                   | **7.6**             | **works**, and transfers both ways                                                                                                                                                                 |
| Same, fitted on the holdout and scored on the fitting set (reverse check)                                                                                                    | **5.2**           | 7.4 (fit)                                 | 7.1                 | same coefficients within noise                                                                                                                                                                     |
| Same, strict PFclean fit                                                                                                                                                     | 5.1               | **7.4–7.7**                               | 6.5–7.4             | still beats Prusa on the holdout under the strict protocol                                                                                                                                         |
| Adding t_min as a feature                                                                                                                                                    | 5.4               | 7.3                                       | 6.8                 | coefficient fitted to 0; not needed                                                                                                                                                                |
| Winning family alone, on the model test print (20k photons)                                                                                                                  |                   |                                           |                     | **Y+K row fails: median 15.4 vs 7.9 today**, because black gets μ 5                                                                                                                                |
| **+ dark floor μ ≥ 14/TD (TD 2.15 if missing) when L* < 25** (20k, 2 seeds)                                                                                                  | 4.9–5.4           | 6.8–7.1 (no holdout filament has L* < 25) | 7.6 / p90 10.6–10.9 | **fixes black.** Model test print 7.4–8.2 / p90 11.6–12.0; Y+K 8.1–9.1, K+W 9.2–10.7                                                                                                               |

**Why the t_max feature works.** In the holdout, the worst filaments under the old prior were Prusa Orange (median ΔE 13 vs Prusa's 7), Gravity Grey and Galaxy Purple.

- Orange's TD is 6.6, so 14/TD = 2.1. That makes it almost transparent in the wall, and every orange mix comes out with far too little a*. The oracle wants μ ≈ 9.
- TD meters see the colour a filament _transmits_. A saturated orange transmits red freely, so its TD is high, yet it scatters strongly. Whites behave the same way: TD 5, but the oracle μ is 8–13, and the calibrated W is 6–10.
- `1 − max channel` measures how much the filament's most-transmitted channel is absorbed. A near-full-scale channel means low absorption with strong scattering, so μt has to be _high_ to give that reflectance in a 1.2 mm wall.
- With the new rule, the shipped CMYKW set gets μ = C 4.55, M 5.81, Y 6.88, W 10.06. The calibrated `model_cone.json` values are C 2.9–4.6, M 1.8–9.6, Y 4.8–86, W 6–10, so the rule lands in the right range from published data alone.
- The exception is black. The rule alone gives it μ 5.1, against 16–77 calibrated, and the Y+K mixes collapse. TD meters saturate for near-black filaments, so for L* < 25 the old 14/TD (≥ 20 for a TD of 0.7 or less) is kept as a floor. Black then gets 20, as it does today.

## 5. Spec for `app/src/lib/filaments.ts` (Sonnet-implementable)

Replace the grey-μt rule. Everything else in `modelSteps` stays the same: per-channel albedo inversion against `max(0.02, lin(hex) · WHITE_LEVEL)`, 14 bisection iterations, seed 7 + c, black patch roles.

```ts
/** Reference TD (mm): used when a filament has no published TD; also the UI placeholder. */
export const DEFAULT_TD = 2.5;
export const MU_A = 3.06; // 1/mm at TD = DEFAULT_TD and t_max = 0
export const MU_TD_POW = 0.4; // mu ∝ TD^-0.4
export const MU_TMAX_POW = 0.375; // mu ∝ (1.02 - t_max)^-0.375
export const MU_TMAX_OFF = 1.02;
export const MU_MAX = 250;

/** Grey extinction (1/mm) prior from published data. t_max = brightest linear sRGB channel of the hex. */
export function muPrior(hex: string, td: number | undefined): number {
  const tmax = Math.max(...hexToLin(hex)); // 0..1
  const tdEff = td && td > 0 ? td : DEFAULT_TD;
  let mu =
    MU_A *
    Math.pow(tdEff / DEFAULT_TD, -MU_TD_POW) *
    Math.pow(MU_TMAX_OFF - tmax, -MU_TMAX_POW);
  if (hexToLab(hex)[0] < DARK_L_MAX) // dark floor (DARK_L_MAX = 25, already in filaments.ts)
    mu = Math.max(mu, 14 / (td && td > 0 ? td : 2.15));
  if (td && td > 10) mu = Math.min(mu, 14 / td); // guard: clear/very translucent (unvalidated, see §6)
  return Math.min(MU_MAX, mu);
}
```

- In `modelSteps`, change `Array(3).fill(muFromTd(f.td))` to `Array(3).fill(muPrior(f.hex, f.td))`.
- `previewOptics.ts:108` (`quickOptics`) should use `muPrior(f.hex, f.td)` too, so the preview agrees with the optimizer.
- Keep `muFromTd` only if something still needs it, re-implemented as `muPrior('#808080', td)`, or delete it. Delete `TD_K`.
- Update `sets.test.ts` lines 139–141 to the new values:
  - `muPrior('#ffffff', 5) ≈ 10.06`
  - `muPrior('#0086d6', undefined) ≈ 4.55`
  - `muPrior('#0d110e', 0.7) = 20` (dark floor)
  - `muPrior('#ec008c', undefined) ≈ 5.81`
  - `muPrior('#f4ee2a', undefined) ≈ 6.88`
- `PrinterSetup.tsx` shows `DEFAULT_TD` as the placeholder. It now reads 2.5. In the text, "default" means "assumed when the TD is unknown".

**Expected benchmark after the change**, same inputs and scoring as Section 1:

| Benchmark                                              | Median    | p90       | Prusa                     |
| ------------------------------------------------------ | --------- | --------- | ------------------------- |
| Prusa holdout                                          | ≈ 6.8–7.1 | ≈ 15.2    | 7.8 / 15.3                |
| Check print, app path at 3000 photons (`app_check.ts`) | 5.8       | 8.7       | was 9.8 / 17.1            |
| Check print, 20 000 photons                            | 7.6       | 10.6–10.9 | 7.8 (scaled) / 11.0 (abs) |
| Model test print, app path at 3000 photons             | 7.6       | 10.7      | was 8.3 / 18.9            |
| Model test print, 20 000 photons                       | 7.4–8.2   | 11.6–12.0 | 14.8–16.2                 |
| Prusa fitting set (in-sample for the constants)        | ≈ 4.9–5.4 | ≈ 11–12   | 6.7, in-sample for Prusa  |

If the benchmark harness uses a different layer height for Prusa's swatches, or applies the black patch to them, expect up to ±0.5 movement on the Prusa numbers.

## 6. Caveats and side findings

- **Monte Carlo noise is a real error source in the app.** At the bake's 2000–6000 photons, a single recipe prediction has a median ΔE noise of **2.7** at 3000 photons, 2.0 at 8000 and 1.4 at 20 000 (Prusa holdout recipes, against 60 000 photons). That is a large share of the error budget for both the uncalibrated and the calibrated model. Suggestion for a separate change: raise the photons for small sets, or average two seeds. Any medians compared at 3000 photons need ±0.4 of slack.
- **The check print alone cannot settle a choice.** It has 11 mixes, and the same prior moves its median by 0.7–1.8 between seeds. Use the holdout plus the P3C model test print for decisions.
- **Black.** The dark floor is a rule fitted by hand, and only the shipped set and Prusa's blacks support it. The 25 cut-off is the app's existing `DARK_L_MAX`. Dark but coloured filaments just above it (Galaxy Purple, L* 25.8) use the main rule.
- **Clear and very translucent filaments (TD > 10)** never appear in the fitting data, whose maximum TD is 7.6. Without the guard, a clear `#ffffff` TD 100 would get μ 3.0 and turn into a white. The guard `min(mu, 14/td)` keeps the old, more transparent behaviour. It is unvalidated and should be tested with the transparent-filament work.
- **The rule is fitted to wall-like views of PLA.** Matte, silk and PETG blends are untested.
- **Published hex vs real print.** The rule depends on `max(lin(hex))`, so a vendor hex that saturates one channel (`#ff…`) makes the filament strong. That is mostly right for Prusament, but a garish nominal hex (for example Fiberlogy's published `#006ec9` cyan, ΔE 20 from the measured print) will mislead any hex-based prior, including Prusa's.

## 7. Files

All scripts are in `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior/`:

| File                      | What it is                                                                 |
| ------------------------- | -------------------------------------------------------------------------- |
| `mcc.c`, `lib.py`         | C port of the forward model and its Python wrapper                         |
| `soltab.npz`, `mktab.py`  | solo-wall inversion table                                                  |
| `data.py`                 | Prusa fitting and holdout sets with TDs, our check print, model test print |
| `ev.py`, `priors.py`      | evaluation and candidate priors                                            |
| `oracle.py`               | per-filament oracle fit                                                    |
| `fit3.py`                 | the winning family's fit                                                   |
| `seeds.py`                | two-seed scoring at 20 000 photons                                         |
| `app_check.ts`            | runs the proposed prior through the app's own TS code                      |
| `prusa_ck.py`             | Prusa ColorMix on our prints                                               |
| `pubhex.py`, `hexcorr.py` | published-hex vs measured-hex analysis                                     |
| `tdreg.py`                | TD-from-hex regression                                                     |
| `dl_opt/` (one level up)  | clone of the OpenPrintTag database                                         |
