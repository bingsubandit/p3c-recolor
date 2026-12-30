# Transparency as one percentage

Dec 29 2026, researcher (tracker U.23). Status: design, no app code. **All numbers are model calculations with assumed optics; none is checked on a print.** Sketches: `/home/user/p3c-keep/scratchpad/forMaia/transparency-control/` (HTML, desktop and phone picture).

## Conclusion

1. A solid part keeps the normal colour picker, match and mix sliders, plus one slider, **Transparency 0 to 100 %**. 0 is opaque, exactly as today.
2. **The percentage is `100 x (1 - Y over black / Y over white)`** at the part's real thickness: 100 less the contrast-ratio opacity of paper and paint testing. The colour picked is the colour **over white**. So no "Behind" question is needed.
3. **One small table replaces a table per thickness.** R and T of a uniform sheet depend only on (extinction x thickness, albedo). 5760 numbers, made in 4.0 s, serve every filament, mix and thickness; ranking 1791 mixes then takes 2 to 22 ms.
4. **The owner's own case stays out of reach with one clear spool.** Light blue at 3 mm needs about 1 % cyan in the clear; the smallest share we print is 12 % (15 % on the 5 % grid). The choice there is an opaque light blue or a colourless pane, nothing between. A blue transparent spool does reach it. The control must say this, not hide it.
5. The Window example should open with its glass set transparent. Adding a transparent spool shows one message that leads to the parts. No user part is ever changed by itself.

## 1. What the percentage means

`p = 1 - Y_k / Y_w`, Y = luminance of the part over a perfect black and over white. This is 1 less the contrast ratio: TAPPI T 425 defines opacity as `100 x R0 / R0.89`, reflectance over a black body against that over a white body of 89 %; dental ceramics use `CR = Y_black / Y_white`, 0 transparent to 1 opaque. ISO 6504-3 is the paint version (its formula was not readable without buying it). Our white is the project's 0.85.

- **For a user:** how much of what lies behind shows through. The checker swatch is the same thing drawn: at 0 % its squares are equal, at 100 % they differ as on the bare checker.
- **Swatch, slider and solver read the same R and T.** Light squares: over white. Dark squares: over the checker's dark tone (0.226). Today they do not: the part's swatch uses the Monte Carlo kernel with a bonded backing (`predictMix`, `predictPure`), the 3D view a refracting surface (`slabTable.ts`). Clear 2 mm over white is 0.71 in the first and 0.81 in the second.
- **Why not transmittance:** not visible in the swatch, and a dark blue glass would read as "20 % transparent" though one sees through it perfectly. With the ratio, colour and transparency are nearly independent: a clear blue and a colourless sheet both read about 77 % at 3 mm.
- **Why not alpha (share of coverage):** alpha mixes a flat colour with the background; it has no thickness. Urban et al. 2019 make the same point and define A from absorption and scattering. Their scale needs a reference-material fit and is not shown by the swatch.
- **Haze.** The percentage is for a background in contact or close. It does not say how sharp a distant thing looks (ASTM D1003 haze). Printed ridges decide that: our older simulation gave 3 to 7 % direct light as printed against 50 to 90 % in total, for any mix. Opaque pigment lowers both. So the control promises "shows through", never "clear as glass"; no second number.

Clear filament alone, scattering assumed 0.14 per mm (`CLEAR_MUS`), and if it were a quarter or three times that:

| Thickness, mm  | 1.2 | 2   | 3   | 5   | 8   | 20  |
| -------------- | --- | --- | --- | --- | --- | --- |
| 0.14 (assumed) | 87  | 82  | 77  | 68  | 58  | 37  |
| 0.035          | 94  | 92  | 90  | 87  | 82  | 68  |
| 0.42           | 74  | 64  | 55  | 44  | 33  | 16  |

100 % is therefore never reached. The scale is not rescaled per set: "80 %" has to look the same with every set.

## 2. Settings that go

| Today      | Becomes                                                                                                                                                                                                                    |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Checkbox   | The slider at 0                                                                                                                                                                                                            |
| Behind     | Gone. It never changed the print: `resolveSeeThrough` reads only slot, added colour and target                                                                                                                             |
| Backlit    | Gone from the part. A lamp shade is a real use, but light crosses it once and not twice, so it wants another mix. If wanted later: a light in the 3D view, then a match mode. Today's setting never changed the mix either |
| Thickness  | Automatic, from the mesh. Not shown. A saved number is kept and used; it appears, with Reset, only in such a project                                                                                                       |
| Filament   | Gone: chosen by the match. By hand: the mix sliders                                                                                                                                                                        |
| Add colour | Gone: the same mix sliders as for opaque colours. They already take clear filaments (`moveRecipe` checks `modelRecipe`)                                                                                                    |

