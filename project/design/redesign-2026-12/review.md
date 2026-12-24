Direction, not specification: docs/design-principles.md says how to use it.

# P3C Recolor: design review and redesign plan

Reviewed: main at `2e6c2e2`, built locally, 23 Dec 2026, at 1440x900, 1024x768 and 390x844. Pictures: `before/` (d = 1440, m = 1024, p = phone), `after/`, and all new screens on one page in `mockup.html`. Model, photo, weights and times in the mock-up are made-up examples; the card photo is the synthetic test photo.

## 1. Verdict

The parts are careful, but the app explains itself instead of showing itself. Three causes:

1. **Every fact got its own sentence, and nobody removed the old one.** "Not calibrated" is said up to eight ways on one screen.
2. **There is no object for "what is loaded".** Printer, set, calibration and file live in five places with four names.
3. **The design system asked for the wrong thing.** It allows 11 to 13 px type, one teal for everything (buttons, sliders, meters, charts, warnings), a desktop menu bar plus toolbar plus status bar, and "words go to tooltips". Tooltips hide words; they do not replace them with a picture.

## 2. Findings, most severe first

Severity: S1 = user is misled or stuck, S2 = slows or confuses everybody, S3 = looks poor.

| #   | Sev | Finding                                                                                                                                                                                                                                                                                              | Evidence                                                                                          |
| --- | --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 1   | S1  | **A calibration can only be exported or cleared after uploading a new photo.** The buttons sit at the bottom of step 4, and step 4 opens only after "Confirm the card". There is no "clear everything" at all.                                                                                       | `CalibrationDialog.tsx:363,474`; `Stepper.tsx` links only finished steps; `d-36-cal-4-bottom`     |
| 2   | S1  | **Errors and results appear behind the view toolbar.** With a model open, "Could not load model" is partly covered at 1440 and fully covered on the phone (0 of 9 test points visible). "Saved my setup" is covered too. Same z-index, later in the page wins.                                       | `workspace.css:36,1427`, `ui.css:382`; `d-62-model-error`, `p-62-model-error`, `d-60-setup-saved` |
| 3   | S1  | **Not clear what is loaded.** The chip says "Estimate only (published colour + TD)" but not which set. The toolbar says "P3C · 5 heads" but not which set. The set name is only inside a panel. Nothing says whether it is saved to a file.                                                          | `d-10-model`, `d-06-printer`                                                                      |
| 4   | S1  | **The state colour is wrong.** The "Estimate" and "Partly calibrated" chips are filled in the same teal as the main buttons, so a warning looks like the primary action. Only "calibrated" and "stale" have their own colour.                                                                        | `ui.css:693-698`; `d-10-model`, `d-71b-trust-partial`                                             |
| 5   | S1  | **The state is briefly false.** After one spool is swapped, all five show "estimate" and "0 of 5 calibrated" while the colours update; seconds later it says 4 of 5. The panel had just promised the others stay calibrated.                                                                         | `d-75-printer-partial` against `d-75b-printer-partial-settled`                                    |
| 6   | S1  | **The phone workspace is broken.** "Simpler mixes" prints over "Match colours" and its slider is pushed off the left edge; the view and orientation bars run off the right; the calibration footer clips "Next: upload photos"; the model name and "Clear model" do not exist.                       | `workspace.css:852`, `ui.css:596`; `p-10-model`, `p-31-cal-2-photo`                               |
| 7   | S2  | **Same message many times.** With an uncalibrated set: chip, five badge dots, amber box over the palette, a marker on each row, a mark on the selected colour, "estimate" on each spool, "0 of 5 calibrated", a table status line, a second list under Advanced, and a full paragraph in the export. | `d-10-model`, `d-08-printer-open-folds`, `d-41-export-1`                                          |
| 8   | S2  | **The wrong button is primary.** Step 1 of the calibration exists to download the card, but "Next" is filled and "Download card" is outlined. In Results the action ("Fit and rebuild table") is mid-page in internal language, and the footer offers "Done", which leaves without applying.         | `d-30-cal-1-print`, `d-35-cal-4-results`                                                          |
| 9   | S2  | **Calibration is a manual, not a guide.** Step 2 with help open holds 338 words, much of it said twice; the swatch check is a separate old-style page of 396 words with an 8-point list. Results is a table of hex codes and "dE00".                                                                 | `d-31b-cal-help`, `d-50-swatch-unsaved`, `d-38-cal-applied`                                       |
| 10  | S2  | **Three warnings on every colour row.** A dashed circle, an amber exclamation mark and a red bar sit side by side, overlapping at 1024 and on the phone. When every row warns, none does.                                                                                                            | `m-10-model`, `p-10-model`                                                                        |
| 11  | S2  | **Too many bars and duplicate routes.** Menu bar, toolbar, two floating bars, palette header, status bar. Calibrate can be started from seven places; File menu, toolbar and landing repeat one another.                                                                                             | `d-10-model`, `App.tsx:1709`                                                                      |
| 12  | S2  | **The orientation bar takes the best place** on the stage permanently, as X+ X- Y+ Y-, for something done once. At 1024 it covers the print summary.                                                                                                                                                 | `OrientBar.tsx`; `m-10-model`                                                                     |
| 13  | S2  | **Selecting a colour on the far side gives a grey model.** Everything else is washed out and nothing says the colour is behind.                                                                                                                                                                      | `d-11-colour-selected`                                                                            |
| 14  | S2  | **Credits open off the screen.** The popover starts at the link, at the right edge, and makes the page scroll sideways.                                                                                                                                                                              | `App.css:843`; `d-05-credits`                                                                     |
| 15  | S2  | **Raw errors reach the user**, including a link to a zip library's documentation.                                                                                                                                                                                                                    | `d-62a-model-error-landing`                                                                       |
| 16  | S2  | **Export takes three steps for one decision.** Four paragraphs come first; the black spool sits below the fold; the last step is one button on an empty page (18 words).                                                                                                                             | `d-41..43`                                                                                        |
| 17  | S3  | **Duplicated lists.** Filament lists appear in the print summary, the spool panel (twice), the export, and the calibration dialog (twice).                                                                                                                                                           | as named                                                                                          |
| 18  | S3  | **Teal is both interface and cyan's neighbour.** It fills sliders, meters, charts and selections right beside the colours being judged. The greys are slightly warm as well.                                                                                                                         | `tokens.css`                                                                                      |
| 19  | S3  | **Unstyled remains.** Browser-default select and disclosure triangles, two button styles side by side, "Close" as text in one dialog and a cross in the next, UPPERCASE grey section titles.                                                                                                         | `d-06-printer`, `d-52-swatch-photo`                                                               |
| 20  | S3  | **Small type and targets.** Much text is 11 to 12 px. Up to 15 controls per desktop screen, and up to 17 on the phone, are under 24 px in one direction.                                                                                                                                             | counts in section 3                                                                               |

