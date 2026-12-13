# Set N: what to click (plate A', natural-light photos)

You click corners on five photos. You do not see any colour: the page only draws the outline of the plate. Nothing is
uploaded: each photo gives a small JSON file, and you send those files to me in the chat.

## Where

Open the site with `?dev` added to the address: `https://bingsubandit.github.io/p3c-recolor/?dev`
(the page is called "Marking tasks (dev)"). The list is under the heading **Set N (robustness set, plate A')**. Click a
task title and the photo opens in the marker.

## Which photos (in this order)

| Photo    | Task title in the list                      | Shows                                                |
| -------- | ------------------------------------------- | ---------------------------------------------------- |
| APC_0023 | Set N, B top-down, x runs up (APC_0023)     | piece B from above, turned: first unit at the bottom |
| APC_0021 | Set N, B front, about 20 degrees (APC_0021) | piece B, front                                       |
| APC_0024 | Set N, B front, about 50 degrees (APC_0024) | piece B, front                                       |
| APC_0025 | Set N, A front, about 40 degrees (APC_0025) | piece A, front                                       |
| APC_0026 | Set N, A front, about 35 degrees (APC_0026) | piece A, front                                       |

**APC_0018, 0019 and 0022 cannot be clicked:** they are the back views and the page has no task for them (no window of the
plate is visible from the back). Nothing to do for them. APC_0023 is the only top-down photo of a row piece, and it is piece
B, so the tops of piece A cannot be read from this set.

## What you click (every photo)

Each task is 8 steps, one at a time: **6 corners, then 2 check corners.** Each step shows a small drawing of the plate with
the point to click numbered, and a sentence naming the part. Read the yellow and blue callouts: they say where people go wrong.

- Front photos (0021, 0024, 0025, 0026): click the FRONT face of the piece, the side with the sloped roof strip on top and
  the black base plate in front. The corners belong to the first and last coloured unit, 6 mm inside the ends: do not click
  the outer ends of the piece (the white pins). The wall top is a third of the way up the unit, below the ridge. The ridge is
  the top edge of the sloped strip, not the topmost outline (that is the back edge of the flat top, 4 mm behind it).
- Top-down photo (0023): the piece is turned so that x runs up. The first unit is at the BOTTOM of the photo and the black
  front strip of the base is on the right. Click the top faces. Pin tops are raised 13 mm, so the visible pin-top corner
  is the BACK edge. The last two points are the back base corners; they are dark against the paper and snap.

Place a point: press and hold on the photo (a magnifier shows), move to the corner, release. Esc cancels. The wheel and
two-finger pinch zoom and pan. If a corner is hidden or in a shadow or glare, say so in the chat; the page lets you
mark a unit as excluded with a reason where it asks.

## Sending the result

When all 8 steps are done press **Export clicks**. The browser downloads a file named like `N_B_T_APC_0023.clicks.json`.
Send the five files (or each one as you finish it) to me in the chat. I put them in the repository next to the photos.

## What this is not

Please do not look at colours, compare units, or tell me how the photos "look" before the files are in. The predictions are
registered (`predictions.json`) and the photos are scored only after the pins-and-paper photo checks pass; the clicks are
only the camera and window positions.