Thickness is one number per group (median wall-to-wall distance). A part with thin and thick places is matched at the median; the 3D view shows the rest.

## 3. The match

For each mix: C = predicted colour over white, p = its percentage. For the wish (T, w):

1. `w' = w` limited to the percentages this set can reach at this thickness (the smallest and largest p over all mixes).
2. `d = sqrt( dE00(T, C)^2 + dE00( (1-w') T, (1-p) T )^2 )`. The second term is the visible difference, over black, between two ideal panes of the wanted colour that differ only in their percentage.
3. The mix with the smallest d.

- Both terms are colour differences in dE00. They are combined as dE00 combines its own independent parts, by root of squares with weight 1. That equal weight is the one convention here; there is no fitted factor.
- Step 1 is the project's rule for colours: move the wish into the printable range, then take the nearest.
- **Rejected, with what they did** (assumed optics, 8 colours, 5 sets, 1.2 and 3 mm):
  - Mean dE00 over white and over black: when transparency is out of reach it darkens the colour to look right over black. Yellow at 80 % became a brown opaque mix, 27.7 dE00 off, where 4.5 was possible.
  - Colour error with the difference in contrast (`dE00 white-to-black`): added orange to a light blue to lower its contrast (17.6 instead of 3.9 dE00).
  - Without step 1: with clears only and a low wish, tiny differences in p outweighed the blue, which was dropped.
  - Colour first, then transparency: a light blue "80 %" pane is always printed opaque.
  - A weight slider: a second control for a question the percentage already asks.
- These cases chose the rule, so they are no test of it. No measured data was used.

**Reuse.** No second optimiser. A transparent part becomes one more client of `oneStepSolve`: its row of the distance matrix is `d` at its own thickness, the opaque rows keep dE00. Palette size, kept mixes, simpler mixes and the 64-mix limit then hold for all parts together. Mixes with colourless clear are barred (infinite distance) in opaque rows, which keeps today's rule there. No transparent part: nothing added, results byte-identical. "Keep hue" is not applied to transparent parts in the first version (nearest colour); the existing hull map is for one opaque range.

**The table.** Per channel, look up (tau = extinction x mm, albedo) in 48 x 40 nodes, tau logarithmic, albedo even in sqrt(1 - albedo), for three backings (black, white, checker dark). Scale invariance is exact in adding-doubling (three inputs with equal tau agree to 16 digits). Interpolation error over white: mean 0.0005, worst 0.008 in reflectance on 300 random points; the worst is about half a dE in a bright colour, so add nodes where it occurs. Optics of a mix: volume-weighted, `recipeSlabOptics`. One table per surface form (S0, S1), shipped or made in the worker.

Measured here (Node, one core): one adding-doubling value 0.7 ms; table 4.0 s; all 1791 mixes of six filaments at one thickness 2 to 22 ms. Existing Monte Carlo at 20 000 photons: 0.3 to 6 s per mix (three channels, two backings), so it cannot search. Phone not measured.

**Is a uniform sheet good enough for layers?** Against the kernel with real 0.2 mm layers (five clear mixes, 15 or 40 %, 1.2 and 3 mm, mean of over white and over black): lying flat 0.2 to 0.9 dE00 off, black 3.7; standing 1.3 to 3.7 off, black up to 4.7. Good enough to rank. But the percentage of a **standing** mix comes out too low: clear with 15 % white at 3 mm 26 against 36, with 40 % cyan at 1.2 mm 15 against 26, because light finds the clear stripes; 15 % black at 1.2 mm 1 against 44. This is diffuse light; straight view along the stripes is not in it. First version: say nothing, note it in the model page. Next: rerun the best 20 with the layered kernel in the part's own orientation.

## 4. What can be reached

Percentage of the best mix, and in brackets its colour error over white (dE00). Wish 80 %.

