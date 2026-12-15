# P3C calibration card

Filaments: Cyan, Magenta, Yellow, Black, White. One upright card, 119 mm wide and 20 mm tall (123 x 14 mm on the bed with its black foot), 16 colour cells in 2 rows of 8 (each 10 x 10 mm), separated by vertical strips: Black (3 mm) and White (6 mm) alternate, so every cell has a black strip on one side and a white strip on the other at its own height.

Print it standing up, with your usual process (walls and infill as for a model: the cells are not solid, they have the same walls and sparse infill behind the face as your prints) and the same filaments as your models. Print with 3+ walls. Do not change the settings of the object.

Take ONE photo straight on from the front, the card filling most of the frame, in diffuse light with no lamp at the mirror angle. Photo protocol: turn Live Photo and every phone filter or beauty / HDR mode off; use even light and avoid direct sun glare on the nubs, and keep the light above the camera. A sheet of white paper must be in the frame (it anchors the white level), also in the overhead photo. RAW (ProRAW or DNG) is preferred when your phone offers it and the app reads it; otherwise use the unprocessed JPEG. Phone processing crushes shadows and makes dark nubs read too light. Use diffuse light (a window on a cloudy day, or a lamp bounced off a white wall) and keep every lamp out of the camera's mirror angle: no lamp may show as a reflection in a nub. For the optional roof photo this matters most, because the cone slopes face the light.

In the app click the four OUTER corners of the card (top left, top right, bottom right, bottom left; the card without its foot). The app finds every cell and strip from the layout and reads each cell against the black and white strips beside it.

| #   | Row, col | Recipe                               | Filament slot  | Predicted hex |
| --- | -------- | ------------------------------------ | -------------- | ------------- |
| 1   | 1, 1     | Magenta 100%                         | 2              | #CA4681       |
| 2   | 1, 2     | Yellow 100%                          | 3              | #EACF48       |
| 3   | 1, 3     | Black 15% · White 85%                | 6 (mix 4+5)    | #75798A       |
| 4   | 1, 4     | Magenta 35% · Yellow 50% · Black 15% | 7 (mix 2+3+4)  | #444042       |
| 5   | 1, 5     | Magenta 15% · Yellow 15% · White 70% | 8 (mix 2+3+5)  | #E8AF8D       |
| 6   | 1, 6     | Yellow 85% · Black 15%               | 9 (mix 3+4)    | #464B46       |
| 7   | 1, 7     | Magenta 85% · Black 15%              | 10 (mix 2+4)   | #43374A       |
| 8   | 1, 8     | Black 45% · White 55%                | 11 (mix 4+5)   | #4F5366       |
| 9   | 2, 1     | Cyan 100%                            | 1              | #4293DE       |
| 10  | 2, 2     | Cyan 35% · Magenta 35% · Yellow 30%  | 12 (mix 1+2+3) | #74664C       |
| 11  | 2, 3     | Cyan 85% · Black 15%                 | 13 (mix 1+4)   | #2D3E51       |
| 12  | 2, 4     | Cyan 15% · Magenta 70% · Yellow 15%  | 14 (mix 1+2+3) | #915458       |
| 13  | 2, 5     | Cyan 50% · Magenta 35% · Yellow 15%  | 15 (mix 1+2+3) | #60645D       |
| 14  | 2, 6     | Cyan 15% · Magenta 20% · Yellow 65%  | 16 (mix 1+2+3) | #997F47       |
| 15  | 2, 7     | Cyan 25% · Magenta 35% · White 40%   | 17 (mix 1+2+5) | #8E7FB7       |
| 16  | 2, 8     | Cyan 60% · Magenta 25% · Yellow 15%  | 18 (mix 1+2+3) | #57715C       |

Card: 119 x 20 mm, 16 cells.

## Dec 13 geometry (this export)

Depth 6 mm (was 10), cells hollow with process walls and sparse infill (CARD_SETTINGS {}), foot 123 x 14 mm (was 127 x 30): margin 2 mm per side, 4 mm front and back (was 4 / 10 / 10). Files: `p3c_calibration_card.3mf`, `front.png`, `top.png`, `slice/` (headless slice). Slice: 2 h 19 m 45 s, 26.1 g (C 2.53, M 3.90, Y 3.65, K 9.33, W 6.68), 108 layers, 453 tool changes. In the slice the outer wall of every cell face is printed only by its own recipe's filaments, K strips by T4 only, W strips by T5 only; sparse infill is present behind the walls. No white cell touches a white strip (each cell is next to a K strip on one side).
