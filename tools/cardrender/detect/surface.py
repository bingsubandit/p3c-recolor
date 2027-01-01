"""The plastic as one surface with Cycles' random-walk subsurface scattering, for card DETECTION only: light is still
simulated inside the plastic, at a few percent of the samples the full volume needs. Never for colour or line contrast:
it misses part of the darkening at strip edges and at the foot (project/research/rendered-photos-plan-2026-12-30.md).

The base colour of each plastic is what gives the exact flat slab's reflectance (cycles/exact.py), so that the random
walk need not be trusted for it."""

import contextlib
import os
import sys

import numpy as np

sys.path.insert(
    0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../cycles")
)

import exact  # noqa: E402
import scene as sc  # noqa: E402

# the depth of the card, the slab whose reflectance the base colour is made to give
DEPTH = 6.0


def stretch(colour):
    """Cycles turns a radius into a mean free path with this factor of the base colour (random walk)."""
    return 1.9 - colour + 3.5 * (colour - 0.8) ** 2


def base_colour(sigma, albedo):
    """Reflectance from inside of the exact slab: what is left of its radiance without the surface's own shine."""
    shine = ((exact.IOR - 1) / (exact.IOR + 1)) ** 2
    out = (exact.radiance(sigma, albedo, DEPTH, 32, 26) - shine) / (1 - shine)
    return float(np.clip(out, 0.001, 0.99))


def blend(spec, height):
    """Mixed cells of the card (of this height) as one plastic each, extinction and scattering blended by share: light
    crosses many layers, which a surface per layer does not know. A cell whose last layer is black keeps that black on
    its top face."""
    mats, out = spec["materials"], []
    for u0, u1, z0, z1, m, heights in spec["blocks"][0]["cells"]:
        if isinstance(m, list):
            share = np.array(heights) / sum(heights)
            t = np.array([mats[i]["sigma_t"] for i in m])
            s = t * np.array([mats[i]["albedo"] for i in m])
            t, s, top = share @ t, share @ s, m[-1]
            mats.append(dict(sigma_t=t.tolist(), albedo=(s / t).tolist()))
            m = len(mats) - 1
            if max(mats[top]["albedo"]) < 0.5 and z1 == height:
                out.append([u0, u1, z1 - 0.16, z1, top, [0.2]])
                z1 -= 0.16
        out.append([u0, u1, z0, z1, m, [0.2]])
    spec["blocks"][0]["cells"] = out


@contextlib.contextmanager
def random_walk():
    """Within it scene.build gives its blocks this surface in place of the volume. (scene.py itself stays as it is: the
    PC folder's reference value is tied to its source.)"""
    volume, sc.volume = sc.volume, walk
    try:
        yield
    finally:
        sc.volume = volume


def walk(material, box, cells, mats):
    """Takes the place of scene.volume: a block's glass becomes a random-walk surface, read by place (x, z) from
    images of base colour and radius."""
    import bpy

    if not material.name.startswith("glass"):
        return
    nodes, links = material.node_tree.nodes, material.node_tree.links
    glass = next(n for n in nodes if n.type == "BSDF_GLASS")
    roughness = glass.inputs["Roughness"].default_value
    nodes.clear()
    out = nodes.new("ShaderNodeOutputMaterial")
    shader = nodes.new("ShaderNodeBsdfPrincipled")
    shader.distribution = "MULTI_GGX"
    shader.subsurface_method = "RANDOM_WALK"
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["IOR"].default_value = exact.IOR
    shader.inputs["Subsurface Weight"].default_value = 1.0
    shader.inputs["Subsurface Scale"].default_value = 1.0
    links.new(shader.outputs[0], out.inputs["Surface"])
    used = np.unique(cells)
    sigma = np.array([m["sigma_t"] for m in mats], "f8")
    colour = np.full(sigma.shape, 0.5)
    for i in used:
        colour[i] = [
            base_colour(s, a) for s, a in zip(mats[i]["sigma_t"], mats[i]["albedo"])
        ]
    parts = {"Base Color": colour, "Subsurface Radius": 1 / (sigma * stretch(colour))}
    if len(used) == 1:
        for name, value in parts.items():
            v = tuple(float(x) for x in value[used[0]])
            shader.inputs[name].default_value = (*v, 1) if name == "Base Color" else v
        return
    x0, x1, _, _, z0, z1 = box
    where = nodes.new("ShaderNodeTexCoord")
    split = nodes.new("ShaderNodeSeparateXYZ")
    join = nodes.new("ShaderNodeCombineXYZ")
    place = nodes.new("ShaderNodeVectorMath")
    place.operation = "MULTIPLY_ADD"
    links.new(where.outputs["Object"], split.inputs[0])
    links.new(split.outputs["X"], join.inputs["X"])
    links.new(split.outputs["Z"], join.inputs["Y"])
    links.new(join.outputs[0], place.inputs[0])
    place.inputs[1].default_value = (1 / (x1 - x0), 1 / (z1 - z0), 0)
    place.inputs[2].default_value = (-x0 / (x1 - x0), -z0 / (z1 - z0), 0)
    nz, nx = cells.shape
    for name, value in parts.items():
        image = bpy.data.images.new(
            name, nx, nz, alpha=True, float_buffer=True, is_data=True
        )
        pixels = np.ones((nz, nx, 4), "f4")
        pixels[..., :3] = value[cells]
        image.pixels.foreach_set(pixels.ravel())
        image.pack()
        node = nodes.new("ShaderNodeTexImage")
        node.image, node.interpolation, node.extension = image, "Closest", "EXTEND"
        links.new(place.outputs[0], node.inputs["Vector"])
        links.new(node.outputs["Color"], shader.inputs[name])