| Set, thickness                                    | Light blue | Mid blue | Red     | Yellow  | White   |
| ------------------------------------------------- | ---------- | -------- | ------- | ------- | ------- |
| CMYKW, 3 mm                                       | 0 (8)      | 0 (6)    | 0 (4)   | 1 (5)   | 3 (1)   |
| CMYKW + clear, 1.2 mm                             | 87 (18)    | 66 (6)   | 51 (10) | 47 (2)  | 87 (1)  |
| CMYKW + clear, 3 mm                               | 77 (18)    | 1 (6)    | 24 (9)  | 77 (29) | 77 (1)  |
| CMYKW + clear blue, 1.2 mm                        | 89 (19)    | 89 (2)   | 1 (4)   | 4 (4)   | 11 (1)  |
| Clear, clear red, orange, blue, 3 mm              | 78 (9)     | 76 (4)   | 72 (4)  | 78 (17) | 77 (1)  |
| CMY with TD 20 (as ordinary filament) + W, 1.2 mm | 73 (18)    | 74 (7)   | 77 (19) | 64 (5)  | 64 (26) |

- **Opaque colours in clear work only in thin glass and strong colours.** The smallest share is what limits: `MIN_SUBLAYER_MM` 0.024 mm (closed, not reopened). Light blue at 3 mm: 1 % cyan would give 75 % and 5 dE00; 15 % gives 16 % and 38 dE00.
- **Tinted clears are the way to coloured glass.** 10 % clear blue in clear at 3 mm: 78 %, 5 dE00 from light blue.
- **No filament marked transparent:** the part is solved and printed as opaque, as today. Very see-through CMY count once the user marks them transparent in the filament editor (the tick exists).

**What the control shows.** The slider stays on the wish; a line on its track marks what the print reaches. A line of text appears only when the reached percentage or the colour is visibly off (dE00 term above the existing `PRINT_TOLERANCE_DE`):

- "Closest: 66 %"
- "Too pale. A blue transparent filament gets closer." Only when a trial tint of the wanted colour, added to the set, does come closer in the same search.
- "Prints opaque: no transparent filament", with **Add filament**.

The match bars return for transparent parts (colour over white). "Other options" lists the best mixes by `d`, plus the most transparent and the best-coloured one, so both ends of the trade are one tap away.

## 5. Models that bring their own transparency

- **Bambu project files (3MF):** a filament colour can carry alpha as `#RRGGBBAA` (general knowledge plus the forum note in transparent-preview; not checked on a file here). Our reader keeps the string and drops the alpha. Proposal: for a **solid part** that prints in such a filament, set `100 x (1 - alpha)`, colour unchanged. That is a starting value, not a conversion: alpha has no thickness.
- **GLB, OBJ:** they load as textured surfaces and have no solid parts here (`groupKinds` comes only from the 3MF reader). Alpha stays ignored.
- This does not reopen "surface colour alpha is out of scope" (Dec 3): painted and textured surfaces stay opaque.

## 6. First use

What happened: Window, clear spool added, glass stays an opaque mix, looks broken. Nothing marked the glass.

1. **The slider is always there** on a solid part, right under its colour, at 0 %. In the palette every solid part shows the drop and its percentage; tapping it opens that slider. Painted colours show neither.
2. **The Window example opens with its glass at 80 %.** It is our file, and glass is what it is for. Stored in the file as `#A9D4F0` with alpha, read by section 5 (until then a field in `lib/examples.ts`).
   - **Without a transparent spool** the glass shows opaque light blue; the existing warning "Transparent part prints opaque" with **Add filament** appears. Adding the spool then turns it see-through, which is the owner's path.
   - **The example itself needs a change:** its pane is 6 mm thick and light blue, the worst case (clear alone: 64 %, colourless). A 1.2 mm pane in a mid blue (`#4F8FD0`) gives clear with 15 % cyan, 66 %, 6 dE00: visibly blue and see-through with one clear spool.
3. **Adding a transparent filament** when no part is set transparent shows one message in the usual place: "Clear added. Set a part's transparency to use it." with **Show parts** (opens the palette and marks the solid parts). Model without solid parts: "This model has no part that can be transparent." No model open, or a part already set: nothing. Only when a user adds the spool, not on loading a set.
4. Nothing is set for the user, and no dialog. Rejected: a dialog on adding (blocks people who only build a set); guessing glass from names or light colours; a warning chip (nothing is wrong).

## 7. Interface