## 3. Every screen: words, decision, what happens to the text

Words are counted by script on the front layer (the open dialog, else the whole page), numbers included, scrolled text included. "Now" at 1440, phone in brackets. The before pictures show the small test cube and the new ones an eight-colour example, so the comparison is slightly in the old app's favour. New numbers are counted on the mock-up; the setup number is the difference to the same screen without the panel. "About" marks a count by hand.

| Screen                       | User decides                                  | Now                 | New                          | Budget     |
| ---------------------------- | --------------------------------------------- | ------------------- | ---------------------------- | ---------- |
| First visit                  | open a model; are these my spools             | 120 (103)           | 43 (37)                      | 45         |
| Return visit                 | open a model                                  | 62 (45)             | 26                           | 30         |
| Model open                   | which colour to look at; export               | 189 (87)            | 29 (20)                      | 35         |
| Colour selected              | accept or change the mix                      | 196 (176)           | 50 (26)                      | 60         |
| See-through part, correction | how clear; what the print looked like         | 240 (220)           | 68                           | 70         |
| Setup                        | which spools, set, printer; save, load, clear | 224 (224)           | 33 (36)                      | 45         |
| Filament picker              | which spool                                   | 526 (526)           | 48                           | 30 + names |
| Calibrate, print             | download the card                             | 190 (184)           | 14 (12)                      | 20         |
| Calibrate, photo tips        | take a good photo                             | 338 with help (331) | 21 (18)                      | 25         |
| Calibrate, card found        | is the outline right                          | 200 (194)           | 14 (9)                       | 20         |
| Calibrate, not found         | tap the corners                               | about 220           | 18                           | 25         |
| Calibrate, result            | keep it; save the file                        | 285 (277)           | 19 (16)                      | 30         |
| Swatch check                 | print and photograph the model's own mixes    | 396 (396)           | same dialog, about 20 a step | 25         |
| Export                       | download                                      | 198 + 187 + 18      | 52, then 25                  | 55         |
| Clear setup                  | save first or not                             | does not exist      | 26                           | 30         |
| Load conflict                | whose version                                 | about 35            | 24                           | 30         |
| Message                      | act or ignore                                 | up to 45            | 3 to 8                       | 10         |

