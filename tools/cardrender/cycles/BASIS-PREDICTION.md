# Diagnosis renders for the evaluation of T.1: predictions, written before the run (Dec 29)

One picture per lamp of the fitted room (radiance 1, 48 light groups), of the APC_0056 scene. part = the card's end as
rendered before; full = the whole card on its base. Lamp radiances are applied afterwards by arithmetic. At most 6
runner-hours for the three jobs. Opened development photo; nothing here is adopted or tuned.

Known before the run: the lamp fit used 0.718 for white's reflectance (a surface that loses energy); the exact
solution for the same plastic is 0.866 / 0.875 / 0.876. Refitting with the exact value lowers the light on the right
white strip from 1.17 to 0.94 of what the photo needs (green, matt-wall arithmetic).

1. Control: part, alpha 0.1, old lamps gives the stored levels again (green, over photo): white 1.305, black strip
   0.81, low cell 1.04, high cell 1.05, each within 2 %. If not, nothing else counts.
2. Whole card in the scene: white strip 0 to 8 % lower.
3. Refitted lamps: white strip 1.00 to 1.12 (alpha 0.1), 1.08 to 1.20 (alpha 0.4). The readings of the cells against
   the photo do not improve by more than 1 dE00, since cells and white fall together.
4. Reading of the render against the true value of the plastic rendered (infinite slab, exact solution): under 3 dE00
   for both cells, although it is 4.8 to 8.3 from the photo.
5. Free non-negative lamps on the rendered responses can bring paper, white and black strip within 10 % together, but
   not the black base top (stays above 1.3).
