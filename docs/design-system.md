# Design system

Principles: docs/design-principles.md. This page describes the shared parts as they are; extend or change them when a design needs it. Being built in steps; project/design/redesign-2026-12/review.md has the plan.

## Tokens

| Token                      | Value                              | Contrast                     |
| -------------------------- | ---------------------------------- | ---------------------------- |
| stage                      | `#DADADA`                          | true neutral                 |
| view switch / chosen half  | `#C6C6C6` / `#FFFFFF`              | ink 10.6 on the switch       |
| surface / fill / line      | `#FFFFFF` / `#F1F1F1` / `#E2E2E2`  |                              |
| ink (text and main button) | `#161616`                          | 18.1 on white, 12.9 on stage |
| ink-2 / ink-3              | `#555555` / `#6C6C6C`              | 7.5 / 5.3 on white           |
| control outline            | `#8C8C8C`                          | 3.4                          |
| ok / soft                  | `#15783C` / `#E3F4EA`              | 5.6 / 4.9                    |
| warn / on soft             | `#A65A00` / `#8A4A00` on `#FFF0D8` | 5.1 / 6.1                    |
| warn, graphics only        | `#C26A00`                          | 3.9                          |
| bad                        | `#C1271B`                          | 5.9                          |

Type: Figtree (SIL Open Font License, embedded from `app/src/assets/fonts/` with its licence; named under Credits and version). Sizes 12, 14, 16, 18, 22, 50. 14 is the default; 12 only for captions. Tabular figures.
Space: 4 px grid. Radius: 9 controls, 14 cards, 18 dialogs. Bar 60. Row 60. Buttons 40 (44 in dialogs, 46 to 50 on the phone). Icon targets 40, phone 44. Focus: 2 px ink ring with a 2 px white gap. Shadows only on things that float.

## Symbols

Solid ring: calibrated spool. Dashed ring: estimate. Half-filled circle: some filaments calibrated. Disc with two arrows: calibrated on another printer. Green check: done, measured. Amber triangle: look here. Red octagon: cannot continue. Grey arc: working. Five bars: match (3 to 5 ink, 1 to 2 amber). Split swatch: model left, print right, always. Lock: mix kept. Drop: see-through. Cube on a line with an arrow: this side up. Nested corners: 3+ walls. Two arrows: filament changes. Clock: time. Weight: grams. Icons come from Lucide, already in the app; four are drawn for us (spool, side up, walls, layers).

## Components

- **Screen readers**: every symbol has a name ("Cyan, calibrated"; "Match: close, 3 of 5"; "Magenta 55 percent, Yellow 45 percent"). The chip reads "Setup: My CMYKW, 4 of 5 calibrated".
- **Keyboard**: menus and dialogs keep today's behaviour (arrows, Escape, focus return). Shortcuts stay: undo, redo; add Ctrl+O and Ctrl+E.
- **Message**: one place, bottom centre above the facts line (above the dock on a phone), over everything except dialogs. One line, one action, longer text under Details. Errors and open questions stay until dismissed or answered; plain confirmations go after 6 s unless they carry something the user still has to read.
- **Dialogs**: one shell. Title or three steps at the left, cross at the right, footer with the main button at the right.
- **Selected colour on the far side**: turn the model to show it, unless reduced motion is on; then jump.