### Text by text

| Where                    | Now                                                                      | Verdict         | New text or place                                                                                                        |
| ------------------------ | ------------------------------------------------------------------------ | --------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Landing                  | "First time here? Three quick steps" and three paragraphs                | remove          | "Your spools?" with five spools; Yes, Change, Load setup file                                                            |
| Landing                  | "Print a small card and photograph it, so the colours match..."          | shorten         | "Calibrate for true colours", picture, clock 2-3 h, weight 22-33 g                                                       |
| Landing                  | "P3C · Starter set · colours are estimates, and you can print with them" | symbol          | setup chip: "Starter set", dashed ring, "Estimate"                                                                       |
| Status bar               | "Estimate only (published colour + TD)"                                  | symbol          | "Estimate" in the chip                                                                                                   |
| Status bar               | "0.20 mm · 3 walls"                                                      | move            | export, "Keep"                                                                                                           |
| Status bar               | "Build ..."                                                              | move            | More > Credits and version                                                                                               |
| Trust popover            | two paragraphs on estimate and calibrated                                | help            | Setup, tap the status: "Estimate: worked out from the maker's colour. Calibrated: measured from your print."             |
| Trust popover            | "Some colours mix black with a colour; these are the least accurate..."  | move            | on those colours only, in the inspector: "Black mix, less certain"                                                       |
| Palette                  | "Keep hue: colours the printer can't reach... Closest colour: ..."       | picture         | two pictured buttons; one-sentence tooltip each                                                                          |
| Palette                  | "3 colours less certain: Cyan, Magenta... are not calibrated"            | remove          | chip says it once; if only some are estimated, that filament's part of the mix bar is hatched                            |
| Palette                  | row markers                                                              | symbol          | match bars only; "2 differ" on top filters the list                                                                      |
| Palette                  | "Your colour edits are kept, so the texture's colours were not redone."  | message         | "Your colour edits were kept"                                                                                            |
| Print summary            | four tiles, list, two notes, hint                                        | symbol          | one line: clock, weight, changes; opens a small panel. "about" and "Studio shows its own" become a tooltip on the range  |
| Inspector                | "The colour you want on the model, as the model has it..."               | remove          | halves labelled "Model" and "Print"                                                                                      |
| Inspector                | "Which filaments are mixed. Setting it by hand keeps the mix..."         | symbol          | "Mix"; lock with "Kept"                                                                                                  |
| Inspector                | "Printable mixes only: steps of 5%..."                                   | behaviour       | slider snaps; tooltip at the limit: "3 spools at most"                                                                   |
| Inspector                | "Tell the app what your print of this mix looks like..."                 | shorten         | "Printed it? Correct the colour" and six colour previews                                                                 |
| See-through              | "The part is printed through its volume with 100% infill..."             | move            | export, one line: "See-through part: 100% infill"                                                                        |
| See-through              | "Add a clear or tinted filament to print this see-through."              | shorten         | "Needs a clear or tinted spool", Add                                                                                     |
| Printer                  | heads field, two notes, "a head in the middle is not for colour"         | remove          | count goes away. A spool can be marked "Not for colour" in its own menu                                                  |
| Printer                  | "Every filament has its own print head, so changing colour is quick..."  | remove          | time and weight already include it                                                                                       |
| Filaments                | "Starter set. Colours are estimated... makes your own copy."             | remove          | first change renames the set "My CMYKW"; undo covers it                                                                  |
| Advanced                 | "Colour table: ... recipes baked from default optics" and rebuild        | help            | rebuild runs by itself; "Try again" appears only after a failure                                                         |
| Picker                   | "TD is how far light travels through the filament..."                    | symbol          | drop symbol with "5.2 mm"; tooltip "Light passes 5.2 mm (TD)"                                                            |
| Calibrate, print         | card dimensions and strip explanation                                    | remove          | picture; size goes in More                                                                                               |
| Calibrate, photo         | six tiles, camera drawing, full protocol                                 | picture         | four pictures: window light, no lamp glare, white paper behind, straight on with filters off. RAW is named on the button |
| Calibrate, photo         | "The app does not know which card you printed..."                        | move            | shown only if reading fails or two cards are known: "Which card?"                                                        |
| Calibrate, photo         | strips unusable, snap corners, mark white paper                          | move            | More; opens by itself when the reading needs it                                                                          |
| Calibrate, photo         | photo problems and "To fix"                                              | keep, shorten   | one line each, symbol first: "Too dark: more light". Blocking ones red with "Retake" and "Use anyway"                    |
| Results                  | "Refits each filament's optics... rebakes..."                            | remove          | "Use these colours" starts it; progress ring                                                                             |
| Results                  | hex table, dE00                                                          | help            | "Numbers" fold                                                                                                           |
| Export                   | estimate paragraph                                                       | symbol          | dashed rings on the spools to load                                                                                       |
| Export                   | orientation note                                                         | keep as picture | "This side up. Tipping changes colours." on every export                                                                 |
| Export                   | 3+ walls note                                                            | keep as picture | "3+ walls. Fewer changes colours." on every export; amber if the file itself has fewer                                   |
| Export                   | "3 colours are far from the painted colour (#1, #2, #3)..."              | picture         | "2 colours will look different" with the pairs                                                                           |
| Export                   | eight settings, five steps, estimate check                               | help            | "Studio settings" button; three pictures after the download                                                              |
| Load error               | raw library text                                                         | shorten         | "broken.3mf could not be read", Open another; raw text under Details                                                     |
| Storage                  | 45 words                                                                 | shorten         | "This browser cannot save", Save file; chip shows "Not saved"                                                            |
| Storage, table not saved | 26 to 32 words, three variants                                           | shorten         | "Calibration not fully saved", Save file                                                                                 |
| Saved setup              | 30 words                                                                 | shorten         | "Setup saved"                                                                                                            |
| Late estimate            | "A finished estimate found a closer match for 3 colours."                | shorten         | "3 colours have a better mix now", Update. Tooltip: "Export again after updating"                                        |
| Held corrections or fits | 30 to 45 words                                                           | shorten         | "2 older corrections: use for My CMYKW?" Use, Discard                                                                    |

