# Stage 3A software audit: fixed roles, five-slot indices, slot-order assumptions (Dec 17 2026)

Scope: `app/src` at origin/main bccd175. Software only, nothing printed. Line numbers are of that commit. "Fixed" means a
number or a CMYKW name where the set's own roles (`filamentRoles`, `setRoles`, `opaqueDarkSlot` in `lib/filaments.ts`)
should decide. Findings that change CMYKW behaviour are not fixed here (stage 2 freeze).

## Status of the plan's card checks (the plan quoted commit 0a67bd0; main has moved)

- Card canonicalisation in material space exists: `calibration/cardCanon.ts`, design `CARD_DESIGN_MATERIAL_V2`, the old
  design kept as `CARD_DESIGN_SLOT_V1` (`card.ts:358`, `card.ts:390`); the plan carries `design`, `planId`, `materials`
  (`card.ts:296-304`, `card.ts:329-345`). Tests: `cardCanon.test.ts:125-182` (multiset of material-space recipes
  invariant under permutation, incl. orange/green/violet first three, 3 filaments, 8 filaments, 8 without K or W).
- Eight colours: truncation to 7,2,2,1,1,1,1,1 replaced by `limitCells` round-robin pairs (`cardCanon.test.ts:192`,
  `cardCoverage.test.ts:401`); per-material coverage `cardCoverage.ts`, `coverageDecision.ts`.
- Eligibility count: `cardCells.ts` `acceptedRecipeCells` / `minRecipeCells`, used at `CalibrationDialog.tsx:458-462`;
  test `cardCells.test.ts:20-30` (eight recipe cells + two references = ten measurements, eight cells, below the minimum).
  So plan task 3 was already done on main; this step adds nothing there.

## Fixed roles and five-slot assumptions

Legend: C = changes CMYKW only if touched (do not touch before the freeze); G = generality gap for other sets.

Optimizer / table

- `lib/optimizer.ts:29-30` `DEFAULT_ROLES = {dark:[4], white:5}` used when a table has no `roles` (legacy shipped table). G: any role-less table is read as CMYKW.
- `lib/optimizer.ts:208,214,229` black weight and `colored` flag come from `roles`, with the default above. Consequence: black-in-colour rule keys on the dark role of the table; a set with no dark role has `black = 0` everywhere (correct), a legacy table silently uses slot 4.
- `lib/optimizer.ts:509-521` `LEGACY_ABBR` / `LEGACY_NAMES` ('C','M','Y','K','W') used when `!table.roles`. G: names follow slot for role-less tables only.
- `lib/filaments.ts:503-504` model roles `dark`/`white` are 0-based indices derived from colour (not fixed): OK, verified by the new test.
- `lib/filaments.ts:150-172` `filamentRoles`: white = lightest non-see-through filament within `WHITE_L_MIN`/`WHITE_C_MAX`; dark = `opaqueDarkIndex`. Roles from colour, not slot: OK.

Calibration card / print planning

- `calibration/print.ts:181-187` `ALL_FILAMENTS = [1,2,3,4,5]` fallback when the active table has no filament list. G: five-slot default.
- `calibration/print.ts:194-207` `isCmykwShape`: exactly 5 filaments, slots 1..5 present, dark in slot 4 and white in slot 5 (via `opaqueDarkSlot` and roles). Gates the CMYKW card list. C: this is the switch that keeps the Dec 13 card; V1 design only.
- `calibration/print.ts:400-407` and `card.ts:363-368,395-401,425-431`: K/W reference slots taken from `getRoles()` (first dark, white if available): role-based, OK. Consequence: with no dark/white the card has no K/W reference strips (plan 3A: needs a dedicated protocol, not designed).
- `calibration/card.ts:444` `darkest(av, kSlot)` base slot; `card.ts:480-493` cell kinds by `kSlot`/`wSlot`: role-based.
- `calibration/card.ts:64` doc: the 16 CMYKW cells as [slot, percent] "C1 M2 Y3 K4 W5" (V1 list); only used under `isCmykwShape` / V1.
- `calibration/card.ts:804,814-817` messages name K/W by slot via `slotName`: text only.
- `calibration/v3/plate.ts:239-265` dark/white by roles and `roles.dark.length === 1`; `plate.ts:361` fallback `[1,2,3,4,5]`; `v3/synth.ts:21` literal `[1,2,3,4,5]` (synthetic data, test only).
- `calibration/roof.ts:58-59` `W_SOLO = slot 5`, `K_SOLO = slot 4`. G, hard-coded CMYKW references of the roof/cone calibration. Consequence: roof calibration of any other set reads slot 4/5 as K/W.
- `lib/strip.ts:256-262` reference solos from `getRoles()`: role-based, OK.

