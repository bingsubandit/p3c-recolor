# Design principles (approved by Maia, Dec 23 2026)

Why: "It's ugly, and uses lots of lengthy unnecessary text. It overexplains rather than using good design with clear colors and symbols." These rules hold for every change a user can see. Tokens, symbols and components: `docs/design-system.md`. Approved pictures: `project/design/redesign-2026-12/`.

1. **Only the plastic has colour.** The interface is neutral grey, white and near-black, so the model and the spools are the only strong colours and are judged fairly.
2. **Picture or symbol first, then at most four words, then nothing.** No sentences in the workspace. A sentence belongs in help or a tooltip. If a control needs explaining, redesign the control.
3. **Each fact once per screen,** at the place where it can be changed.
4. **One filled button per layer:** the thing the user came to do.
5. **One symbol, one meaning, everywhere.** The spool is the recurring picture: solid ring calibrated, dashed ring estimate. A new symbol is added to `docs/design-system.md` first.
6. **Status colours are never decoration and never stand alone.** Green: measured or done. Amber: look here. Red: cannot continue. Always with a shape or a word.
7. **The user always sees what is loaded.** The setup chip shows the spools, the set's name and its state on every screen. Switch, save, load and clear are behind it, and nowhere else.
8. **Whatever deletes says exactly what goes and what stays, and can be undone.**
9. **Plain words.** Never table, bake, fit, optics, recipe, role, slot, dE or an unexplained TD.
10. **Short never means hidden.** Text that prevents a wrong print or lost data stays, as a symbol with a few words. This side up and 3+ walls are on every export.
11. **Phone and accessibility are part of the design.** Every change works at 390, 1024 and 1440 px, by keyboard and with a screen reader; text contrast at least 4.5:1, phone targets at least 44 px.

## Word budget per screen

Visible words, numbers included, dialogs counted alone. A new text must fit the budget or replace another text.

| Screen                  | Words      | Screen                | Words |
| ----------------------- | ---------- | --------------------- | ----- |
| First visit             | 45         | Calibrate: print      | 20    |
| Return visit            | 30         | Calibrate: photo tips | 25    |
| Model open              | 35         | Calibrate: card found | 20    |
| Colour selected         | 60         | Calibrate: not found  | 25    |
| See-through, correction | 70         | Calibrate: result     | 30    |
| Setup                   | 45         | Export                | 55    |
| Filament picker         | 30 + names | Clear, load conflict  | 30    |
| Swatch check, per step  | 25         | Message               | 10    |

## Before a visible change lands

- Compare screenshots at 390, 1024 and 1440 px with the approved pictures, side by side.
- Count the words against the budget.
- Look for the same fact, symbol or control elsewhere on the screen and remove the duplicate.
- Use the existing tokens and components. A new colour, size or component goes into `docs/design-system.md` in the same commit.
- A change to a principle, a budget or an approved layout is Maia's decision.