### Trust and safety text: where each one lives

| Must not be lost                                       | New place                                                                                                   |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| Estimated or calibrated, how many                      | setup chip, always visible; rings on spools                                                                 |
| Calibrated on another printer                          | chip: "Calibrated on a P3C"                                                                                 |
| Orientation, 3+ walls, 0.2 mm                          | "Keep" in every export                                                                                      |
| Colours that cannot be reached                         | "2 differ" in the palette, pairs in the export, "out of reach for this set" in the inspector                |
| No white, or no black and white: paper needed          | Photo step: the paper picture turns amber, "White paper needed"; reading stays refused without it, as today |
| No opaque black                                        | Print step, amber line: "No solid black: less exact"                                                        |
| No white spool: another filament fills unmatched parts | export, amber: "No white: Cyan fills unmatched parts"                                                       |
| Different materials do not mix                         | Setup, under the spools: "PLA and PETG are not mixed"                                                       |
| Single filament                                        | Setup: "Add a second spool to mix"                                                                          |
| Simplified estimate after a failure                    | chip: "Rough estimate", Try again                                                                           |
| Storage blocked                                        | message plus chip "Not saved"                                                                               |

## 4. What is loaded: one indicator

Today "loaded" can mean six things: the open model; the active printer; the active filament set; calibrations (belonging to each filament, shared by sets); colour corrections; the setup file, which is only a copy of the last four. The user should learn two words: **model** (left of the bar) and **setup** (right of the bar).

**The setup chip** is always in the top bar on every screen and size (dialogs on the phone cover it). It shows the spools in order, the set's name and one status symbol with words. Tapping it opens Setup.

