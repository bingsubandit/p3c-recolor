# Project swatch print: this model's colours

Each colour patch is the mix the app chose for one of your palette colours: 3 mixes on 1 upright card (48 x 10 mm, 3 patches). Black (3 mm) and white (6 mm) strips between the patches help the app judge the light. Each card stands on its own black foot.

## Print

1. Print it standing up.
2. Use the same filaments as your model, and your usual settings with at least 3 walls.
3. Do not change the settings of the object.

## Take the photos

1. Each photo shows one card. Take at least one photo of every card; two or more are better, because the app combines them.
2. Take each photo from the front.
3. Hold the camera level with the card and square to it, so the card fills most of the frame.
4. Turn Live Photo, every phone filter and beauty / HDR mode off.
5. RAW (ProRAW or DNG) is preferred if your phone offers it and the app can read it; otherwise use the unprocessed JPEG. Phone processing makes dark colours look too light.
6. Use even light from above the camera, with no glare and no direct sun.
7. A sheet of white paper must be in the frame.
8. The side with the small tab is the front.
9. Press and hold a white strip on the phone screen until it locks (on Android, tap it and use the padlock if there is one), then slide the brightness (sun) down until the white no longer glares.
10. Good light is a window on a cloudy day, or a lamp bounced off a white wall. Keep every lamp out of the camera's mirror angle: no lamp may show as a reflection on the print.

## Read them in the app

1. Open "Photograph a printed swatch" and load each photo.
2. If the outline is off, drag a corner, or click the four OUTER corners of that card: top left, top right, bottom right, bottom left. Use the card itself, not its foot.
3. Compare each colour of your print with the preview, then apply the measured colours.

| # | Position | Palette colour | Target hex | Mix | Preview hex |
|---|---|---|---|---|---|
| 1 | Row 1, patch 1 | Colour 1 | #E02020 | Magenta 55% · Yellow 45% (Magenta + Yellow) | #EB5A59 |
| 2 | Row 1, patch 2 | Colour 2 | #20B040 | Cyan 70% · Yellow 30% (Cyan + Yellow) | #4D986D |
| 3 | Row 1, patch 3 | Colour 3 | #2040E0 | Cyan 45% · Magenta 35% · Black 20% (Cyan + Magenta + Black) | #4B4A76 |

The printed swatch in full, to load in "Photograph a printed swatch" on another device (do not edit):

```p3c-swatch-plan
{"format":"p3c-swatch-plan","version":1,"slots":[{"slot":1,"id":"||cyan|pla"},{"slot":2,"id":"||magenta|pla"},{"slot":3,"id":"||yellow|pla"},{"slot":4,"id":"||black|pla"},{"slot":5,"id":"||white|pla"}],"capacity":54,"cards":[{"offset":0,"plan":"{\"format\":\"p3c-card-plan\",\"version\":1,\"design\":\"swatch-grid-v1\",\"planId\":\"1d75d25e15b869\",\"available\":[1,2,3,4,5],\"materials\":[{\"slot\":1,\"id\":\"|cyan|#0086d6|\",\"name\":\"Cyan\"},{\"slot\":2,\"id\":\"|magenta|#ec008c|\",\"name\":\"Magenta\"},{\"slot\":3,\"id\":\"|yellow|#f4ee2a|\",\"name\":\"Yellow\"},{\"slot\":4,\"id\":\"|black|#000000|\",\"name\":\"Black\"},{\"slot\":5,\"id\":\"|white|#ffffff|\",\"name\":\"White\"}],\"cols\":3,\"rows\":[[{\"slots\":[2,3],\"ratios\":[0.55,0.45],\"role\":\"pair\",\"label\":\"Magenta 55% · Yellow 45%\"},{\"slots\":[1,3],\"ratios\":[0.7,0.3],\"role\":\"pair\",\"label\":\"Cyan 70% · Yellow 30%\"},{\"slots\":[1,2,4],\"ratios\":[0.45,0.35,0.2],\"role\":\"pair\",\"label\":\"Cyan 45% · Magenta 35% · Black 20%\"}]]}"}],"entries":[{"nub":0,"card":0,"colors":[{"id":1,"members":[1],"target":"#E02020"}]},{"nub":1,"card":0,"colors":[{"id":2,"members":[2],"target":"#20B040"}]},{"nub":2,"card":0,"colors":[{"id":3,"members":[3],"target":"#2040E0"}]}],"dropped":[]}
```
