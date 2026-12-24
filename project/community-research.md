# Community check: is clean full-spectrum color mixing solved?

Date: 2026-12-01. Confidence tags: [vendor] = vendor or author claim, [user] = a user or hands-on tester reported it, [blog] = secondhand or editorial, [anecdote] = single comment.

## Verdict

Not solved. Nobody I found reports a predicted preview that matches prints, and nobody reports a method for controlling black in mixes. Everyone I found gives the same advice instead: use less dark filament, print a test swatch, judge by eye. Your calibrated-simulation plan does not duplicate anything I could find.

Coverage gap: web search surfaced almost no Reddit, YouTube, MakerWorld or Printables content, and I did not read the FullSpectrum GitHub Issues tab (44 open) or the Wombly Wonders video. Reddit may hold black-specific reports I could not see.

## Black overpowering mixes

- Official-style guidance says even 10-20% of a dark filament strongly changes the whole mix [blog, translated note.com summary of Bambu guidance, Aug 2026]: https://note.com/merest/n/ne8a191e86f13?hl=en
- "Use less of the dark filament than you'd expect" [blog]: https://3dbite.com/bambu-studio-colour-mixing-theory-and-guide/
- Snapmaker: black is almost always opaque, and yellow/black shows stripes up close [vendor blog]: https://blog.snapmaker.com/blog/getting-started-with-full-spectrum-slicing/
- spoolmix author: opaque black mixed into a light color shows visible stripes; layered mixing cannot make true black or dark colors from CMY [author]: https://github.com/lombarke/spoolmix
- Bambu's PLA Palette ships a _translucent_ black with four opaque bases, and a user says "the 'translucent' black looks very opaque" [vendor + user, Nov 2026]: https://forum.bambulab.com/t/pla-palette-cmykw-five-colors-go-in-any-color-comes-out/262081
- Nobody I found reports the low-ratio floor you measured (2-10% black reading the same), the slope effect, or a slot-order fix. Issue #3003 "Black filament too dark" is about slicer display, not print physics: https://github.com/bambulab/BambuStudio/issues/3003
  So your finding looks new in the sources I could read, but absence of evidence in a search is weak.

## Preview accuracy and calibration

- Bambu says its PLA Palette preview "is the color that comes off the plate", from a blending database for that set only [vendor, unconfirmed by users]. TinkerAtlas notes it does not extend to other spools: https://tinkeratlas.com/site-posts/3d-printing-color-mixing-filament
- For every other filament, Bambu's preview is an estimate, and guides say to test and not trust it [blog] (3dbite, smith3d: https://www.smith3d.com/bambu-studios-new-color-mixing-feature/).
- All3DP hands-on with the Orca FullSpectrum fork: the previewed pink was "nowhere near" the print; "what you see in the slicer is not necessarily what you get" [user]: https://all3dp.com/4/new-orca-slicer-fork-unlocks-virtual-color-printing-for-any-3d-printer/
- FullSpectrum-Studio README: "Estimates are not calibrated printed-color measurements" and "Calibration still matters" [author]: https://github.com/Gr33k3D/FullSpectrum-Studio
- spoolmix offers optional calibration: print a labelled grid, photograph, fit the model; uses FilamentMixer coefficients and CIEDE2000; says its preview is "a model, not a measurement" [author]: https://github.com/lombarke/spoolmix . This is the closest prior art to your tool. I did not see accuracy numbers for it.
- Prusa ColorMix was fit to colorimeter data but not guaranteed for non-Prusa filament [blog]: https://layercompass.com/full-spectrum-colormix-fdm-printing/
- No user in any page I read reports a calibration procedure that worked.

## Software and limits

- Bambu Studio "Color Mixing" (2.5.3+, still labeled experimental; multi-nozzle printers recommended) [vendor/blog]: https://wiki.bambulab.com/en/software/bambu-studio/release/release-note-2-5-3
- ratdoux OrcaSlicer-FullSpectrum (Snapmaker U1 origin, many forks), virtual filaments by layer alternation, FilamentMixer preview, thinner layers and translucency "improve blending", experimental, local Z-dithering unfinished [author/user]: https://github.com/ratdoux/OrcaSlicer-FullSpectrum
- FullSpectrum-Studio (Gr33k3D): palette reduction for painted 3mfs, picks mixes whose Bambu-predicted color matches within a threshold; no physical calibration; noncommercial license [author]: https://forum.bambulab.com/t/fullspectrum-studio-automatic-palette-reduction-for-hundreds-of-colors/253789
- Primed3D: CMY dithering with ideal-CMY ratios; entering real filament colors changes only the preview [blog]: https://3dbite.com/primed3d-full-spectrum-3d-printing-tool-guide/
- spoolmix: plans mixes from your whole inventory, searches slot order and ratio, scores with CIEDE2000.
- Prusa ColorMix: closest to measured data. HueForge is the flat-lithophane analogue; Prusa found its TD did not improve its model.

## Tips that recur

- Near-vertical walls work best; flat tops and shallow slopes show stripes. Agreed by Bambu-derived guides, Snapmaker, TinkerAtlas, note.com, forum users [well-sourced]. This matches your roof-vs-dome finding.
- Translucent or semi-translucent filament blends better; opaque stripes [well-sourced, though Snapmaker says verify TD yourself since labels are unreliable]. Fully translucent can bleed at edges [blog, Hackaday].
- Layer height is contested. Bambu: 0.12 base / 0.20 mixed with sublayers. Wombly (via Hackaday) says 0.08-0.12 mm and that 0.2 stripes with opaque filament; Snapmaker says 0.08 for basic blends. eSUN says 0.04-0.08.
- Turn on "Mixed color sublayer" for normal mixes; don't combine with variable layer height [blog]. Very thin sublayers (0.02 mm) can exceed extruder flow control [anecdote, forum]. This fits your 0.004 mm film finding.
- Two-color mixes before three; same material only; dry filament; one brand/series [blog, repeated].
- Print a small swatch and judge by eye [blog, repeated]. Single-nozzle printers: enable flush into infill/support and keep mixed areas small [blog].
- Not covered anywhere I read: slot order, retraction tuning, black ratio limits. FullSpectrum-Studio reads painted slot order from the file rather than guessing; Primed3D just lists slot assignments.

## What changes our plan

1. Keep the project: no tool I found does physical calibration plus a trustworthy preview, so the gap is real.
2. Spoolmix is the one to study. It overlaps (calibration grid, photo fit, slot-order search), so check how it fits and whether its approach is a base or a competitor before building.
3. Black needs the measured-dose and slot-order work we are already doing; do not expect a community fix. Your slot-order and retraction tests are the first I know of.
4. Keep the "stay on vertical faces / warn on slopes" design: it is the community consensus, now with a per-face prediction as the improvement.
5. Consider recommending translucent mixing colors and lighter black ratios in the optimizer defaults.

## Prior art, December 2026

Three newer tools (OrcaSlicer-ImageMap, PaintPort, CMYKForge) are studied in `project/research/prior-art-2026-12.md`, with a ranked idea list and the licence rule (ideas only, never code).