| State                                       | Rings                    | Words                         | Main action inside        |
| ------------------------------------------- | ------------------------ | ----------------------------- | ------------------------- |
| Nothing of the user's                       | dashed                   | Starter set / Estimate        | Calibrate                 |
| Own set                                     | dashed                   | name / Estimate               | Calibrate                 |
| Some calibrated                             | mixed                    | name / 4 of 5 calibrated      | Calibrate Sun yellow      |
| All calibrated                              | solid                    | name / Calibrated             | Recalibrate               |
| Calibrated elsewhere                        | solid                    | name / Calibrated on a P3C    | Calibrate on this printer |
| Every spool measured, but never as this set | solid                    | name / Calibrated separately  | Calibrate together        |
| Colours updating                            | keep the last true rings | name / Updating 62%           | Stop                      |
| Latest calibration not in use               | dashed                   | name / Calibration not in use | Try again                 |
| Estimate failed                             | dashed                   | name / Rough estimate         | Try again                 |
| Browser cannot store                        | as is                    | name / Not saved              | Save file                 |

Priority when several apply: Not saved, Updating, Not in use, Rough, Elsewhere, count.

In Setup:

- **Switch**: "Other sets"; one tap; undoable.
- **Save**: writes the file. Below: "Saved 20 Dec", "Changed since 20 Dec" or "Not saved to a file".
- **Load**: adds what is new. If something differs: "Two versions of My CMYKW", shown side by side: Keep mine, Use the file, Cancel. With several, one row each and one choice for all, as today.
- **More** (dots): Rename, Duplicate, Forget calibration, Delete set. "Forget calibration" says which sets share those spools: "Also used in CMY."
- **Clear**: see below.

**Clear, exact wording**

> **Clear this setup?**
> Removed: 2 filament sets · 5 calibrations · 4 colour corrections · 1 added printer · 1 downloaded card
> Stays: lighthouse
> [Cancel] [Clear] [Save file and clear]

Rows with zero are left out. Clearing keeps the open model and the viewer light. "Save file and clear" clears only after the browser accepted the download; a cancelled save stops it. A browser cannot prove that a file reached the disk, so the backup below is kept either way.

Afterwards the chip reads "Starter set / Estimate" and a message says "Setup cleared", Undo. A complete copy stays in the browser until the next clear, and Setup shows "Restore cleared setup". If that copy cannot be stored, plain "Clear" is disabled and the dialog says "Save a file first".

Closing the model is separate: model name > Close model, undoable as today.

## 5. Design direction

**Only the plastic has colour.** The interface is neutral grey, white and near-black, so the model and the spools are the only strong colours and are judged fairly. The filament spool is the app's one recurring picture: solid ring measured, dashed ring estimated. Three status colours carry one meaning each.

### Rules

1. A picture or symbol first, then at most four words, then nothing.
2. A fact is shown once per screen, at the place where it can be changed.
3. One filled button per layer: the thing the user came to do.
4. Green = measured or done. Amber = look here. Red = cannot continue. Never used for decoration, never without a shape.
5. No sentence in the workspace. Sentences live in help and tooltips.
6. Everything destructive lists what goes and can be undone.
7. No internal words: table, bake, fit, optics, recipe, role, slot, dE, unexplained TD.

### Tokens

| Token                      | Value                              | Contrast                     |
| -------------------------- | ---------------------------------- | ---------------------------- |
| stage                      | `#DADADA`                          | true neutral                 |
| surface / fill / line      | `#FFFFFF` / `#F1F1F1` / `#E2E2E2`  |                              |
| ink (text and main button) | `#161616`                          | 18.1 on white, 12.9 on stage |
| ink-2 / ink-3              | `#555555` / `#6C6C6C`              | 7.5 / 5.3 on white           |
| control outline            | `#8C8C8C`                          | 3.4                          |
| ok / soft                  | `#15783C` / `#E3F4EA`              | 5.6 / 4.9                    |
| warn / on soft             | `#A65A00` / `#8A4A00` on `#FFF0D8` | 5.1 / 6.1                    |
| warn, graphics only        | `#C26A00`                          | 3.9                          |
| bad                        | `#C1271B`                          | 5.9                          |

Type: Figtree (SIL Open Font License, 20 KB, embedded; today the app names Inter but ships no font, so each device looks different). Sizes 12, 14, 16, 18, 22, 50. 14 is the default; 12 only for captions. Tabular figures.
Space: 4 px grid. Radius: 9 controls, 14 cards, 18 dialogs. Bar 60. Row 60. Buttons 40 (44 in dialogs, 46 to 50 on the phone). Icon targets 40, phone 44. Focus: 2 px ink ring with a 2 px white gap. Shadows only on things that float.

