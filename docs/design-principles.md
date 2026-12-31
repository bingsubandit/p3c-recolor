# Design principles

The goal is an app that is clear at a glance and pleasant to use.

**Use judgement.** These are directions, not a checklist. Each one says what it is for; when following it to the letter would make a screen less clear, serve the purpose instead and say in the commit what you did and why. Tokens, symbols and components: `docs/design-system.md`. Pictures of the direction: `project/design/redesign-2026-12/`; they show the intent, not a layout to copy pixel by pixel.

## Directions

- **Let the plastic have the colour.** The area around the model is neutral because colours are judged there; the app itself has its own accent and warmth.
- **The screen shows the prediction, nothing else.** One neutral light for Model and Print, and no correction of single colours or faces ([`standing-rules.md`](standing-rules.md), "Colours on screen").
- **Show before telling.** Prefer a picture, a symbol or a well-placed control to an explanation, and few words to many. When something needs a paragraph, first ask whether the design can be simpler. Where words are clearer than a symbol, use words: a cryptic icon is worse than a short sentence.
- **Cut words from what stays.** A label rather than a sentence, without filler ("Add to plate", "Open"). Shorten only while it stays true and the person can still act on it: print and photo steps, what gets deleted and Bambu Studio's "do not change" notes keep their facts.
- **Don't tell people what they know.** A line that explains the control beside it, or describes someone's own printer and filaments back to them, can usually go. Keep what prevents a mistake or a loss.
- **Say things once.** Repeating a fact or warning on one screen makes it noise. Repeat it only where someone would otherwise miss it at the moment it matters.
- **Make the next step obvious.** Usually one control stands out, the thing the user came to do.
- **Be consistent.** The same symbol, colour and word mean the same thing across the app. The filament spool is the recurring picture: solid ring calibrated, dashed ring estimate. Reuse what exists; add something new when nothing fits. A part or filament that lets light through is "transparent" (noun: "transparency"), never "see-through", "clear" or "tinted" as the feature's name.
- **Colour carries status sparingly.** Green for done or measured, amber for "look here", red for "cannot continue".
- **Show what is open.** A control that opens or folds something shows its state.
- **Name the menus.** Common commands sit under named menus, not behind a lone "...".
- **Keep what is loaded visible.** Users should always be able to tell which filaments, set and calibration are active, and find where to switch, save, load or clear them.
- **Talk like a person.** Avoid our internal terms (table, bake, fit, optics, role, dE). A term the user knows from their filament or slicer is fine.

## What must hold

Few, because breaking them hurts someone:

- Every control comes from the design system (docs/design-system.md); if it lacks something, extend it.
- Information that prevents a wrong print or lost data is not dropped for looks. Its form is free.
- Deleting the user's data says what goes, and can be undone or saved first.
- The app stays usable on a phone, by keyboard and with a screen reader, with readable contrast (WCAG 2.1 AA) and no meaning carried by colour alone.

## Checking a visible change

Look at it: screenshots at phone, tablet and desktop size, with real content, next to the screens around it. Is it clear what is going on and what to do? What could go? What would a first-time user misread?

A screen that grows far beyond its neighbours in visible words deserves another look.