Photo / benchmark

- `lib/benchmark/photoSession.ts:128-134` `BLACK_SLOT = 4`, `WHITE_SLOT = 5` (Dec 13 card legend) used by `cellTypeOf`. Benchmark-only (photo session of the CMYKW card); G only if reused for another set.
- `lib/calibration/blackV/legend.ts:15` text naming the P3C slots (print legend, historical).

Fit dimensions

- `lib/calibration/fit.ts:36-40` per-filament summary iterates `res.model.filaments.length`: no fixed count. Fit parameters are per filament (mut, alb x 3 channels) plus shared terms, so dimension follows the set. Nothing fixed found. (Identifiability per material: `cardCoverage.ts`.)

Slicer mapping / export

- `lib/threemf/export.ts:545-549` `WHITE_SLOT`: unmapped colours go to `getRoles().white`, else `fallbackSlot` (first opaque filament, else slot 1; `filaments.ts:176-183`). Role-based; for a set without white the fallback is the first opaque filament, a silent choice (G: no warning to the user).
- `lib/threemf/export.ts:549,560,633,647,658` use that fallback for extruder metadata; `plan.map` carries physical and mixed slots (`MAX_STUDIO_TOTAL`, `export.ts:540-543`).
- `lib/printers.ts:92,99` P3C `physicalSlots: 5`, `MAX_PHYSICAL_SLOTS = 32`; `sets.ts:458` special case `physicalSlots === 5 && !slotRoles`; `components/PrinterCard.tsx:37` `n === 5`. Printer profile, not a colour role.
- `lib/lightmodel/model.ts:68-81` `stack`: layers are ordered by ascending slot (higher slot on top, the Bambu sub-layer rule). Consequence: a slot permutation that reverses two mixed materials changes the print and the prediction (physical, not a bug). The permutation test therefore compares equal deposition order.
- `lib/lightmodel/bake.ts:74`, `bakeSpecsV2.ts:6` grids and recipe counts are stated for 5 and 6 filaments (comments; grid coarsens above 5).

UI (cosmetic)

- `components/Meter.tsx:38` five dots; `FilamentStatus.tsx:95` text "of 5 filaments" in a comment.

## Counts

Optimizer/table 3 (+2 role-based OK); calibration card/print 4 hard (print.ts x2, v3 x2) + 4 role-based OK; roof 1; benchmark/photo 2;
fit 0; export/slicer 0 hard-coded roles (role-based fallback 1, printer profile 3); layer order by slot 1; UI 2. Hard-coded CMYKW
roles that matter for a non-CMYKW set: `roof.ts:58-59`, `print.ts:181-187`, `optimizer.ts:30,509-521` (legacy tables only),
`isCmykwShape`.

## Tests added (`app/src/lib/slotPermutation.test.ts`)

(a) with a fixed seed, optics, roles and predictions of equal-deposition-order recipes are exact under five slot permutations of
an orange/green/violet/K/W set (tolerance 1e-9: the MC stream depends on the layer sequence, not on slot numbers, so no
noise allowance is needed). (b) and (c) already existed on main (above). No failing-expected test needed: no invariance
failure was found in the card design or predictions. Open: the legacy/role-less table defaults and `roof.ts` K/W slots are not
exercised by any permutation test (roof calibration is CMYKW-only today).