### Symbols (each has exactly one meaning; `after/d17-symbols.png`)

Solid ring: calibrated spool. Dashed ring: estimate. Green check: done, measured. Amber triangle: look here. Red octagon: cannot continue. Grey arc: working. Five bars: match (3 to 5 ink, 1 to 2 amber). Split swatch: model left, print right, always. Lock: mix kept. Drop: see-through. Cube on a line with an arrow: this side up. Nested corners: 3+ walls. Two arrows: filament changes. Clock: time. Weight: grams. Icons come from Lucide, already in the app; four are drawn for us (spool, side up, walls, layers).

### Components

- **Screen readers**: every symbol has a name ("Cyan, calibrated"; "Match: close, 3 of 5"; "Magenta 55 percent, Yellow 45 percent"). The chip reads "Setup: My CMYKW, 4 of 5 calibrated".
- **Keyboard**: menus and dialogs keep today's behaviour (arrows, Escape, focus return). Shortcuts stay: undo, redo; add Ctrl+O and Ctrl+E.
- **Message**: one place, bottom centre above the facts line, over everything except dialogs. One line, one action. Errors stay until dismissed; others go after 6 s, but Undo stays 20 s and in Ctrl+Z.
- **Dialogs**: one shell. Title or three steps at the left, cross at the right, footer with the main button at the right.
- **Selected colour on the far side**: turn the model to show it, unless reduced motion is on; then jump.

## 6. Where every present function goes

| Function                                                                                                    | New place                                                                                                                          |
| ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Open, example, close model                                                                                  | model name menu; landing; Open icon on the phone                                                                                   |
| Undo, redo with names                                                                                       | top bar (name in tooltip), Ctrl+Z; bottom bar on the phone                                                                         |
| Export                                                                                                      | top right; bottom right on the phone                                                                                               |
| Painted / predicted                                                                                         | Model / Print, on the stage                                                                                                        |
| Fit view, light presets, light dial, see-through                                                            | stage rail; dial inside the light panel                                                                                            |
| Lay on face, tip, turn by degrees, reset                                                                    | stage rail > orientation. Exact degrees: hold Shift or type in the panel                                                           |
| Sort, only far colours, show all hidden                                                                     | palette head; "2 differ" is the filter; "1 hidden" appears beside it                                                               |
| Palette size, error curve, optimise again                                                                   | sliders icon in the palette head                                                                                                   |
| Simpler / closer, Keep hue / Closest                                                                        | foot of the palette; behind the sliders icon on the phone                                                                          |
| Textured model: colours, size, triangle count                                                               | same sliders panel, "Colours" and "Size"; count in its tooltip                                                                     |
| Merge, unmerge                                                                                              | ticks appear on hover, long press on the phone; "Merge 2" replaces the palette head. Unmerge in the inspector                      |
| Hide, keep mix, target colour, back to model colour                                                         | inspector head; Model half opens the colour field and "Back to model"                                                              |
| Mix sliders, other mixes, show more                                                                         | inspector                                                                                                                          |
| See-through settings, filament for the part                                                                 | inspector, for solid parts only                                                                                                    |
| Correct after printing, nudges, reset                                                                       | inspector fold                                                                                                                     |
| Save, load, reset corrections                                                                               | More                                                                                                                               |
| Printer, upload my project, remove printer, plate size                                                      | Setup > printer row                                                                                                                |
| Spare head in the middle                                                                                    | menu of the spool: Not for colour                                                                                                  |
| Add, change, remove spool, custom filament                                                                  | Setup > spool; +                                                                                                                   |
| Sets: switch, new from a starting point, rename, delete                                                     | Setup                                                                                                                              |
| Setup save, load; calibration export, import, reset                                                         | Setup: Save, Load (also reads old calibration files), Forget calibration. A calibration alone: More > "Save this calibration only" |
| Use an unmatched or older calibration                                                                       | message with Use and Discard                                                                                                       |
| Card file, legend, load a printed card, corners by hand, white paper, strips, snap, more photos, use anyway | calibration dialog; the rare ones in More                                                                                          |
| Agreement, patch table, per-filament numbers                                                                | Result > Numbers                                                                                                                   |
| Swatch print and check                                                                                      | model menu > "Check colours with a swatch", same three-step dialog                                                                 |
| Print summary: grams per spool, layers, changes chart                                                       | facts line opens it                                                                                                                |
| Studio settings, estimate check                                                                             | Export > Studio settings; after the download                                                                                       |
| Credits, build number                                                                                       | More > Credits and version                                                                                                         |
| Colour update progress, refining                                                                            | chip and message                                                                                                                   |
| `?debug` items, `?dev` page                                                                                 | unchanged                                                                                                                          |

