# The example lighthouse

`make_lighthouse.py` writes `app/public/examples/lighthouse.3mf`, a self-made painted model (no third-party model
or texture): eight colours, one watertight solid, 78 x 78 x 89 mm. Run it again after any change and commit the
file with it; two runs give the same bytes (checked with manifold3d 4.0.0).

    pip install -r project/design/lighthouse/requirements.txt
    python3 project/design/lighthouse/make_lighthouse.py
    python3 tools/check_3mf.py app/public/examples/lighthouse.3mf

`app/src/lib/threemf/lighthouse.test.ts` checks the committed file (colours, one closed solid, size, overhangs,
export). CI does not run the generator.

Slicing (Bambu Studio 2.9.2 headless, the app's export with a five-filament CMYK + white mix per colour, 0.2 mm
layers, P3C 0.4 nozzle): 445 layers, 5 h 51 min, 62 g including prime tower and flush; with supports switched on
at thresholds of 30, 45 and 50 degrees no support is generated. Not printed yet.

Flares and arch tops are 52 degrees from horizontal for that reason (45 degree faces got support at a threshold
of 45).
