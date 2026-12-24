# Set N: what to click (plate A', natural-light photos)

You click corners on three photos (two more only if I ask). You do not see any colour: the page only draws the outline of the
plate. Nothing is uploaded: each photo gives a small JSON file, and you send those files to me in the chat.
**Time: about 5 minutes per photo (8 points each), so about 15 minutes for the three. This is my estimate, not a measurement.**

## Where

Open the site with `?dev` added to the address: `https://bingsubandit.github.io/p3c-recolor/?dev`
(the page is called "Marking tasks (dev)"). Checked on the live site on Dec 13: the list shows the Set N tasks below, and
"Open" shows the marker with "step 1 of 8" and an Export clicks button. In the list, find the heading **Set N (robustness set,
plate A')**, find the task title, and press **Open** next to it.

## Which photos

Round 1 covers everything we need (the tops, and the roofs from above and from the front, of both pieces):

| Photo    | Task title in the list                           | Shows                                      |
| -------- | ------------------------------------------------ | ------------------------------------------ |
| APC_0023 | Set N, B top-down, x runs up (APC_0023)          | piece B from above (the only top-down one) |
| APC_0024 | Set N, B front, about 50 degrees (APC_0024)      | piece B, front                             |
| APC_0032 | Set N, A front, a low to medium angle (APC_0032) | piece A, front                             |

Only if I ask (a round-1 photo failed its check): APC_0030 (Set N, B front, about 25 degrees) and APC_0033 (Set N, A front, a
low to medium angle). Do not click the others (0021, 0025, 0026, 0031, 0034, and the wedge photos 0020, 0027, 0028, 0029):
they show the same views again and add nothing. APC_0018, 0019 and 0022 are back views with no task.

## What you click (every photo)

Each task is 8 steps, one at a time: **6 corners, then 2 check corners.** Each step shows a small drawing of the plate with the
point numbered, and a sentence naming the part. Read the yellow and blue callouts: they say where people go wrong.

- Front photos (0024, 0032): click the FRONT face of the piece, the side with the sloped roof strip on top and the black base
  plate in front. The corners belong to the first and last coloured unit, 6 mm inside the ends: do not click the outer ends of
  the piece (the white pins). The wall top is a third of the way up the unit, below the ridge. The ridge is the top edge of the
  sloped strip, not the topmost outline (that is the back edge of the flat top, 4 mm behind it).
- Top-down photo (0023): the piece is turned so that x runs up. The first unit is at the BOTTOM of the photo and the black front
  strip of the base is on the right. Click the top faces. Pin tops are raised 13 mm, so the visible pin-top corner is the BACK
  edge. The last two points are the back base corners; they are dark against the paper and snap.

Place a point: press and hold on the photo (a magnifier shows), move to the corner, release. Esc cancels. The wheel and
two-finger pinch zoom and pan. If a unit is in a shadow or glare, mark it excluded with a reason where the page asks.

## Sending the result

When all 8 steps are done press **Export clicks**. The browser downloads a file named like `N_B_T_APC_0023.clicks.json`. Send
the files to me in the chat, each one as you finish it is fine. I put them in the repository next to the photos.

## What this is not

Please do not look at colours, compare units, or tell me how the photos "look" before the files are in. The predictions are
registered (`predictions.json`, amendments in `README.md`) and the photos are scored only after the pins-and-paper checks pass;
the clicks are only the camera and window positions.