## 7. Plan

One implementer per step, each step usable on its own and pushed to main. Every step includes its phone and 1024 layout, its tests, and pictures at all three sizes compared with `after/`. No step changes predictions: the golden and export hash tests must stay identical. Tests keep checking the same behaviour under new names; none is deleted, except where a control is gone, and then its replacement is tested.

**Step 1. New look and frame (largest visible gain).**
Neutral tokens, embedded font, one top bar with model menu, undo, **setup chip**, More and Export. Menu bar, toolbar and status bar go. Stage rail with light and orientation panels, facts line, one message place above everything. The chip opens today's printer panel for now. Also fixes findings 2, 4, 6 (bars), 11, 12, 14, 15.
Files: `tokens.css`, `ui.css`, `App.tsx`, new `TopBar`, `SetupChip`, `Spool`, `StatusSymbol`, `Messages`, `StageRail`; retire `MenuBar`, `Toolbar`, `StatusBar`, `TrustChip`, `ViewToggle`, `OrientBar` once their parts have moved. A pure `lib/setupStatus.ts` turns the existing trust state into the table in section 4.
Tests that change: `Shell`, `MenuBar`, `TrustChip`, `BuildId`, `Credits`, `App.test`; e2e `helpers.ts` (`importOwnerCalibration`, `openPrinter`), `app`, `acceptance.clean` ("Estimate only" eleven times), `layout`, `orient`, `viewerlight`, `undo`, `mysetup`, `swatchPrinted`; smoke test (`Build ...` in the footer).
Risk: many tests reach the app through the menus. Change `helpers.ts` first and route the specs through it. `App.tsx` is 2,400 lines, so nobody else should work in it meanwhile.

**Step 2. Setup panel, clear, honest state.**
Spool tiles, sets, printer row, file row, Forget calibration, Clear with backup, undo and restore, "Changed since". No head count: it follows the spools (keep `followFilamentCount`; a spare head becomes "Not for colour" on the spool). Fixes 1, 3, 5, 7, 17.
Files: new `SetupPanel`, `ClearSetup`, `lib/userState/clear.ts`, `lib/userState/fileStatus.ts`; replace `PrinterPanel`, `PrinterCard`, `PrinterSetup`, `FilamentList`, `SavedSets`, `CalibrationStatus`; change `MySetup`, `sets.ts` (keep the last true status while updating).
How to clear: write `exportUserStateText()` to a new IndexedDB key, read it back, then remove sets, printers, calibrations with tables, library with its history, readings, corrections v1, v2 and held, printed cards and swatches, and the mirrored record. Pause the mirror during the change, or it writes the old state back. The undo history holds sets but not calibrations, so put a backup id in the history state and restore from it on undo.
Tests: unit tests for clear, undo, restore, full storage and reload; two tabs; e2e `sets`, `mysetup`, `printer`, `heads6`, `twotabs`, `undo`, `noWhite`; component `PrinterPanel`, `PrinterSetup`, `SavedSets`, `CalibrationStatus`.
Risk: the only step that deletes user data. Needs review by a second agent and a round-trip test: save, clear, undo gives the same record, readings included.

**Step 3. Palette, inspector, print details.** One symbol per row, matching controls, "2 differ", split swatch, colour previews for corrections, print details from the facts line, turn to a hidden colour. Fixes 6 (palette), 10, 13, 18.
Files: `PalettePanel`, `Inspector`, `RowEditor`, `SeeThrough`, `Meter`, `PrintSummary`, `ErrorCurve`, `LightPicker`, `workspace.css`.
Tests: `PalettePanel`, `Workspace`, `RowSections`, `CustomMix`, `Section`, `MatchModeTexture`; e2e `layers`, `matchmode`, `colorpick`, `state`.
Risk: hover-only merge ticks on touch; use long press plus an item in the inspector.

