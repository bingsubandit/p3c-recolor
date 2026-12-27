# Rendered photos with known answers (T.1): design

State of Dec 27. Approved by Maia that day: real ridges on the sides and the top, real lamps with a size and a
position, a real lens, nothing painted on; Blender Cycles as the renderer if it passes the accuracy check, otherwise
Mitsuba on her processor. This replaces the engine choice made earlier that day (Mitsuba).

Rule (Maia): "We do not apply fake effects we render them properly." Purpose: photos whose true colours are known, to
test **photo reading** only. It uses the app's own optics, so it can never support the light model or a method.

## One scene, one path tracer

A camera ray passes a thin lens, meets a rough dielectric surface with relief, is mirrored into the room or refracted,
walks through the plastic (extinction and albedo by place, from the slicer's split of each layer), leaves through the
relief and ends on a light with a size and a place. Reflection and light inside are not separate layers.

- Relief from the slicer: grooves between layers and sub-layers, seams between touching loops, rounded corners, top
  lines at their direction, width and spacing with the wall ring around them.
- Room: area lights in a 3 x 3 x 1.5 m box, paper, the dark base, the phone behind the lens.
- After the lens only what a camera does: photon and read noise from the sensor's profile, Bayer sampling, tone curve
  and JPEG. No denoiser. Render noise may stand for sensor noise only after its distribution is shown to match.
- Exact reuse only: light adds, so lamps may be rendered one by one and rescaled. Geometry, pose and lamp places not.

## Fitting and checking

The print split and the check criterion are in `tools/cardrender/CHECK.md`, written before the first render. The light
of a photo is estimated from its bare paper (and, for the card, its white strips): non-negative least squares over the
room's lights, smoothing chosen by leaving paper sectors out (`render/lightfit.py`).

| assumed                                                      | to be measured by                                       |
| ------------------------------------------------------------ | ------------------------------------------------------- |
| line cross-section: the slicer's half-round ends             | groove contrast on close walls (weak at 3-5 px a layer) |
| roughness (renders so far: 0.1, 0.2, 0.4)                    | shine against angle on fit prints                       |
| no offsets, width changes or bumps                           | edge positions on coupon A and Print V, as geometry     |
| thin lens, aperture radius 1.86 mm, no other blur, no fringe | slanted black/paper edges                               |
| room size, paper albedo 0.8, phone albedo 0.05               | not measured                                            |

## Choosing the renderer

Criteria and order of tests: `tools/cardrender/CYCLES.md` (95 % interval of Cycles / Mitsuba - 1 within +-0.3 %,
standard errors at most 0.1 %, at least 16 seeds; slabs and bounce caps, touching filaments, rough surfaces under a
lamp and a window, then her PC's processor against its graphics card, then one scoring on a new layout).
1 to 3 and 4 pass: her GPU. Only 4 fails: whichever is faster on her processor. 1 to 3 fail: Mitsuba. LuxCore only if
both are too slow. Cycles is used as a tool; none of its code is copied.

## Later: the evaluation cards' photos

APC_0075 to 0099 (25 RAW, very different settings) stay closed until job 1 is scored; the lead says when. Then they are
targets: can the renderer recreate each setting (light direction and size, background, angle, focus), the card's colours
being known and the same in every photo? One scene description per setting; lamp and camera fitted on some photos of
a setting and checked on the others of the same setting; that split is written before any of them is opened.

## Her PC

A portable folder (no administrator rights, no network, no photos): `run.bat`, one result folder, resumable. It
reports processor, memory, graphics card and whether AMD's HIP runtime is there, and nothing else. Built and run on a
Windows runner by `.github/workflows/cardrender-pc.yml`. A Blender GPU run joins it only if Cycles passes, with a
portable copy that leaves an installed Blender alone.

## Known limits

Paper shading says little about lights low behind the camera. Mitsuba's GGX surface loses energy (one reflection
only), so its renders use Beckmann. Mitsuba in single precision loses light in very large objects (2 m slab: white
1 % low).