Pictures 1 to 6 in the sketch folder. Components: `Field` with `Slider` and `TextField` (unit %), icon `droplets`; `Slider` gets one new option, a mark on the track. `StatusSymbol`, `Button`, `Meter`, `SplitSwatch`, `Swatch` and the message as they are. Phone: the same rows inside the sheet, 44 px targets; the sheet belongs to the mobile design. `SeeThrough.tsx` goes. The chip "transparent" becomes "66 %".

- Slider step 5, field step 1. Dragging shows the swatch live; the solve runs on rest or release, as in the colour picker (150 ms).
- Moving a mix slider keeps that mix (lock), the wish stays, the mark moves. Changing colour or percentage of a kept mix behaves as changing the colour does today.
- Name for screen readers: "Transparency 80 percent, print reaches 66 percent".

## 8. Compatibility

Corrected Dec 29: a migration step cannot work (the session holds neither the filaments nor the mesh), and a newer session version is dropped whole by an older app (`lib/state/migrate.ts`).

`Transparency` gains an optional `percent` beside the old fields. **No session version bump**: an older app keeps the project and ignores the field. New settings write `kind` too.

- **`percent` absent** (saved before): `slot`, `mix`, `tintHex`, `attenuationMm` and the background hold, the part prints as before and the export condition is today's (the set has a filament the setting resolves to). Nothing is converted on load.
- A percentage for such a part is derived only when the control needs to show one (set and mesh are then known) and written only when the user changes it.
- **`percent` present:** the mix is matched (section 3); `slot` and `mix` are not read. Export solid (100 % zig-zag infill, 999 shell layers) when `percent` is above 0 and the mix holds a filament marked transparent (`printsSolid`). Without the table to match with, the stored mix is kept.
- `percent` 0 is stored as no entry, so opaque projects stay byte-identical.

Undo: one step "Change transparency" per release. The self-healing re-solve (`seeMismatch` in `App.tsx`) stays for settings without a percentage. Colours that are transparent are not shared between objects (`ownSeeThrough`, unchanged). Flat tops keep the wall mix, unchanged.

An opaque colour never keeps a colourless clear: after the spool in a slot changed, a kept-by-default mix could hold it until the next full re-solve (seen during the estimate, Dec 29). `solve` now takes such a mix anew, and a user's kept clear mix is not offered to other colours.

## 9. Not certain

- **No data.** `evidence-index.md`: pure transparent parts and see-through mixtures both "nothing". 3C.2 is the first.
- **3C.2 gives** the real scattering and tint strength, surface form S0 or S1, and mixes of clear with 10 and 40 % cyan and 10 % white at 2.2 mm, lying flat. The measured percentage of each piece follows from its two board readings. It should be reported beside the registered scores (an addition before the photos, never a gate).
- **3C.2 does not test** a mix printed standing (stripes), black in clear, red or yellow mixes, automatic choice, hollow parts, clarity. No extra print is proposed now; decide after 3C.2.
- **Could already be wrong:** percentages of clear (table in 1: 55 to 90 % at 3 mm); a tint at 5 mm is assumed to be the published colour; the dose of a 0.02 to 0.03 mm colour layer; white 0.85; the reach table uses the quick optics (hex and TD) and not the app's baked estimate.
- **Not checked:** phone speed; Bambu Studio's alpha in a real file; the solver with several transparent parts and a palette limit; why the present clear pane shows dark grey (another agent).

Two recorded rules are touched. (a) `docs/transparency-model.md`: the colour "is not chosen automatically: that waits for the registered test". This plan chooses it before the print, marked as an estimate, for the reason of U.23 step 1: the present behaviour drops the colour silently. Lead decision to record. (b) The one-material rule of the brief is gone since Dec 24: "mix with whatever the user provides". No material filter is planned; the "may bond poorly" warning covers it.

## 10. Plan

Each step ships alone. Steps 1 to 6 can come before the print; every colour stays marked as an estimate.

