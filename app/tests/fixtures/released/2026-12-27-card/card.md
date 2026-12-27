# P3C calibration card

Plan: design card-material-v2, id 1ee1412ffcba9a. Keep it: the app reads the photo against exactly this plan.

Filaments: Cyan, Magenta, Yellow, Black, White. One upright card, 119 mm wide and 20 mm tall (123 x 18 mm on the bed with its black foot and small tab), 16 colour cells in 2 rows of 8 (each 10 x 10 mm), separated by vertical strips: Black (3 mm) and White (6 mm) alternate, so every cell has a black strip on one side and a white strip on the other at its own height.

Print it standing up, with your usual process (walls and infill as for a model: the cells are not solid, they have the same walls and sparse infill behind the face as your prints) and the same filaments as your models. Print with 3+ walls. Do not change the settings of the object.

Each photo shows one card. Take at least one photo of every card; two or more are better, because the app combines them. Take each photo straight on from the front, the card filling most of the frame, in diffuse light with no lamp at the mirror angle. The side with the small tab is the front. Something dark and matt right behind the card, light in front. Turn Live Photo, every phone filter and beauty / HDR mode off. RAW (ProRAW or DNG) is preferred if your phone offers it and the app can read it; otherwise use the unprocessed JPEG. Phone processing makes dark colours look too light. Use even light from above the camera, with no glare and no direct sun. A sheet of white paper must be in the frame. Press and hold a white strip on the phone screen until it locks (on Android, tap it and use the padlock if there is one), then slide the brightness (sun) down until the white no longer glares. Good light is a window on a cloudy day, or a lamp bounced off a white wall. Keep every lamp out of the camera's mirror angle: no lamp may show as a reflection on the print.

In the app click the four OUTER corners of the card (top left, top right, bottom right, bottom left; the card without its foot). The app finds every cell and strip from the layout and reads each cell against the black and white strips beside it.

| # | Row, col | Recipe | Filament slot | Predicted hex |
|---|---|---|---|---|
| 1 | 1, 1 | Magenta 100% | 2 | #DC2782 |
| 2 | 1, 2 | Yellow 100% | 3 | #DFDE27 |
| 3 | 1, 3 | Black 15% · White 85% | 6 (mix 4+5) | #9D9E9D |
| 4 | 1, 4 | Magenta 35% · Yellow 50% · Black 15% | 7 (mix 2+3+4) | #875940 |
| 5 | 1, 5 | Magenta 15% · Yellow 15% · White 70% | 8 (mix 2+3+5) | #E69996 |
| 6 | 1, 6 | Yellow 85% · Black 15% | 9 (mix 3+4) | #8A8B27 |
| 7 | 1, 7 | Magenta 85% · Black 15% | 10 (mix 2+4) | #85276D |
| 8 | 1, 8 | Black 45% · White 55% | 11 (mix 4+5) | #6D6C6D |
| 9 | 2, 1 | Cyan 100% | 1 | #277CC7 |
| 10 | 2, 2 | Cyan 35% · Magenta 35% · Yellow 30% | 12 (mix 1+2+3) | #6B5F5E |
| 11 | 2, 3 | Cyan 85% · Black 15% | 13 (mix 1+4) | #25637D |
| 12 | 2, 4 | Cyan 15% · Magenta 70% · Yellow 15% | 14 (mix 1+2+3) | #8F3E70 |
| 13 | 2, 5 | Cyan 50% · Magenta 35% · Yellow 15% | 15 (mix 1+2+3) | #575A72 |
| 14 | 2, 6 | Cyan 15% · Magenta 20% · Yellow 65% | 16 (mix 1+2+3) | #937A42 |
| 15 | 2, 7 | Cyan 25% · Magenta 35% · White 40% | 17 (mix 1+2+5) | #8169AF |
| 16 | 2, 8 | Cyan 60% · Magenta 25% · Yellow 15% | 18 (mix 1+2+3) | #4D6375 |

Card: 119 x 20 mm, 16 cells.

The plan in full, for "Import card plan" in the app on another device (do not edit):

```p3c-card-plan
{"format":"p3c-card-plan","version":1,"design":"card-material-v2","planId":"1ee1412ffcba9a","available":[1,2,3,4,5],"materials":[{"slot":1,"id":"|cyan|#0086d6|","name":"Cyan"},{"slot":2,"id":"|magenta|#ec008c|","name":"Magenta"},{"slot":3,"id":"|yellow|#f4ee2a|","name":"Yellow"},{"slot":4,"id":"|black|#000000|","name":"Black"},{"slot":5,"id":"|white|#ffffff|","name":"White"}],"cols":8,"rows":[[{"slots":[2],"ratios":[1],"role":"solo","label":"Magenta 100%"},{"slots":[3],"ratios":[1],"role":"solo","label":"Yellow 100%"},{"slots":[4,5],"ratios":[0.15,0.85],"role":"black-mix","label":"Black 15% · White 85%"},{"slots":[2,3,4],"ratios":[0.35,0.5,0.15],"role":"black-mix","label":"Magenta 35% · Yellow 50% · Black 15%"},{"slots":[2,3,5],"ratios":[0.15,0.15,0.7],"role":"pair","label":"Magenta 15% · Yellow 15% · White 70%"},{"slots":[3,4],"ratios":[0.85,0.15],"role":"black-mix","label":"Yellow 85% · Black 15%"},{"slots":[2,4],"ratios":[0.85,0.15],"role":"black-mix","label":"Magenta 85% · Black 15%"},{"slots":[4,5],"ratios":[0.45,0.55],"role":"black-mix","label":"Black 45% · White 55%"}],[{"slots":[1],"ratios":[1],"role":"solo","label":"Cyan 100%"},{"slots":[1,2,3],"ratios":[0.35,0.35,0.3],"role":"pair","label":"Cyan 35% · Magenta 35% · Yellow 30%"},{"slots":[1,4],"ratios":[0.85,0.15],"role":"black-mix","label":"Cyan 85% · Black 15%"},{"slots":[1,2,3],"ratios":[0.15,0.7,0.15],"role":"pair","label":"Cyan 15% · Magenta 70% · Yellow 15%"},{"slots":[1,2,3],"ratios":[0.5,0.35,0.15],"role":"pair","label":"Cyan 50% · Magenta 35% · Yellow 15%"},{"slots":[1,2,3],"ratios":[0.15,0.2,0.65],"role":"pair","label":"Cyan 15% · Magenta 20% · Yellow 65%"},{"slots":[1,2,5],"ratios":[0.25,0.35,0.4],"role":"pair","label":"Cyan 25% · Magenta 35% · White 40%"},{"slots":[1,2,3],"ratios":[0.6,0.25,0.15],"role":"pair","label":"Cyan 60% · Magenta 25% · Yellow 15%"}]]}
```
