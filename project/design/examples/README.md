# The example models

`make_examples.py` writes the models behind the picture tiles (start page and File > Examples) into
`app/public/examples`, and their preview pictures into `thumbs/`. All are self-made; two runs give the same bytes.
The lighthouse model itself comes from `../lighthouse/`.

    pip install -r project/design/lighthouse/requirements.txt
    python3 project/design/examples/make_examples.py
    python3 tools/check_3mf.py app/public/examples/slopes.3mf    # and the other .3mf

| File             | What it is for                                                                                      |
| ---------------- | --------------------------------------------------------------------------------------------------- |
| `slopes.3mf`     | Red, grey, skin and brown over faces every 15 degrees from wall to flat top, and over a curved ramp |
| `colours.3mf`    | Hues, light tints, dark shades and a grey ramp, the same chart on the top and on the front wall     |
| `details.3mf`    | Stripes and squares from 3 mm down to 0.4 mm, on the wall and on the top                            |
| `window.3mf`     | A frame and a pane as two solid parts: either can be set to see-through                             |
| `beach-ball.glb` | A textured model, for the texture path                                                              |

`app/src/lib/examples.test.ts` checks the committed files (open, export through `check_3mf.py`, size, the
slope angles). CI does not run the generator. None of these has been printed.