**Step 4. Calibration in three steps.** Print, Photo, Result. Fixes 8, 9.
Files: `CalibrationDialog`, `CalibrationSteps`, `CalibrationPanes`, `CalibrationResults`, `CardPhotos`, `CardMarker`, `PhotoIssues`, `photoText.ts`.
"Use these colours" replaces both "Confirm" and "Fit". Every refusal stays: ten patches, paper when contrast is low, blocking photo problems with "Use anyway". Result keeps the previous calibration until finished, and offers Undo.
Tests: the three `CalibrationDialog*` tests, `CardMarker`, `CardPhotos`, `PhotoMarker`; e2e `calibrate`, `noWhite`, `rebake`, `unsavedTable`, `acceptance.clean`.
Risk: photo reading and fitting must not be touched. Change only when they are called.

**Step 5. Export on one page.** Spools to load, Keep, colours that differ, Download, then three pictures. Fixes 16. Files: `ExportDialog`, `ExportWait`, `exportChecklist.ts` (give each note a symbol and a short text). Tests: `ExportDialog`, `exportChecklist`, e2e `helpers.exportOk`, `export`, `exportConsistency`, `orient`, `layers`. Orientation and walls get a test that they appear on every export. Also tell the user when the file is still being built, and disable Download until it is.

**Step 6. Landing and filament picker.** Split picture, "Your spools?", calibrate offer, spool grid. Files: `EmptyState`, `SetupGuide`, `landingStatus.ts`, `FilamentPicker`; add the lighthouse as the example (self-made; needs a printable, closed mesh and `check_3mf.py`). Tests: `Landing`, `FilamentPicker*`; e2e `landing`, `filamentFull`, `filamentColors`.

**Step 7. Swatch check and clean-up.** Swatch check in the calibration dialog; old styles out (`App.css`, `Calibration.css`); full keyboard and screen-reader pass; a look through every screen at the three widths (the word counts in section 3 are a rough sense of scale, not a target); rewrite `docs/design-system.md`. Files: `SwatchCalibration`, `SwatchPrint`. Tests: `SwatchPrinted`, `SwatchPhotoFlow`, e2e `swatchPrinted`.

Order: 1, 2, 3 in sequence, since they share `App.tsx`. Then 4, 5 and 6 can run side by side. 7 last.

## 8. Rejected

- **Only shortening texts in today's layout.** Leaves seven bars, five state places and the teal.
- **Symbols with no words for the state.** A dashed ring alone would not have answered "is a profile loaded?". The chip keeps two or three words. The quick sketch had this gap, and marked rows with red crosses for colours that print fine but differ.
- **Settings drawer or tabs for setup.** Hides the state again.
- **Dark interface.** Dark colours, the hardest here, become harder to judge. The neutral mid-grey stage stays.
- **One combined list with inline editing.** Moves the rows under the pointer; the inspector was approved for that reason.

## 9. Decisions for the owner

1. Name the thing "Setup" (recommended; the file already is "my setup") or "Profile" (your word, but Bambu Studio uses it for print settings).
2. Calibration in three steps instead of four, and export on one page instead of three steps. Both change what you approved on 12 Dec.
3. The menu bar goes; two small menus replace it.
4. Black buttons and neutral greys instead of teal.
5. The lighthouse replaces the cube as the example.
6. Bars 1 and 2 both amber. Red is kept for "cannot continue"; today "Different" is red.

## 10. Not checked

- The live site was not opened; the review used a local build of main. If the site is behind main, small details may differ.
- The bake ran with 100 photons for speed, so colours in `before/` are rough and the "before and after" numbers there mean nothing.
- Not reproduced on screen, judged from the code: held corrections and fits, late-estimate message, failed estimate, unmatched calibration, printer upload, three of the four storage messages, camera RAW files, photo-quality problems, calibration on another printer. The new design gives each a place.
- No tests with real users, a screen reader, a real phone, Safari or Windows. Contrast is calculated from the colour values.
- At 1024 only the workspace is drawn new. The swatch check, sliders panel, printer list and spool menu are described, not drawn. In `d15c-menus` and `d16-tools`, several menus are open at once for the picture.
