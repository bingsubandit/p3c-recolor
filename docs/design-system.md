# Design system

Principles: docs/design-principles.md. Every control and every look in the app comes from here; screens put components together and lay them out. If a screen needs something a component cannot do, extend the component.

## Three layers, one direction

1. **Values**: `app/src/styles/tokens.css` is the only place with raw colours, sizes, radii, shadows, type and motion. One accent (`--accent-base`); hover, pressed, soft and tints are derived from it, so a new accent is a one-line change. `tests/unit/designTokens.test.ts` checks the contrast of the derived pairs, for the declared accent and two others. There is one theme, light.
2. **Components**: `app/src/ui/`, styled by `ui/ui.css` from tokens only. They own their states (hover, focus, open, selected, disabled).
3. **Screens**: everything else composes components and only lays them out (grid, flex, size of a region, position), with spacing tokens.

Not design values: data colours (filaments, model, photo marks) and drawings (SVG or canvas of a print, card or photo).

## Components

| Component                                  | Use it for                                                                                                                      |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `Button`                                   | An action with words. `main` once per layer, `plain`, `quiet` (in bars), `danger`, `pill`, `float`; `row` for a pressable entry |
| `IconButton`                               | An action that is only an icon; always has a name                                                                               |
| `LinkButton`                               | An action inside a line of text                                                                                                 |
| `Menu`, `MenuBar`                          | Commands under a name                                                                                                           |
| `Popover`                                  | A small panel under an icon button                                                                                              |
| `Panel`                                    | A surface with a head; `card` stands in a page, `floating` is a non-modal dialog over it                                        |
| `Dialog`                                   | The one modal shell                                                                                                             |
| `Disclosure`, `Fold`, `Section`            | Folding: a headed section, longer text, a side-panel block                                                                      |
| `Segmented`                                | One of a few choices, all in view; with pictures, tiles                                                                         |
| `Checkbox`, `Radio`                        | Picking in a list                                                                                                               |
| `Slider`                                   | A range; give `fill` for a filament's slider                                                                                    |
| `TextField`, `SelectField`, `Field`        | Typing (also number and search, with `unit`), a long list of choices, label with hint and error                                 |
| `ColorPicker`, `FilePicker`, `FileButton`  | The system colour and file choosers                                                                                             |
| `Stepper`                                  | Steps of a dialog                                                                                                               |
| `DropZone`                                 | The place a file goes: a large area that opens the chooser and takes a dropped file                                             |
| `Thumbs`                                   | Pictures to pick between, ending in a tile that adds one                                                                        |
| `Message`                                  | Errors and results, in the one place                                                                                            |
| `Chip`, `StatusSymbol`, `Spool`            | State: a word in a pill, one shape per meaning, a filament with its calibration ring                                            |
| `Swatch`, `SplitSwatch`, `MixBar`, `Meter` | A data colour; model left and print right; a mix; match bars                                                                    |
| `Icon`                                     | Lucide icons (decorative: the control carries the name)                                                                         |
| `Toggle`                                   | Which view is shown: buttons side by side, one pressed                                                                          |
| `Toolbar`                                  | A floating group of tools or settings over the stage                                                                            |
| `DropTargets`                              | While files are dragged: the places they can be dropped, side by side                                                           |
| `Sheet`                                    | The phone's bottom sheet: low, half, full, by handle, tap or keys; a column when sideways                                       |
| `SheetPage`                                | A page of the sheet: title bar with the way back                                                                                |
| `Dial`                                     | The light direction                                                                                                             |
| `ListRow`                                  | A list row that opens details and holds its own buttons                                                                         |
| `Stat`, `ShareBar`, `Sparkline`            | A figure with its name; shares of a whole; a small series                                                                       |
| `Example`                                  | The picture of a matching choice                                                                                                |
| `PickTile`                                 | Pick a thing by picture and name (example models), in `.ui-picks`                                                               |

A dialog footer: `.footstart` keeps a button at the left (Back); `.footnote` is a line about the buttons, above them; `.footfull` gives the main button the first row on a phone.

## Guard

`tests/unit/designGuard.test.ts` (part of `npm run check`) reports raw `button`, `input`, `select`, `textarea`, `details`, `summary`, `dialog` and role-made controls outside `src/ui/`, and hand-written colours, type, radii, shadows, spacing and control heights outside the tokens. Files not yet migrated are listed in `app/design-debt.json` with their counts. `npm run design:debt` writes the list and only lowers it; new files never enter it, and it is to be empty when the redesign ends.

## Tokens

Accent: main buttons, selection, sliders, focus, links, active tools, menus, match bars. It tints bars, panel heads and wells. The stage around the model is a true neutral grey. Filament controls never take the accent: they are the filament's colour. Status: green done, amber look here, red cannot continue, always with a shape or a word.

Type: Figtree (SIL Open Font License, embedded from `app/src/assets/fonts/` with its licence; named under Credits and version). Sizes 12, 14, 16, 18, 22, 50; 14 is the default. Tabular figures. Space: 4 px grid. Radius: 9 controls, 14 cards, 18 dialogs. Control heights 32, 40, 48; icon targets 40, phone 44. Shadows only on things that float.

## Symbols

Solid ring: calibrated spool. Dashed ring: estimate. Half-filled circle: some filaments calibrated. Disc with two arrows: calibrated on another printer. Green check: done, measured. Amber triangle: look here. Red octagon: cannot continue. Grey arc: working. Five bars: match. Split swatch: model left, print right, always. Lock: mix kept. Drop: transparent. Two arrows: filament changes. Clock: time. Weight: grams.

## Phones

The model is the main thing on screen. One bottom sheet holds what is beside it on a desktop, and a detail is a page of that sheet with a way back, not a second sheet. The 3D view is what the sheet leaves free (at full it stays as at half). Controls over the view are few and in one row; the rarer ones are under a "more" menu. Targets are 44 px. Which layout applies is decided in one place (`hooks/usePhoneLayout.ts`), styled in `styles/phone.css`. These are aims, not hard rules.

## Behaviour

- **Screen readers**: every symbol has a name ("Cyan, calibrated"; "Match: close, 3 of 5"; "Magenta 55 percent, Yellow 45 percent").
- **Open and closed** is always visible: the button looks open, a chevron turns, `aria-expanded` says it. One floating panel at a time (`hooks/useExclusive.ts`).
- **Keyboard**: menus follow the WAI-ARIA menu patterns; Escape closes and returns focus.
- **Message**: bottom centre above the facts line (above the dock on a phone), over everything except dialogs (a `Dialog` is placed at the top of the page, so no panel it is opened from can hold it below a message). Errors and open questions stay until dismissed or answered.
- **Selected colour on the far side**: turn the model to show it, unless reduced motion is on; then jump.
