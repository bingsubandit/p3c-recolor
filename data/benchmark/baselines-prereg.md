# Pre-registration: two clean-room baselines (written before any holdout or ledger score)

Written 2026-12-06 from the equations in `project/research/prior-art-2026-12.md` only. No source code of PaintPort or OrcaSlicer-ImageMap was read. Code: `tools/bench/baselines.py`, selection script `tools/bench/select_imagemap.py` (in git at commit 68a8b26e; removed since). Constants are as published; nothing is tuned except the layer mapping below, chosen on Prusa's fitting set only.

## Baselines

1. **`pp_yn2`, Yule-Nielsen n=2 from hex (PaintPort).** R = (sum_i w_i lin(hex_i)^(1/2))^2 per channel in linear sRGB, w = ratios normalised. No free parameter. n is not chosen from data.
2. **`imagemap`, TD over-compositing (ImageMap, TD-alpha mode).** Per-layer opacity a = 1 - 0.05^(2h/TD); front-to-back R = sum_k P_(k-1) (1-t_k) lin(hex_k) + P_D lin(bg), t_k = 1-a_k, bg = mean of the linear colours of the swatch's filaments (the doc says "equal mix of all filaments"; we take the filaments of the swatch, not of a palette). TD = published TD when known (`filament-td.json`), else the fallback 0.1 mm for black (#000000) and else 0.1 + 2.9 L^1.35 clamped to [0.12, 3]. Ledger filaments have no TD passed (hex-only baseline), so they all use the fallback. L is a mapping choice: relative luminance Y of linear sRGB, or CIE L*/100; it is unverified which one the original uses.

Left out: the "Adaptive Spectral" role biases (T^1.8, top-layer boost, 16% pull to neutral). The doc names them but gives no equations, so they cannot be implemented unambiguously. Only the plain TD-alpha mode is scored.

## Mapping (Prusa swatches have no known layer structure)

Grid: order of layers (listed, listed reversed, blocks by ratio descending, blocks by ratio ascending, interleaved) x layer height h in {0.04, 0.08, 0.16, 0.2} mm x depth D in {12, 24, 48} layers (largest-remainder allocation of layers per filament) x L in {Y, L*}. Criterion: median CIEDE2000 on the fitting-set mixes (121). Cross-validation by filament: the 24 filaments go in 4 folds (seed 1); a fold's grid search uses mixes with none of its filaments, and its score is on mixes containing one (counted once).

Result (`python3 tools/bench/select_imagemap.py`, run at commit 68a8b26e):

- Fold choices: interleave/0.04/48/L* (three folds), interleave/0.04/12/L* (one). Held-out medians 9.19, 9.45, 6.11, 8.89; CV median over all 121 mixes **9.00**.
- Final choice on all fitting mixes: **order = interleave, h = 0.04 mm, D = 24, L = CIE L*/100**; in-sample median 8.97.
- Reasoning and caveat: interleaving wins because the combination order in Prusa's rows is arbitrary, so any block order is a coin flip about which filament is on top. The best h is the smallest in the grid (edge): as h shrinks the stack is nearly transparent and the prediction tends to the equal-mix backing, a plain linear average. So this baseline is partly a linear-mean baseline. The grid is not extended (that would only tend further to the linear mean).

## Pre-registered expectations (before scoring)

- `pp_yn2`: about on par with Bambu FilamentMixer (holdout median about 8.5), behind Prusa ColorMix published (7.81) and ours calibrated (5.33).
- `imagemap`: no better than `pp_yn2`; holdout median 8 to 11, behind Prusa and ours.
- Both are scored once, on the Prusa holdout and every ledger row `tools/bench.py` reports, and reported as they come out. No edits afterwards. The Prusa fitting set is in-sample for the mapping choice only; the holdout and the ledger sets were not looked at for this choice.
