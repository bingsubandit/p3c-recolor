"""Scratch: the same card with the light inside the plastic found by Cycles' random walk, or as a plain surface."""
import numpy as np
import scene as sc

IOR = 1.459
single = lambda A: 1 - np.exp(A * (-5.09406 + A * (2.61188 - A * 4.31805)))  # Cycles: single scattering from the colour
_A = np.linspace(0, 1, 20001)
colour_of = lambda w: np.interp(w, single(_A), _A)
stretch = lambda A: 1.9 - A + 3.5 * (A - 0.8) ** 2


def use(kind):
    """Replaces scene.volume: the blocks' glass shell and volume become one surface of `kind` (walk, opaque)."""
    def volume(material, box, cells, mats):
        import bpy
        if not material.name.startswith("glass"):
            return
        nodes, links = material.node_tree.nodes, material.node_tree.links
        rough = nodes_rough = next(n for n in nodes if n.type == "BSDF_GLASS").inputs["Roughness"].default_value
        nodes.clear()
        out = nodes.new("ShaderNodeOutputMaterial"); p = nodes.new("ShaderNodeBsdfPrincipled")
        p.distribution = "MULTI_GGX"; p.inputs["Roughness"].default_value = rough; p.inputs["IOR"].default_value = IOR
        links.new(p.outputs[0], out.inputs["Surface"])
        sigma = np.array([m["sigma_t"] for m in mats], "f8"); w = np.array([m["albedo"] for m in mats], "f8")
        A = colour_of(w)
        if kind in ("walkx", "opaquex"):  # the outside reflectance of the exact slab (cycles/exact.py), surface shine taken off
            import exact
            f0 = ((IOR - 1) / (IOR + 1)) ** 2
            A = np.array([[(exact.radiance(a, b, 6.0, 32, 26) - f0) / (1 - f0) for a, b in zip(x, y)] for x, y in zip(sigma, w)])
            A = np.clip(A, 0.001, 0.99)
        radius = 1 / (sigma * stretch(A))
        if kind.startswith("walk"):
            p.subsurface_method = "RANDOM_WALK"; p.inputs["Subsurface Weight"].default_value = 1.0
            p.inputs["Subsurface Scale"].default_value = 1.0
        parts = {"Base Color": A}
        if kind.startswith("walk"):
            parts["Subsurface Radius"] = radius
        used = np.unique(cells)
        if len(used) == 1:
            for k, v in parts.items():
                v = v[used[0]]; p.inputs[k].default_value = (*v, 1) if k == "Base Color" else tuple(v)
            return
        x0, x1, _, _, z0, z1 = box
        coord = nodes.new("ShaderNodeTexCoord"); split = nodes.new("ShaderNodeSeparateXYZ"); links.new(coord.outputs["Object"], split.inputs[0])
        join = nodes.new("ShaderNodeCombineXYZ"); links.new(split.outputs["X"], join.inputs["X"]); links.new(split.outputs["Z"], join.inputs["Y"])
        place = nodes.new("ShaderNodeVectorMath"); place.operation = "MULTIPLY_ADD"; links.new(join.outputs[0], place.inputs[0])
        place.inputs[1].default_value = (1 / (x1 - x0), 1 / (z1 - z0), 0); place.inputs[2].default_value = (-x0 / (x1 - x0), -z0 / (z1 - z0), 0)
        nz, nx = cells.shape
        for k, v in parts.items():
            im = bpy.data.images.new(k, nx, nz, alpha=True, float_buffer=True, is_data=True)
            px = np.ones((nz, nx, 4), "f4"); px[..., :3] = v[cells]; im.pixels.foreach_set(px.ravel()); im.pack()
            t = nodes.new("ShaderNodeTexImage"); t.image, t.interpolation, t.extension = im, "Closest", "EXTEND"
            links.new(place.outputs[0], t.inputs["Vector"]); links.new(t.outputs["Color"], p.inputs[k])
    sc.volume = volume
