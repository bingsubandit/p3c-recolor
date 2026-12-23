Superseded on Dec 23 2026 by docs/design-system.md; kept as history.

# Design system (proposal, Phase 1, Dec 12 2026)

Status: proposal for Maia's approval. No app code changed. Tokens (`tokens.css`), the HTML mockups and PNGs are in the design scratch folder until approved. Method guidance: Anthropic's `knowledge-work-plugins/design` skills (Apache-2.0; read for process and checklists, nothing copied): design-system (tokens, components, states, docs), design-critique (hierarchy, consistency, first impression), accessibility-review (WCAG 2.1 AA).

Why: the live app defaults to words over visuals, has no icons, hovers or easing, no consistent colours, and no menu bar. Rules below: visual first (words go to tooltips and secondary text), one accent, every action has an icon, everything animates the same way.

## Colour

Warm-neutral greys so model colours are the only saturated thing on screen; one deep-teal accent (same family as today's `#2f5d62`, lighter for AA headroom). Light first; dark is an optional override (`[data-theme="dark"]`).

| Token                           | Light                                         | Use                                                 |
| ------------------------------- | --------------------------------------------- | --------------------------------------------------- |
| bg / surface / surface-2        | `#f4f4f2` / `#ffffff` / `#fafaf9`             | app and toolbars / panels / wells                   |
| viewer                          | `#e9e9e6` (radial to `#dcdcd8`)               | 3D stage, neutral mid-light so white and black read |
| border / border-strong          | `#e2e2de` / `#8e8e88`                         | dividers / control outlines                         |
| text / text-2 / text-3          | `#1d1d1c` / `#51514d` / `#6b6b66`             | primary / secondary / smallest allowed              |
| accent / hover / pressed / soft | `#1f6b73` / `#17565d` / `#104248` / `#e4f0f1` | primary action, selection, focus                    |
| ok / warn / danger              | `#17703f` / `#8a5200` / `#b0281c`             | always with an icon or shape                        |
| meter good / mid / bad          | `#1f6b73` / `#b87300` / `#c0392b`             | match meter                                         |

Dark: bg `#161615`, surface `#1e1e1d`, text `#ecece9`, accent `#6fbac3`.

Contrast (WCAG 2.1 AA: 4.5 text, 3 large text and UI graphics, computed from the hexes):

| Pair                                                      | Ratio                   |
| --------------------------------------------------------- | ----------------------- |
| text on white / on bg                                     | 16.87 / 15.32           |
| text-2 on white / on bg                                   | 7.97 / 7.24             |
| text-3 on white / on bg                                   | 5.36 / 4.86             |
| accent on white / on bg                                   | 6.16 / 5.59             |
| white on accent / on accent-hover                         | 6.16 / 8.31             |
| accent-hover on accent-soft                               | 7.14                    |
| ok on ok-soft / warn on warn-soft / danger on danger-soft | 5.33 / 5.61 / 5.54      |
| border-strong on white (control outlines, 1.4.11)         | 3.29                    |
| meter mid on white / meter bad on white                   | 3.82 / 5.44             |
| dark: text, text-2, text-3, accent on surface             | 14.10, 8.01, 5.13, 7.54 |
| dark: on-accent on accent; border-strong on surface       | 7.37; 3.07              |

Filament colours are data, not UI colours. A near-white filament (White) always gets an inset outline (30% ink) wherever it is drawn, so white reads on white. Status and match levels never rely on colour alone (icon, bar count, label).

## Type, spacing, radii, elevation

- Font: Inter if present, else system-ui. Numbers tabular. Scale (px): 11 caption and uppercase section labels (600, +0.06em), 12 secondary, 13 default UI, 15 panel title, 20 dialog and empty heading, 28 hero. Line height 1.25 tight, 1.4 UI, 1.55 body. Weights 400, 500, 600.
- Spacing: 4 px base, steps 4, 8, 12, 16, 24, 32, 48.
- Radii: 4 chips and inputs, 6 buttons, 8 cards and menus, 12 dialogs, pill for chips and bars.
- Elevation: flat panels separated by borders; e1 floating viewer controls; e2 menus, popovers, tooltips; e3 dialogs (plus scrim `rgb(29 29 28 / .42)`).

## Motion

| Use                                          | Duration                                                          | Easing                             |
| -------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------- |
| Hover and colour feedback                    | 100 ms                                                            | `cubic-bezier(.2,0,0,1)` (out)     |
| Press, focus ring, thumb, hover-reveal icons | 160 ms                                                            | out                                |
| Expand/collapse, panel slide                 | 240 ms                                                            | `cubic-bezier(.4,0,.2,1)` (in-out) |
| Dialog and menu in                           | 200 ms (out); leaving uses `cubic-bezier(.4,0,1,1)` and is faster |                                    |

Collapse animates `grid-template-rows: 0fr to 1fr` (no JS heights) and rotates the chevron 90 degrees. Under `prefers-reduced-motion: reduce` every duration becomes 1 ms (state changes stay, movement goes).

## Icons

Lucide (`lucide-static` 1.91.0), 24 px grid drawn at 16 px (14 small, 20 large), stroke 1.75, `currentColor`. Licence: ISC (checked in the package LICENSE); a subset derived from Feather is MIT. Both permit use and redistribution if the copyright and permission notices are kept: add the Lucide ISC and Feather MIT text to `Credits` and ship only the icons used (inline SVG).

| Action                                | Icon                                                 | Action             | Icon                  |
| ------------------------------------- | ---------------------------------------------------- | ------------------ | --------------------- |
| Open model                            | `folder-open`                                        | Recent             | `history`             |
| Export 3MF                            | `download`                                           | Export swatch card | `image`               |
| Undo / Redo                           | `undo-2` / `redo-2`                                  | Reset palette      | `rotate-ccw`          |
| Painted / Predicted                   | `palette` / `sparkles`                               | Wireframe          | `box`                 |
| See-through                           | `droplets`                                           | Lighting           | `sun`                 |
| Layers                                | `layers`                                             | Reset view         | `maximize`            |
| Hide / show colour                    | `eye` / `eye-off`                                    | Lock / unlock mix  | `lock` / `lock-open`  |
| Merge colours                         | `combine`                                            | Sort               | `arrow-down-up`       |
| Palette size                          | `palette`                                            | Filament switches  | `repeat-2`            |
| Printer / heads                       | `printer`                                            | Calibrate          | `aperture`            |
| Trust chip                            | `shield-check`                                       | Warning            | `triangle-alert`      |
| Wanted / How printed / After printing | `target` / `layers-2` / `camera`                     | Pick colour        | `pipette`             |
| Nudges                                | `sun`, `moon`, `flame`, `snowflake`, `plus`, `minus` | Help / dev page    | `circle-help` / `bug` |
| Close / confirm                       | `x` / `check`                                        | Upload (empty)     | `upload`              |

## Components and states

All interactive components: default, hover (`hover` fill), active (`pressed` fill, 0.5 px press), focus-visible (2 px accent ring with 2 px surface gap, never removed), disabled (text-3, border, no shadow, `not-allowed`), selected (`accent-soft` fill and accent text or a 3 px accent edge on rows).

- **Mix bar.** Stacked pill, segment widths equal the ratios, filament colours, 1 px dark separators, inset outline. Sizes 8 px (rows), 14 px (option lists), 20 px with in-bar % (inspector). Percentages and filament name in a tooltip on hover (row size); in-bar at 20 px.
- **Filament chip.** Dot plus name; slot variant adds the slot number and brand; selected, disabled variants.
- **Target to will-print pair.** Two touching swatches (left target, right predicted print), outlined, small version 46x30 in rows, large 112x56 in the inspector with an arrow dot. The row never shows two competing "which one is it" swatches: the left is always the model's colour, the right is what prints.
- **Match meter.** Five rising bars, filled count = level: Exact 5, Very close 5, Close 3, Noticeable 2, Different 1 (`matchLevel.ts`: thresholds ΔE00 0.8 / 1.8 / 3.3 / 6.7, sources in `docs/match-levels.md`). Very close fills all bars (Maia, Dec 12); Exact and Very close stay distinct in the label and tooltip. Colours: 3 to 5 teal, 2 amber, 1 red. Honesty cap: bars above the level the calibration can honestly claim are hatched, caption "as close as we can predict" (see the components sheet). Label text appears in the inspector and tooltip, not in the list.
- **Icon buttons.** 32 px (26 px inside rows), ghost by default, tooltip after 400 ms with the shortcut.
- **Collapsible section.** Chevron, icon, title, summary hint at right, 240 ms.
- **Sliders.** 6 px track, fill in the filament colour (white filament uses the outlined fill), 16 px thumb with border; hover grows 12%; disabled desaturates. Palette size has tick marks per allowed count; Switches shows its two ends as words below.
- **Dialog.** 1060 px, radius 12, e3, scrim; stepper header (numbered, done = check), body, sticky footer with the one primary action.

Pointer targets: 32 px toolbar, 26 px row actions (above the WCAG 2.2 AA minimum of 24 px; 44 px on touch layouts below).

## App shell

Order top to bottom: menu bar (32), toolbar (48), body, status bar (28).

- **Menu bar.** Brand, then File (Open model…, Open recent, Export 3MF…, Export swatch card…, Close model), Edit (Undo, Redo, Reset palette), View (Show original / predicted print, Wireframe, See-through parts, Lighting presets, Layers, Reset view), Printer (printer and heads, filament set, Sets…), Calibrate (Calibrate for my filaments…, Swatch card, Calibration status), Help (How it works, Credits, Developer page only in debug). File name at right.
- **Toolbar.** Left: open, undo, redo | Painted / Predicted print segmented control | see-through, wireframe, lighting, layers, reset view. Right: printer chip (P3C, 5 heads), Calibrate, then Export 3MF as the only filled button. Export opens the existing checklist dialog.
- **Layout.** Left panel 312 px: palette header (count, sort, hide all, merge), Palette size slider, Switches slider, column caption, the rows. Centre: viewer with orientation gizmo, zoom and a vertical layer slider (layers feature). Right inspector 344 px. Status bar: trust chip (calibration state), set summary, layer height and walls, model size, Credits.
- **Inspector instead of inline expansion: recommended.** For: the list keeps its position and every row keeps one height (inline expansion pushed the clicked row and the others around, the "super confusing" part); the full width of 344 px fits the three sections, a mix bar with sliders and a list of options without ragged buttons; the model stays visible next to the edited colour; same pattern as Figma, Blender and Photoshop, so it is known. Without a selection it shows a print summary (filament use, switches, print check), so it is never empty. Against: two places to look (row and inspector) and 344 px less viewer; it needs a selected row, so a merged multi-selection needs its own inspector state. Mitigation: the selected row is accented on the left edge and shares its pair swatch with the inspector header.
- **Inspector sections** (row redesign): Target colour (hex, picker), How it's printed (current mix bar, filament sliders, other options as mix bar plus meter, sorted by match), After printing (pick the printed colour from a photo, six nudges).
- **Responsive.** Under 1280 px the left panel narrows to 264 and the toolbar loses text labels (icons with tooltips). Under 1024 px the inspector becomes a drawer over the viewer that opens when a colour is selected (resizable 40%), the status bar keeps only the trust chip. Under 720 px (phone, mostly calibration photos) the menu bar collapses to a hamburger, the palette becomes a bottom sheet over the viewer, the inspector a full-height sheet, dialogs go full screen, targets grow to 44 px.

## Empty state, calibration dialog

- Empty: one drop zone (icon, "Drop a model to start", accepted formats as chips, Open model… primary, Try the example cube), the filament set as five chips below, Export disabled.
- Calibration: stepper (Print card, Photograph, Check outline, Fit), the filament set as chips, the photo with the auto-detected card outline (dashed), numbered corner handles and cell boxes, "Card found automatically", actions as icon-and-label buttons, photo thumbnails, "What the app read" (12 swatches), checks as icon rows, agreement bar, four tip tiles (filters off, soft light, white paper, RAW) replacing the long instruction paragraph; the details stay in tooltips and a Help link.

## Critique pass (design-critique and accessibility-review checklists on the mockups)

Changed: inspector overflowed and cut off "After printing" (option rows made one line: swatch, bar, meter; names in tooltip); the arrow between the large swatch pair was missing; the tooltip sat on the wrong button; the "Card found" badge covered corner 1 (moved to the photo's bottom edge); hex shown twice in Wanted (hint removed); wrapping text in the inspector header and the photo field shortened; segment separators in the mix bar were white (invisible next to White) and are now dark; swatch outline raised to 30% so white reads on white; status bar icons realigned; no column captions meant the pair meaning was undiscoverable (added Colour / Mix / Match captions); empty state had a stray divider.

Still open: keyboard order and menu mnemonics are specified but not built; screen-reader names for the mix bar ("Magenta 65 percent, Yellow 35 percent") and meter ("Noticeable, level 2 of 5") need `aria-label`s; real-font rendering on Windows untested; the meter thresholds belong to the row redesign.

## Round 2 (Maia's review, Dec 12)

Mockups: `design/r2/` in the design scratch folder (main with summary, main with inspector and a locked row, printer and filament set panel, calibration steps 2 and 3, export stepper steps 1 to 3, empty state). Supersedes the round 1 statements below where they differ.

- **Names, not codes.** No "M65 Y35" or "C M Y K" anywhere. Rows say "Colour 1" with the mix bar; full filament names and ratios are in the segment tooltip and in the inspector (sliders carry the full filament name). Works for any filament set.
- **Wording.** "Wanted" is "Target colour" everywhere (section, column caption, tooltips).
- **Inspector.** Approved. Opens on a click in the palette or on the model. With nothing selected it is the print summary.
- **Match meter.** Only shows how close the predicted print colour is to the target. Five rising bars, filled count = level (Exact 5, Very close 5 to Different 1), no honesty-cap hatching. Levels come from perceptual ΔE00 thresholds as the row redesign defines them; the final thresholds are Exact below 0.8, Very close below 1.8, Close below 3.3, Noticeable up to 6.7, Different above (`matchLevel.ts`, `docs/match-levels.md`). Very close fills all five bars like Exact (Maia, Dec 12), Close fills 3, so a good result reads full and teal, and amber and red are kept for results that really are off. Label text only in the inspector and tooltip.
- **View toggle.** Painted / Predicted print is a floating segmented control at the top-left of the viewport, with Reset view and the lighting preset picker beside it. The toolbar keeps only document and view-tool icons (open, undo, redo, see-through, wireframe, layers) and, at the right, printer, Calibrate and Export 3MF.
- **Lock.** One concept: the lock means "keep this mix". Setting a mix by hand (sliders or a picked option) locks the row. Clicking the lock unlocks and returns to the automatic mix. There is no "Back to automatic" button; Edit > Undo restores a hand-set mix. Locked state: filled lock icon (always visible, accent), a small lock badge on the swatch pair, a faint diagonal hatch on the row; the inspector shows a one-line banner "Mix kept. Click the lock for automatic."
- **Example model.** Generic owl figurine (SVG stand-in, nine colours). The real bundled model is chosen separately.
- **Print summary** (inspector, nothing selected): four tiles (print time, filament weight, layers, total switches with per-layer average), filament use as a stacked bar plus a list with grams and percent per filament, switches-per-layer sparkline. Time and grams carry "≈" and the note that Studio shows its own figures. Example of the comparison the build step will validate: the 64-tile test file, Studio says 89 min and 16.42 g, the app shows "≈ x min", "≈ y g" and the export step shows both with the difference. No "Print check" list; checks belong in the export flow.
- **Export flow** (stepper dialog opened by Export 3MF): (1) Summary: print time, weight, layers, switches, and the slots table (head number, filament, calibration state, ≈ grams, colours using it); (2) Match in Studio: the existing checklist content (layer height, walls, infill, shells, prime volume, flush, sublayers; the Studio steps) plus an estimate check with Studio's time and weight entered by the user; (3) Download.
- **Calibration dialog.** Steps: 1 Print the card, 2 Take photos, 3 Upload and confirm, 4 Results. Step 2 holds all photo instructions as icon tiles (light, white paper, filters off, card upright and flat, 2 or more photos) and a camera-positions diagram. Step 3 only says what to do there: confirm the detected outline, drag a corner, add photos. "Check outline" became "Upload and confirm".
- **How calibration is shown.** Calibrating is the natural first step but optional: the empty state has a non-blocking "Calibrate for accurate colours" card and the status bar a link. Every filament chip carries a state with icon, colour and text: Calibrated (check, green), Not calibrated (alert, amber), Calibrated on another printer (arrows, blue). The status bar says "3 of 5 filaments calibrated" with a five-dot strip (also in the palette header). Swapping one filament makes only that filament "not calibrated"; rows whose mix uses a non-calibrated filament get a small alert marker next to the meter, whose tooltip says the prediction is less certain. A small card ("New Black: 2 colours less certain", "Calibrate Black") sits above the rows and in the Printer and filaments panel, covering only mixes that use the new filament. Needs technical verification later: that a card limited to the mixes of one new filament can be fitted without re-fitting the others.
- **Icons added**: `circle-alert`, `circle-dashed`, `clock`, `weight`, `file-down`, `ruler`, `move`, `ellipsis`; filled `lock` for the locked state.

### Critique pass, round 2

Changed after running design-critique (hierarchy, consistency) and accessibility-review (contrast, targets, focus, labels): row text collided with markers and actions (rows now hold name, bar, one marker slot, meter and a fixed action slot); the secondary filament names truncated to "Ma..." so they moved to the tooltip; the inspector overflowed (lock banner and option list shortened); the calibration tooltip was misplaced; step 2 left half the dialog empty (diagram enlarged, dialog height reduced); export steps 1 and 2 had dead space (shorter dialog). Open accessibility items: aria-labels for mix bar, meter and calibration markers (state must not rely on colour; it also has an icon and text); lock needs `aria-pressed`; hatch on locked rows is decoration only.

## Build step 1 (Dec 12, live)

App shell and foundation are built: tokens (`app/src/styles/tokens.css`, `ui.css`; every ad-hoc colour in `App.css` and `Calibration.css` now a token), Lucide icons as inline SVG (`scripts/gen_icons.mjs` writes `src/lib/iconPaths.ts`, notices in Credits), menu bar (ARIA menubar, keyboard), toolbar, status bar, Painted / Predicted print overlay with Reset view, empty state, hover/active/focus-visible/disabled states, tooltips after 400 ms (`data-tip`), breakpoints 1280 / 1024 (stacked with tabs) / 720 (hamburger, bottom toolbar, 44 px targets).
Left as is for step 2 (row redesign owns them): the palette and the print summary inspector. Columns are still printer and filaments at the left, colours at the right; they swap when the inspector lands. Undo, redo, wireframe, layers, lighting presets and Open recent are not built, so their menu items and buttons are absent.

## Build step 2 (Dec 13, live)

Workspace, inspector, lock, match meter and calibration state per filament are built (`app/src/styles/workspace.css`, `components/{PalettePanel,Inspector,RowEditor,Meter,PrintSummary,FilamentStatus,PrinterPanel}.tsx`).

- **Layout.** Palette 312 px (264 under 1280), viewer, inspector 344 px (draggable splitter, width kept in the session). Without a model there are no side panels: the drop zone has the stage. Under 1024 px the inspector is a drawer over the viewer that opens when a colour is selected (close button, or click the selected row again); under 720 px the palette is a bottom sheet (the grip button folds it to its header) and the inspector a full-height sheet. Printer and filaments live in the Printer menu and the toolbar printer button: a panel under the toolbar (full screen on a phone) with the printer card, the filament set with a state chip per filament, and the set editor.
- **Rows.** One fixed height (54 px): merge tick, "Colour N" (model order, so sorting never renames), target to will-print pair with arrow, mix bar (segment tooltip: full name and share; accessible name "Magenta 65 percent, Yellow 35 percent"), a marker slot (amber alert when the mix uses an uncalibrated filament), the meter, hide and lock. Hide and an unlocked lock appear on hover or focus (always on touch); a locked row shows its lock, the badge on the pair and a faint hatch. Selected row: accent left edge. Rows have no badges; "solid part", "see-through" and "print correction applied" are in the inspector header.
- **Inspector.** Opens on a row click or a click on the model. Header (pair, name, share, meter with word, close, hide, lock), "Mix kept. Click the lock for automatic." banner when locked, then Target colour, How it's printed (current mix bar, one slider per filament, "Other options" sorted by match, each a swatch, mix bar and meter) and After printing (folded until asked, so the inspector fits a 768 px laptop). Nothing selected: print summary.
- **Print summary** shows filament use (share of the coloured surface, not grams), switches (total and per layer, a lower bound from the mesh heights, `lib/printSummary.ts`) and a dashed slot "Time, filament weight and layers: not yet" for step 3.
- **Lock.** One concept (`lib/keepMix.ts`). Hand-setting a mix (slider or option) locks the row; the lock on an automatic row keeps its mix; the lock on a locked row drops the mix and solves it again (automatic). No "Back to automatic" button. Undo and Redo (`lib/undo/`, toolbar and Edit menu name the step, Ctrl/Cmd+Z, Shift+Ctrl/Cmd+Z or Ctrl+Y; not inside text fields or while a dialog is open) restore the whole palette state, hidden rows, the switch slider and the selection, so a hand-set mix an unlock replaced comes back. A drag, a held key or a typed value is one step. Loading or clearing a model empties the trail. Re-solves after a correction or a re-bake are their own labelled steps.
- **Meter.** Five rising bars from `matchLevel().bars` (Exact and Very close 5, Close 3, Noticeable 2, Different 1); 3 to 5 teal, 2 amber, 1 red; the word only in the tooltip, the accessible name ("Very close, level 5 of 5") and the inspector.
- **Calibration state per filament** (`lib/filamentStatus.ts`, from `sets.calibrationStatus()`, which already holds optics and the printer they were fitted on per filament): calibrated (check, green), not calibrated (alert, amber), calibrated on another printer (arrows, blue, only when the active printer is comparable and differs). Shown as dots in the palette header and the empty-state chips, as chips in the Printer panel, and as "N of M filaments calibrated" with a link in the status bar. A row whose mix uses a not-calibrated filament gets the marker, its meter tooltip says the prediction is less certain, and a note above the rows counts them. "Calibrate the rest" opens the normal calibration dialog; the "Calibrate the new filament" card is not built (needs the technical check named above).

Deviations from the mockups: the inspector has a close button and After printing is folded; the merge tick sits before the row name (merge needs it); the left panel shows the switch slider and, for textured models, the palette-size slider, with the older Optimizer (Advanced), Print check and swatch sections below the rows; no Sort and Merge icons in the palette header (the select and the merge bar stay); the layer slider, lighting presets and the orientation gizmo are not built; below 1024 px the summary is not reachable (no selection, no drawer).

## Build step 3 (Dec 13, live)

Print estimates and the export stepper. Method, constants, held-out errors: `docs/print-estimates.md`.

- **Print summary** (`components/PrintSummary.tsx`): four tiles (time and weight as ranges with "≈", layers, switches with the per-layer mean), filament use as bar and list with grams per head and percent, switches per layer. The numbers come from the export itself (`lib/printEstimate.ts`); switches are exact counts of the sub-layer stacks (no longer a lower bound), filament use is grams (no longer surface share).
- **Export stepper** (`components/ExportDialog.tsx`): Export 3MF opens a dialog with three steps. (1) Summary: tiles, warnings, the filaments by head with calibration state, grams and use. (2) Match in Studio: settings to keep as check rows (layer height, walls, infill, top / bottom shell, sub-layers, prime volume, flush into infill), the Studio steps, an estimate check where the Studio time and weight are typed and compared with ours. (3) Download. The file is built when the dialog opens, so every exporter refusal (mixed-filament limits, materials rule, empty export) shows on step 1 and blocks Next; the download saves the built bytes. One primary action in the sticky footer (the download button is the body's action on step 3).
- **Under 1024 px** a toolbar button "Print summary" opens the inspector drawer with nothing selected; the summary has a close button there.
- **Undo** now also covers hide / show and the switch slider (the history holds the palette, the hidden rows and the optimizer parameters). The automatic re-solves are still not undoable.

## Build step 4 (Dec 13, live)

Calibration dialog as a stepper and viewer lighting presets.

- **Calibration dialog** (`components/CalibrationDialog.tsx`, `CalibrationSteps.tsx`, `Stepper.tsx`, the export dialog's `xd-*` shell). (1) Print the card: card preview, filament chips with their calibration state, print time and grams of the card (`lib/calibration/cardEstimate.ts`, the same estimate as the print summary), Download card .3mf. (2) Take photos: four tip tiles (filters and Live Photo off, soft diffuse light with no lamp at the mirror angle, white paper in the frame, RAW if available; details in tooltips), two wide tiles (card upright and flat, 2 or more photos), a camera-positions drawing, and a Help section with the full protocol text (the header help button opens it). (3) Upload and confirm: the photo with its automatic outline, "Card found automatically", the photo list with thumbnails (any number; a soft warning beyond `PHOTO_WARN_AFTER`, `lib/calibration/photoBudget.ts`), "What the app read" swatches, and "Confirm the card, read colours" (enabled once as many cells are read as a fit needs, the old rule). (4) Results: agreement bar (median dE00 of prediction against print, filled by the match level of `matchLevel.ts`; before and after once fitted), check rows with icon and word (cells read, each photo-quality issue as warning or problem, spread between photos), the "Fit anyway" override for blocking issues, Fit and rebuild table, per-filament status, the cell table, export, import and reset of the calibration. Every earlier check, refusal and behaviour is kept; the photos stay mounted when going back. The swatch dialog (project swatch) keeps its single page.
- **Lighting presets** (`lib/viewerLighting.ts`, `lib/viewerLightPrefs.ts`, `components/LightPicker.tsx`): a menu next to Reset view and in the View menu; the choice and each preset's key direction persist in `localStorage` (`p3c.viewerLight`). A small dial in the viewport corner (non-default presets) moves the key light: angle is the azimuth seen from above, distance from the centre the elevation; arrow keys nudge, double-click resets. Rule for all presets: white lights only, no colour grading, no tone mapping; exposure is fixed by one rule, the brightest possible face shows exactly its own colour (peak shade 1, found by a sphere search and pattern-search refinement), the same white point as Colour-true. Light directions follow the camera's azimuth and stay above the bed plane.

| Preset                | Parameters (relative shares, before the exposure rule)                                            | Why                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Colour-true (default) | ambient 1/2, headlight 1/2                                                                        | A face toward the camera shows exactly its predicted colour; the old rig, unchanged. |
| Studio                | ambient 0.2; key az -35 el 40 share 0.6; fill az +45 el 15 share 0.25; rim az 180 el 45 share 0.3 | Three-point lighting, key to fill about 2.4 to 1.                                    |
| Window                | sky 0.35, ground 0.12; key az -60 el 30 share 0.55                                                | One soft side light and a sky fill; the floor returns about a third of the sky.      |
| Overhead              | sky 0.25, ground 0.05; key el 90 share 0.65                                                       | A ceiling lamp: top faces bright, walls dim.                                         |
| Backlit               | ambient 0.12; key az 180 el 25 share 0.8; white background                                        | A light panel behind the model: see-through material glows, opaque parts stay dark.  |

Deviations from the mockups: the camera-position drawing is a small stand-in; the photo list shows a state text per photo instead of "Outline confirmed" (the app cannot know the user confirmed); the dial sits bottom left of the viewport. Backlit changes the background to white and lights from behind; three.js transmission samples the rendered scene, not lights, so its translucency comes from the bright background, not from light passing through.

## Build step 5 (Dec 13, live)

Left panel and wording polish. Visual first, words in tooltips.

- **Palette header** (`PalettePanel.tsx`: `PaletteTools`, `components/Popover.tsx`): icons for sort (`arrow-up-down`, a menu of Model order, Largest first, Worst match first), the far-from-target filter (`triangle-alert` with a count badge; pressed lists only those rows; shown only while a colour is far), show all hidden colours (`eye`, only while something is hidden) and palette settings (`settings`). The "N far from the target" label, the Model order select and the Show all text button are gone. The filament dots moved to the status chip.
- **Palette settings popover**: the Palette size slider (up to `maxPaletteColors`; its top end is no limit), the error curve (ΔE00 against the original colours by palette size, the same number as the total below it), the mixed-filament count and total DeltaE00, Re-optimise all (its explanation is a tooltip). The gear shows a dot while a size is set. The merge threshold and the mixed cap are gone; the switch slider is "Simpler mixes ↔ Closer colour" (a per-component cost). A row whose target the gamut map moved carries a dashed-circle marker (outside what the set can print); the header triangle badge counts rows far from their target, a different thing.
- **Removed**: the Optimizer and Print check sections and the two swatch buttons with their paragraph. The print check lives in the export stepper (step 2). The corrections actions moved to menus: File > Export / Import print corrections, Edit > Reset N print corrections. Results of these and of the swatch download show in a dismissible status note on the stage (`.stageinfo`).
- **Swatches** moved to the Calibrate menu: "Print a swatch of this model's colours" and "Photograph a printed swatch..." (the explanation is the item's tooltip, `MenuEntry.hint`). `SwatchPrint.tsx` now exports `saveSwatch` and `swatchHint`.
- **Status bar**: one chip (`TrustChip`): trust icon, short label and the filament dots; its popover holds the details, "N of M filaments calibrated" and "Calibrate the rest". The long "Predictions assume 3+ walls..." sentence is a short chip "Assumes 3+ walls" whose tooltip (and accessible name) carries the full text. Hidden under 720 px.
- **Spelling**: British "colour" in all user-facing strings (a script over string literals, JSX text and regex literals; code identifiers, CSS and file formats unchanged).
- **Checks run**: design-critique (one primary action, one accent, no duplicate blocks, icons carry tooltips) and accessibility-review (every icon button has an accessible name, popovers are dialogs with Escape returning focus, tooltips show on keyboard focus, the status note is focusable, state never by colour alone). Fixed on the way: a long nowrap tooltip in the header and dots tooltips in the status bar made the phone page scroll sideways.