1. **First use (small, about 150 lines).** Glass of the Window example set transparent through `lib/examples.ts` with today's setting; example rebuilt with a 1.2 mm pane in mid blue (`make_examples.py`, picture, `check_3mf.py`); message after adding a transparent filament. Tests: with and without a clear spool; painted model; a user's own model is never changed; e2e: Window, add clear, glass is see-through.
2. **Universal sheet table (medium, about 250 lines).** The model it must hold (lead, Dec 29; `lib/seeThroughSolid.ts` is the swatch of today and the 3D view composes with the same `composeLit`): **surface** refracting, n = 1.459, air on both sides (`slabInput` with `n > 1`, `SlabOptics.n`); **backing** none in the table: it stores R (over black) and T of the free sheet, and a background of reflectance b that does not touch the part only lights its back, so colour = R + T b (+ sides), with b = 0.85 white, 0.226 checker dark, 0 black (p above), not the contact stack R + T^2 b / (1 - R b); **sides** not in the table either: add `(1 - f) (alb (1 - q) + q f) (escape(mua, chord) - escape(mua, 2 mm))` in light 1 (`composeLit`; q = exp(-mut mm), f the Fresnel reflectance, chord = 4 V / S of the part), zero for a part that only scatters. This replaces "three backings" below, and the reach table of section 4 was computed without it. `lightmodel/v2/sheetTable.ts`: build, lookup, percentage, pair of colours. Tests: scale invariance; every node; error at most one 8-bit step at random points against `adValue`; p of nothing 100 %, of black 0. The swatch of transparent parts reads it (its colours change: list them). `SEE_THROUGH_FORM` picks the surface. **Built Dec 29** (`sheetTable.ts`): 48 x 56 nodes (48 x 40 missed one step by half at thick, nearly pure scatterers), shipped as `assets/sheet_table.json` (14 KB, 8 KB gzip; computing it takes 6.6 s on the 4-core box); only the refracting surface is tabulated (a form without one keeps the old path). Optics of a clear or tinted filament are `spoolOptics` since the same day, not the ones section 4 assumed.
3. **Data model (small).** `percent`, export condition; no version step (section 8). Tests: settings saved before are read and exported as before; round trip; 0 is no entry.
4. **Match (medium, about 250 lines).** Own distance rows in `buildProblem`, `see` rows in `solve`, `summarize` and the error curve; other options by `d`. Tests: no transparent part gives identical results; the five bad cases of section 3 as regression; two parts of different thickness; palette limit; kept mixes; clear never enters an opaque colour. The table enters through `SheetOf` (`lib/onestep/seeMatch.ts`): `(recipe, mm, chordMm) => { white, black }`, linear RGB on the scale of the mix colours, over the 0.85 white and over black, sides included.
5. **Control (medium, about 250 lines).** Section 7 and the three texts; remove `SeeThrough.tsx` and its fields; update the guide and `docs/transparency-model.md`. Tests: component, e2e in both browsers, phone; screenshots. Steps 3 to 5 go live together if 3 alone would leave an odd control.
6. **Alpha of Bambu project files (small), if the owner wants it.** First save a file with a transparent filament colour from Studio and look at it.
7. **After 3C.2:** set `SEE_THROUGH_FORM`, rebuild the table, compare predicted and measured percentages, change the texts from estimate if the gate passes. Then the layered rerun of the best 20 for standing parts.

Step 4 also replaces the last chroma cut-off (`seeThroughKind`: chroma over 20 or lightness under 80). The optics no longer use it (`spoolOptics`), but the kind it gives still decides whether a filament may enter an opaque colour's mix (`clearOnlyByHand`): a clear spool pictured darker than lightness 80 is offered, a pale tint is barred. Not patched before step 4 (lead, Dec 29).

## Decisions for the owner

1. **When colour and transparency cannot both be had, which wins?** Light blue at 80 % with one clear spool is either colourless and see-through or opaque and blue. Proposed: closest overall, which at 80 % is the colourless pane, with a line that says so and the blue one under "Other options".
2. **Import transparency from Bambu files** (section 5)? Proposed: yes, solid parts only.

## Sources

[TAPPI T 425](https://webstore.ansi.org/standards/tappi/425), [ISO 6504-3 preview](https://webstore.ansi.org/preview-pages/ISO/preview_ISO+6504-3-2006.pdf) (scope only), contrast ratio and translucency in dental ceramics ([example](https://link.springer.com/article/10.1186/s12903-024-04429-w), search summary), [Urban et al. 2019](https://arxiv.org/abs/1710.00546) (abstract), [transparent-filaments.md](transparent-filaments.md), [transparent-preview-2026-12.md](transparent-preview-2026-12.md), [s3c-prereg-2026-12-24.md](s3c-prereg-2026-12-24.md).
