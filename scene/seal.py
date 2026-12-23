"""The wax seal of the front page, built from code and rendered with Cycles.

blender -b --factory-startup -P seal.py -- --frames 0,60,120 --out build/test --samples 64 --scale 50
"""
import argparse
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
IMPRESSION = 0.735  # radius of the stamped part, the whole seal is about 1
FLOOR = 0.07  # how high the stamped field lies above the middle of the seal
RELIEF = 0.05
RIM = 0.165


# --------------------------------------------------------------------- maps

def blur(a, sigma):
    n = a.shape[0]
    f = np.fft.rfftfreq(n)
    g = np.fft.fftfreq(n)
    k = np.exp(-2 * (math.pi * sigma) ** 2 * (f[None, :] ** 2 + g[:, None] ** 2))
    return np.fft.irfft2(np.fft.rfft2(a) * k, s=a.shape).astype(np.float32)


def load(name):
    image = bpy.data.images.load(os.path.join(HERE, "build", name + ".png"))
    n = image.size[0]
    pixels = np.empty(n * n * 4, np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    return pixels.reshape(n, n, 4)[::2, ::2, 0].copy()


def noise(seed, sigma, n=1024):
    a = blur(np.random.default_rng(seed).standard_normal((n, n)).astype(np.float32), sigma)
    return a / a.std()


def sample(a, x, y):
    """Bilinear, x and y in -1..1."""
    n = a.shape[0]
    u = np.clip((x + 1) * 0.5 * n - 0.5, 0, n - 1.001)
    v = np.clip((y + 1) * 0.5 * n - 0.5, 0, n - 1.001)
    i, j = u.astype(np.int32), v.astype(np.int32)
    fu, fv = u - i, v - j
    return (a[j, i] * (1 - fu) * (1 - fv) + a[j, i + 1] * fu * (1 - fv)
            + a[j + 1, i] * (1 - fu) * fv + a[j + 1, i + 1] * fu * fv)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# --------------------------------------------------------------------- meshes

def mesh_from(name, verts, quads, attributes=()):
    mesh = bpy.data.meshes.new(name)
    mesh.vertices.add(len(verts))
    mesh.vertices.foreach_set("co", verts.astype(np.float32).ravel())
    mesh.loops.add(quads.size)
    mesh.loops.foreach_set("vertex_index", quads.astype(np.int32).ravel())
    mesh.polygons.add(len(quads))
    mesh.polygons.foreach_set("loop_start", np.arange(0, quads.size, 4, dtype=np.int32))
    mesh.update(calc_edges=True)
    mesh.shade_smooth()
    for key, values in attributes:
        mesh.attributes.new(key, "FLOAT", "POINT").data.foreach_set("value", values.astype(np.float32).ravel())
    thing = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(thing)
    return thing


def grid_quads(rows, columns, wrap=True):
    r = np.arange(rows - 1)[:, None]
    c = np.arange(columns if wrap else columns - 1)[None, :]
    d = (c + 1) % columns
    return np.stack([r * columns + c, (r + 1) * columns + c, (r + 1) * columns + d, r * columns + d], -1).reshape(-1, 4)


class Outline:
    """The uneven edge both faces share."""

    def __init__(self, seed=5):
        self.a, self.b = noise(seed, 90), noise(seed + 1, 26)

    def __call__(self, angle):
        x, y = np.cos(angle) * 0.6, np.sin(angle) * 0.6
        return 1 + 0.028 * sample(self.a, x, y) + 0.007 * sample(self.b, x, y)


def face(name, relief, outline, seed, detail=1.0, blank=False, thumbs=(), cracks=None):
    """One side of the seal as a height field on a polar grid. Up is +z."""
    turns = int(2600 * detail)
    inner, outer = int(760 * detail), int(200 * detail)
    angle = np.linspace(0, 2 * math.pi, turns, endpoint=False)[None, :]
    edge = outline(angle)
    t_in = np.linspace(0.0005, 1, inner)[:, None]
    t_out = np.linspace(0, 1, outer + 1)[1:, None]
    t_out = 1 - (1 - t_out) ** 1.8  # more rings where the edge turns down
    wall = IMPRESSION * 1.03
    r = np.concatenate([np.broadcast_to(t_in * wall, (inner, turns)), wall + t_out * (edge - wall)], 0)
    x, y = r * np.cos(angle), r * np.sin(angle)

    low, mid, fine, grain = noise(seed, 100), noise(seed + 1, 30), noise(seed + 2, 7), noise(seed + 3, 1.6)
    u, v = x / IMPRESSION, y / IMPRESSION
    inside = np.maximum(np.abs(u), np.abs(v)) < 0.999
    crisp, soft, wide = relief
    raised = np.where(inside, sample(crisp, u, v), 0)
    around = np.where(inside, sample(wide, u, v), 0)
    rho = r / IMPRESSION
    if blank:  # wax just poured, lying a little high and still smooth
        raised, around = raised * 0, around * 0

    # a slightly bowed field, the relief worn here and there, then the wall up to the rim
    wear = 1 - 0.22 * smooth(0.4, 1.8, sample(mid, x * 0.8, y * 0.8))
    field = FLOOR + 0.012 * (1 - rho ** 2) + RELIEF * raised * wear + 0.0035 * sample(low, x, y)
    if blank:
        field = FLOOR + 0.052 * np.clip(1 - rho ** 4, 0, 1) ** 0.6 + 0.004 * sample(low, x, y) + 0.0015 * sample(mid, x, y)
    s = np.clip((r - 0.80) / np.maximum(edge - 0.80, 0.05), 0, 1)
    rim = RIM * np.clip(1 - s ** 2.6, 0, 1) ** 0.5
    rim = rim * (1 + 0.12 * sample(low, x * 0.7, y * 0.7) + 0.06 * sample(mid, x * 0.8, y * 0.8))
    for turn, depth in thumbs:
        rim = rim - depth * np.exp(-((x - 0.9 * math.cos(turn)) ** 2 + (y - 0.9 * math.sin(turn)) ** 2) / 0.0075) * np.clip(rim / 0.08, 0, 1)
    up = smooth(0.985, 1.075, rho + 0.004 * sample(mid, x, y))
    z = field * (1 - up) + rim * up
    z += (0.0011 * sample(fine, x, y) + 0.00035 * sample(grain, x, y)) * np.clip(z / 0.05, 0, 1)
    z[-1] = 0

    hollow = np.clip((around - raised) * 2.1 + 0.10, 0, 1) * (rho < 1) + 0.9 * np.exp(-((rho - 1.0) / 0.018) ** 2)
    if blank:
        hollow = hollow * 0
    verts = np.stack([x, y, z], -1).reshape(-1, 3)
    made = mesh_from(name, verts, grid_quads(inner + outer, turns), [
        ("hollow", hollow), ("inlay", 1 - smooth(0.985, 1.02, rho + 0.003 * sample(mid, x, y))), ("raised", raised),
        ("fresh", np.zeros_like(rho))])
    if cracks:
        a, b = x / IMPRESSION / 1.4, y / IMPRESSION / 1.4
        n = cracks["piece"].shape[0]
        i = np.clip(((a + 1) * 0.5 * n).astype(np.int32), 0, n - 1)
        j = np.clip(((b + 1) * 0.5 * n).astype(np.int32), 0, n - 1)
        made["cracks"] = 1
        return made, dict(verts=verts, depth=sample(cracks["depth"], a, b).ravel(), lip=sample(cracks["lip"], a, b).ravel(),
                          time=sample(cracks["time"], a, b).ravel(), piece=cracks["piece"][j, i].ravel(),
                          thick=np.clip(z / 0.06, 0, 1).ravel())
    return made


def break_front(thing, base, progress):
    """Opens the cracks up to `progress` and lets the pieces settle at different heights."""
    x, y, z = base["verts"].T
    opened = smooth(0.0, 0.10, progress * 1.12 - base["time"]) * (base["time"] > 0.01)
    move = np.zeros_like(z)
    rng = np.random.default_rng(3)
    for k in range(1, int(base["piece"].max()) + 1):
        mine = base["piece"] == k
        if not mine.any():
            continue
        rise, tx, ty = rng.uniform(-0.016, 0.012), rng.uniform(-0.045, 0.045), rng.uniform(-0.045, 0.045)
        cx, cy = x[mine].mean(), y[mine].mean()
        move[mine] = rise + tx * (x[mine] - cx) + ty * (y[mine] - cy)
    settle = float(smooth(0.35, 1.0, np.float64(progress)))
    out = base["verts"].copy()
    out[:, 2] = z + base["thick"] * (move * settle + opened * (0.005 * base["lip"] - 0.075 * base["depth"]))
    thing.data.vertices.foreach_set("co", out.astype(np.float32).ravel())
    thing.data.attributes["fresh"].data.foreach_set("value", (opened * np.clip(base["depth"] * 1.3, 0, 1)).astype(np.float32))
    thing.data.update()


def cord(name, points, radius=0.05, pitch=0.24, plies=3):
    """Twisted silk along a smooth path, each ply made of finer yarns."""
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    spline = curve.splines.new("NURBS")
    spline.points.add(len(points) - 1)
    for p, q in zip(spline.points, points):
        p.co = (*q, 1)
    spline.use_endpoint_u = True
    spline.order_u = 4
    spline.resolution_u = 24
    helper = bpy.data.objects.new(name, curve)
    bpy.context.scene.collection.objects.link(helper)
    line = np.array([v.co[:] for v in helper.to_mesh().vertices])
    bpy.data.objects.remove(helper)
    length = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
    steps = int(length[-1] / 0.004)
    s = np.linspace(0, length[-1], steps)
    path = np.stack([np.interp(s, length, line[:, i]) for i in range(3)], -1)
    tangent = np.gradient(path, axis=0)
    tangent /= np.linalg.norm(tangent, axis=1)[:, None]
    side = np.cross(tangent, [0.0, 0.0, 1.0])
    side /= np.linalg.norm(side, axis=1)[:, None]
    up = np.cross(side, tangent)
    made = []
    phi = np.linspace(0, 2 * math.pi, 40, endpoint=False)
    for k in range(plies):
        turn = 2 * math.pi * (s / pitch + k / plies)
        centre = path + radius * 0.56 * (np.cos(turn)[:, None] * side + np.sin(turn)[:, None] * up)
        yarns = 1 + 0.07 * np.abs(np.cos(4.5 * phi[None, :] - s[:, None] * 95))
        ring = radius * 0.56 * yarns
        verts = (centre[:, None, :] + (ring * np.cos(phi))[..., None] * side[:, None, :]
                 + (ring * np.sin(phi))[..., None] * up[:, None, :])
        made.append(mesh_from(f"{name}.{k}", verts.reshape(-1, 3), grid_quads(steps, len(phi)),
                              [("fibre", np.broadcast_to(phi[None, :] * 9 - s[:, None] * 190, (steps, len(phi))))]))
    return made


# --------------------------------------------------------------------- materials

def nodes_of(material):
    material.use_nodes = True
    tree = material.node_tree
    return tree, next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")


def add(tree, kind, inputs=(), **settings):
    node = tree.nodes.new(kind)
    for key, value in settings.items():
        setattr(node, key, value)
    for key, value in dict(inputs).items():
        if isinstance(value, bpy.types.NodeSocket):
            tree.links.new(value, node.inputs[key])
        else:
            node.inputs[key].default_value = value
    return node


def texture(tree, scale, **inputs):
    place = next((n for n in tree.nodes if n.type == "TEX_COORD"), None) or tree.nodes.new("ShaderNodeTexCoord")
    return add(tree, "ShaderNodeTexNoise", {"Vector": place.outputs["Object"], "Scale": scale, **inputs}).outputs["Fac"]


def attribute(tree, name):
    return add(tree, "ShaderNodeAttribute", attribute_name=name).outputs["Fac"]


def mix(tree, factor, a, b):
    node = add(tree, "ShaderNodeMix", data_type="RGBA")
    for socket, value in ((node.inputs["Factor"], factor), (node.inputs[6], a), (node.inputs[7], b)):
        if isinstance(value, bpy.types.NodeSocket):
            tree.links.new(value, socket)
        else:
            socket.default_value = value
    return node.outputs[2]


def srgb(code, alpha=1):
    c = [int(code[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return (*[v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c], alpha)


def wax(name, body, dirt, inlay=None, inlay_dirt=None, rough=0.4, glow=(1.0, 0.52, 0.16), depth=0.03, gilt=False):
    material = bpy.data.materials.new(name)
    tree, bsdf = nodes_of(material)
    cloud = texture(tree, 1.7, Detail=6.0, Roughness=0.6)
    grain = texture(tree, 30.0, Detail=8.0, Roughness=0.7)
    spread = add(tree, "ShaderNodeMapRange", {"Value": cloud, "From Min": 0.3, "From Max": 0.72}).outputs["Result"]
    base = mix(tree, spread, srgb(body[0]), srgb(body[1]))
    hollow = attribute(tree, "hollow")
    base = mix(tree, add(tree, "ShaderNodeMath", {0: hollow, 1: 0.92}, operation="MULTIPLY").outputs[0], base, srgb(dirt))
    if inlay:
        inner = mix(tree, spread, srgb(inlay[0]), srgb(inlay[1]))
        inner = mix(tree, add(tree, "ShaderNodeMath", {0: hollow, 1: 0.7}, operation="MULTIPLY").outputs[0], inner, srgb(inlay_dirt))
        base = mix(tree, attribute(tree, "inlay"), base, inner)
    base = mix(tree, attribute(tree, "fresh"), base, srgb("#8A5420"))
    if gilt:  # brass dust left on the high parts, rubbed away in places
        worn = texture(tree, 4.5, Detail=9.0, Roughness=0.72)
        high = add(tree, "ShaderNodeMapRange", {"Value": attribute(tree, "raised"), "From Min": 0.34, "From Max": 0.74}).outputs["Result"]
        kept = add(tree, "ShaderNodeMapRange", {"Value": worn, "From Min": 0.34, "From Max": 0.47}).outputs["Result"]
        gold = add(tree, "ShaderNodeMath", {0: high, 1: kept}, operation="MULTIPLY").outputs[0]
        base = mix(tree, gold, base, srgb("#D9A94F"))
        tree.links.new(gold, bsdf.inputs["Metallic"])
    tree.links.new(base, bsdf.inputs["Base Color"])
    bsdf.inputs["Subsurface Weight"].default_value = 1
    bsdf.inputs["Subsurface Radius"].default_value = glow
    bsdf.inputs["Subsurface Scale"].default_value = depth
    shine = add(tree, "ShaderNodeMapRange", {"Value": grain, "From Min": 0.3, "From Max": 0.7, "To Min": rough - 0.1, "To Max": rough + 0.14})
    tree.links.new(shine.outputs["Result"], bsdf.inputs["Roughness"])
    bsdf.inputs["Coat Weight"].default_value = 0.22
    bsdf.inputs["Coat Roughness"].default_value = 0.22
    bump = add(tree, "ShaderNodeBump", {"Height": grain, "Strength": 0.12, "Distance": 0.006})
    tree.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return material


def silk(name, colour):
    material = bpy.data.materials.new(name)
    tree, bsdf = nodes_of(material)
    fibre = add(tree, "ShaderNodeMath", {0: attribute(tree, "fibre")}, operation="SINE").outputs[0]
    base = mix(tree, add(tree, "ShaderNodeMapRange", {"Value": fibre, "From Min": -1.0}).outputs["Result"],
               tuple(c * 0.45 for c in srgb(colour)[:3]) + (1,), srgb(colour))
    tree.links.new(base, bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.42
    bsdf.inputs["Anisotropic"].default_value = 0.6
    bsdf.inputs["Sheen Weight"].default_value = 0.5
    bump = add(tree, "ShaderNodeBump", {"Height": fibre, "Strength": 0.5, "Distance": 0.004})
    tree.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return material


def brass(name, hollow=False):
    material = bpy.data.materials.new(name)
    tree, bsdf = nodes_of(material)
    cloud = texture(tree, 3.2, Detail=9.0, Roughness=0.68)
    scratch = texture(tree, 24.0, Detail=6.0, Distortion=1.2)
    age = add(tree, "ShaderNodeMapRange", {"Value": cloud, "From Min": 0.42, "From Max": 0.70}).outputs["Result"]
    base = mix(tree, age, srgb("#C99B4C"), srgb("#7A5524"))
    if hollow:
        base = mix(tree, attribute(tree, "raised"), base, srgb("#3A2710"))
    tree.links.new(base, bsdf.inputs["Base Color"])
    bsdf.inputs["Metallic"].default_value = 1
    shine = add(tree, "ShaderNodeMapRange", {"Value": scratch, "From Min": 0.3, "From Max": 0.7, "To Min": 0.2, "To Max": 0.42})
    tree.links.new(shine.outputs["Result"], bsdf.inputs["Roughness"])
    bump = add(tree, "ShaderNodeBump", {"Height": scratch, "Strength": 0.05, "Distance": 0.01})
    tree.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return material


def lathe(name, profile, sides=160, facets=None):
    """Turns a list of (radius, height) around z. `facets` flattens the handle into that many sides."""
    angle = np.linspace(0, 2 * math.pi, sides, endpoint=False)
    rows = []
    for radius, height in profile:
        r = np.full(sides, float(radius))
        if facets and height > 0.27:
            wedge = 2 * math.pi / facets
            flat = math.cos(wedge / 2) / np.cos((angle % wedge) - wedge / 2)
            r = r * (0.25 + 0.75 * flat)
        rows.append(np.stack([r * np.cos(angle), r * np.sin(angle), np.full(sides, float(height))], -1))
    return mesh_from(name, np.concatenate(rows), grid_quads(len(profile), sides))


def matrix_stamp(relief, detail):
    """The brass matrix: its face is the counterseal turned inside out."""
    stamp = bpy.data.objects.new("stamp", None)
    bpy.context.scene.collection.objects.link(stamp)
    turns, rings = int(1500 * detail), int(420 * detail)
    angle = np.linspace(0, 2 * math.pi, turns, endpoint=False)[None, :]
    t = np.linspace(0.001, 1, rings)[:, None]
    x, y = t * np.cos(angle), t * np.sin(angle)
    raised = np.where(np.maximum(np.abs(x), np.abs(y)) < 0.999, sample(relief[0], x * 0.999, y * 0.999), 0)
    radius = IMPRESSION * 0.985
    verts = np.stack([x * radius, y * radius, RELIEF * raised], -1).reshape(-1, 3)
    engraved = mesh_from("engraved", verts, grid_quads(rings, turns)[:, ::-1], [("raised", raised)])
    engraved.data.materials.append(brass("engraved brass", hollow=True))
    engraved.parent = stamp
    body = lathe("stamp body", [(radius, 0), (radius + 0.004, 0.012), (radius + 0.004, 0.10), (radius - 0.02, 0.125), (radius - 0.12, 0.145),
                                (0.46, 0.19), (0.38, 0.23), (0.355, 0.26), (0.345, 0.30), (0.17, 1.05), (0.165, 1.10), (0.21, 1.13), (0.215, 1.17),
                                (0.17, 1.20), (0.05, 1.215), (0.001, 1.216)], facets=6)
    metal = brass("brass")
    body.data.materials.append(metal)
    body.parent = stamp
    for k in range(3):  # the pierced trefoil on top
        a = math.pi / 2 + (k - 1) * math.radians(92)
        bpy.ops.mesh.primitive_torus_add(major_segments=64, minor_segments=24, major_radius=0.105, minor_radius=0.042,
                                         location=(0.125 * math.cos(a), 0, 1.36 + 0.125 * math.sin(a)), rotation=(math.pi / 2, 0, 0))
        loop = bpy.context.object
        loop.data.shade_smooth()
        loop.data.materials.append(metal)
        loop.parent = stamp
    return stamp


def charter():
    """The sheet above the seal, folded up at its foot where the cord goes through."""
    image = bpy.data.images.load(os.path.join(HERE, "build", "deed.png"))
    image.colorspace_settings.name = "Non-Color"
    material = bpy.data.materials.new("vellum")
    tree, bsdf = nodes_of(material)
    uv = add(tree, "ShaderNodeAttribute", attribute_name="sheet_u")
    uw = add(tree, "ShaderNodeAttribute", attribute_name="sheet_v")
    at = add(tree, "ShaderNodeCombineXYZ", {"X": uv.outputs["Fac"], "Y": uw.outputs["Fac"]}).outputs["Vector"]
    ink = add(tree, "ShaderNodeTexImage", {"Vector": at}, image=image, extension="EXTEND").outputs["Color"]
    cloud = texture(tree, 0.9, Detail=8.0, Roughness=0.62)
    pores = texture(tree, 26.0, Detail=5.0)
    skin = mix(tree, add(tree, "ShaderNodeMapRange", {"Value": cloud, "From Min": 0.32, "From Max": 0.70}).outputs["Result"], srgb("#C6AE80"), srgb("#94754A"))
    tree.links.new(mix(tree, ink, srgb("#140B05"), skin), bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.62
    bsdf.inputs["Subsurface Weight"].default_value = 0.25
    bsdf.inputs["Subsurface Radius"].default_value = (1.0, 0.6, 0.3)
    bsdf.inputs["Subsurface Scale"].default_value = 0.012
    bump = add(tree, "ShaderNodeBump", {"Height": pores, "Strength": 0.16, "Distance": 0.01})
    tree.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    wave, crease = noise(71, 90), noise(72, 24)
    def sheet(name, x0, x1, y0, y1, depth, text):
        columns, rows = 520, 260
        x, y = np.meshgrid(np.linspace(x0, x1, columns), np.linspace(y0, y1, rows))
        z = depth + 0.05 * sample(wave, x / 5, (y - 3) / 5) + 0.012 * sample(crease, x / 5, (y - 3) / 5) - 0.02 * x ** 2
        u = (x - x0) / (x1 - x0)
        torn = lambda t, seed: 0.030 * sample(wave, t / 4, np.full_like(t, seed)) + 0.012 * sample(crease, t / 4, np.full_like(t, seed))
        near = lambda d: np.exp(-(d / 0.10) ** 2)
        y = y + torn(x, 0.3) * near(y - y0)
        x = x + torn(y, -0.4) * near(x - x0) - torn(y, 0.7) * near(x - x1)
        v = (y - 1.15) / (x1 - x0) * 4096 / 2340 + 0.10 if text else np.full_like(x, 0.985)
        thing = mesh_from(name, np.stack([x, y, z], -1).reshape(-1, 3), grid_quads(rows, columns, wrap=False), [("sheet_u", u), ("sheet_v", v)])
        thing.data.materials.append(material)
        thick = thing.modifiers.new("thick", "SOLIDIFY")
        thick.thickness = 0.012
        return thing

    sheet("sheet", -3.3, 3.3, 1.38, 5.6, -0.27, True)
    return sheet("fold", -3.31, 3.31, 1.36, 1.83, -0.17, False)


def backdrop():
    """Candles far behind, already out of focus, painted once so that they carry no noise."""
    w, h = 1024, 576
    x, y = np.meshgrid(np.linspace(-16 / 9, 16 / 9, w), np.linspace(-1, 1, h))
    warm = np.exp(-(((x - 0.95) / 1.05) ** 2 + ((y - 0.15) / 0.95) ** 2))
    cool = np.exp(-(((x + 1.2) / 1.5) ** 2 + ((y + 0.6) / 1.1) ** 2))
    picture = np.zeros((h, w, 4), np.float32)
    for c, (a, b) in enumerate(zip((0.055, 0.026, 0.010), (0.005, 0.013, 0.010))):
        picture[..., c] = 0.004 + a * warm + b * cool
    for cx, cy, r, power in [(1.38, 0.62, 0.115, 1.7), (1.62, 0.30, 0.10, 1.2), (0.28, 0.80, 0.075, 0.6), (1.20, 0.18, 0.06, 0.45), (-1.52, 0.72, 0.085, 0.30),
                             (1.70, -0.22, 0.07, 0.22)]:
        d = np.hypot(x - cx, y - cy) / r
        disc = 1 - smooth(0.90, 1.06, d)
        disc = disc * (0.72 + 0.34 * d ** 5)
        halo = 0.05 * np.exp(-(d / 2.6) ** 2)
        for c, tint in enumerate((1.0, 0.50, 0.17)):
            picture[..., c] += power * tint * (disc + halo) * 1.25
    picture[..., 3] = 1
    image = bpy.data.images.new("backdrop", w, h, float_buffer=True)
    image.colorspace_settings.name = "Linear Rec.709"
    image.pixels.foreach_set(picture.ravel())
    material = bpy.data.materials.new("backdrop")
    material.use_nodes = True
    tree = material.node_tree
    tree.nodes.clear()
    out = tree.nodes.new("ShaderNodeOutputMaterial")
    texture = add(tree, "ShaderNodeTexImage", image=image, extension="EXTEND")
    tree.links.new(add(tree, "ShaderNodeEmission", {"Color": texture.outputs["Color"], "Strength": 1.0}).outputs[0], out.inputs["Surface"])
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, -9))
    plane = bpy.context.object
    plane.scale = (17.5, 17.5 * 9 / 16, 1)
    plane.data.materials.append(material)
    for ray in ("visible_diffuse", "visible_glossy", "visible_transmission", "visible_volume_scatter", "visible_shadow"):
        setattr(plane, ray, False)
    return plane


# --------------------------------------------------------------------- light and camera

def area(name, at, target, size, power, colour, parent=None):
    light = bpy.data.lights.new(name, "AREA")
    light.shape = "DISK"
    light.size = size
    light.energy = power
    light.color = colour
    thing = bpy.data.objects.new(name, light)
    thing.location = at
    thing.rotation_euler = (Vector(target) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(thing)
    return thing


# --------------------------------------------------------------------- the scene

def build(options):
    scene = bpy.context.scene
    for thing in list(bpy.data.objects):
        bpy.data.objects.remove(thing)

    maps = {}
    for name in ("front", "back"):
        a = load(name)
        maps[name] = (0.7 * blur(a, 2.2) + 0.3 * blur(a, 6.0), None, blur(a, 13.0))
    outline = Outline()
    seal = bpy.data.objects.new("seal", None)
    scene.collection.objects.link(seal)

    amber = wax("beeswax", ("#8F4F1C", "#C98A3A"), "#1E0D04", rough=0.4)
    green = wax("beeswax with green", ("#8F4F1C", "#C98A3A"), "#1E0D04", ("#1A4F3A", "#2C7055"), "#052015", rough=0.33, gilt=True)

    crack = load("crack")
    cracks = dict(depth=blur(crack, 0.9), lip=np.clip(blur(crack, 5) - blur(crack, 0.9), 0, 1), time=load("crack-time"),
                  piece=np.rint(load("crack-piece") * 255 / 20).astype(np.int32))
    front, shape = face("front", maps["front"], outline, 11, options.detail, thumbs=[(2.5, 0.035), (3.55, 0.05), (0.35, 0.04), (5.1, 0.03)], cracks=cracks)
    front.data.materials.append(amber)
    front.parent = seal
    mirrored = lambda angle: outline(math.pi - angle)
    back = face("back", maps["back"], mirrored, 31, options.detail, thumbs=[(1.9, 0.04), (3.9, 0.045), (5.7, 0.035)])
    blank = face("blank", maps["back"], mirrored, 31, options.detail, blank=True, thumbs=[(1.9, 0.04), (3.9, 0.045), (5.7, 0.035)])
    for side in (back, blank):
        side.data.materials.append(green)
        side.rotation_euler = (0, math.pi, 0)
        side.parent = seal
    stamp = matrix_stamp(maps["back"], options.detail)
    sheet = charter()
    plane = backdrop()

    colours = [silk("green silk", "#2B6B4E"), silk("gold silk", "#C49A50"), silk("deep silk", "#174634")]
    hang = [(0.0, 5.2, 0.02), (0.02, 3.8, 0.0), (-0.015, 2.4, 0.0), (0.0, 1.5, 0.0), (0.0, 1.0, 0.0), (0.0, 0.8, 0.0)]
    tails = [[(-0.03, -0.8, 0.0), (-0.05, -1.0, 0.01), (-0.12, -1.5, 0.05), (-0.2, -2.3, 0.0), (-0.16, -3.4, 0.05)],
             [(0.04, -0.8, 0.0), (0.06, -1.0, -0.01), (0.12, -1.6, -0.05), (0.09, -2.5, 0.06), (0.22, -3.4, 0.0)]]
    for i, path in enumerate([hang, *tails]):
        for k, ply in enumerate(cord(f"cord{i}", path)):
            ply.data.materials.append(colours[k])
            ply.parent = seal

    # light rakes across the face from the upper left, so the relief throws shadows
    key = area("key", (-4.6, 3.4, 1.7), (0.1, 0, 0), 0.7, options.key, (1.0, 0.72, 0.45))
    glow = area("glow", (1.8, 2.6, -2.2), (0.2, 0, 0), 1.2, 420, (1.0, 0.60, 0.28))
    fill = area("fill", (5.0, -1.6, 5.0), (0, 0, 0), 3.0, 26, (1.0, 0.86, 0.72))
    card = area("card", (6.0, 1.2, 1.2), (1.2, 0, 0.8), 3.4, 190, (1.0, 0.80, 0.56))  # something for the brass to reflect

    world = scene.world or bpy.data.worlds.new("world")
    scene.world = world
    world.use_nodes = True
    ground = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    ground.inputs["Color"].default_value = (0.010, 0.017, 0.014, 1)
    ground.inputs["Strength"].default_value = 0.6

    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.data.lens = 85
    camera.data.dof.use_dof = True
    camera.data.dof.aperture_fstop = 0.11
    return scene, dict(seal=seal, camera=camera, front=front, shape=shape, back=back, blank=blank, stamp=stamp, key=key, glow=glow, fill=fill, card=card, plane=plane)


# --------------------------------------------------------------------- the story

FRAMES = 190


def track(frame, *points):
    """Eased interpolation between (frame, value) points."""
    if frame <= points[0][0]:
        return np.array(points[0][1], float)
    for (f0, a), (f1, b) in zip(points, points[1:]):
        if frame <= f1:
            t = (frame - f0) / (f1 - f0)
            t = t * t * (3 - 2 * t)
            return np.array(a, float) * (1 - t) + np.array(b, float) * t
    return np.array(points[-1][1], float)


PRESS, LIFT = 128, 134


def pose(frame, cast):
    seal, stamp, camera = cast["seal"], cast["stamp"], cast["camera"]
    yaw = track(frame, (0, -20), (34, -9), (80, -5), (112, -132), (PRESS - 3, -134), (PRESS + 2, -138), (LIFT + 3, -134), (160, -176), (189, -180))
    pitch = track(frame, (0, -4), (80, -1), (112, -2), (189, 0))
    seal.rotation_euler = (math.radians(float(pitch)), math.radians(float(yaw)), 0)

    progress = float(np.clip((frame - 38) / 36, 0, 1))
    if progress != cast.get("progress"):
        break_front(cast["front"], cast["shape"], progress)
        cast["progress"] = progress

    stamped = frame >= PRESS
    cast["back"].hide_render = not stamped
    cast["blank"].hide_render = stamped
    away = float(track(frame, (100, 3.6), (PRESS, 0.0), (LIFT, 0.0), (154, 4.2)))
    out = Matrix.Rotation(math.radians(float(yaw)), 4, "Y") @ Matrix.Rotation(math.radians(float(pitch)), 4, "X")
    normal = out.to_3x3() @ Vector((0, 0, -1))
    lean = Vector((0.9, 0.10, 0)) * smooth(0.15, 3.0, np.float64(away))
    stamp.matrix_world = Matrix.Translation(normal * (FLOOR + 0.004 + away) + lean * float(away) * 0.55) @ out @ Matrix.Rotation(math.pi, 4, "Y")
    for part in stamp.children:
        part.hide_render = frame < 100 or frame > 154
    cast["card"].hide_render = frame < 92 or frame > 162

    at = track(frame, (0, (-0.90, -0.03, 9.9)), (34, (-0.80, -0.02, 9.4)), (74, (-0.70, -0.06, 8.2)), (110, (-0.72, 0.0, 9.9)), (160, (-0.88, 0.0, 9.3)), (189, (-1.2, 1.02, 15.6)))
    to = np.array([at[0], at[1], 0.0])
    nearer = float(track(frame, (112, 0.1), (122, 0.42), (136, 0.42), (148, 0.1)))
    look(camera, at, to, float(at[2]) - nearer)
    cast["plane"].location = (float(at[0]) * 1.0, float(at[1]), -9)
    grow = (float(at[2]) + 9) / 19.4 * 1.06
    cast["plane"].scale = (8.75 * grow, 8.75 * grow * 9 / 16, 1)

    aim(cast["key"], track(frame, (0, (-4.6, 3.4, 1.7)), (80, (-4.2, 3.8, 1.9)), (112, (0.6, 4.4, 2.6)), (138, (-0.6, 4.4, 2.5)), (160, (-4.2, 3.9, 2.9)), (189, (-7.6, 6.4, 5.2))))
    cast["key"].data.energy = float(track(frame, (0, 520), (80, 520), (112, 400), (138, 430), (160, 560), (189, 1150)))
    cast["glow"].data.energy = float(track(frame, (0, 420), (84, 420), (108, 130), (142, 130), (160, 380), (189, 110)))
    aim(cast["glow"], track(frame, (0, (1.8, 2.6, -2.2)), (160, (1.8, 2.6, -2.2)), (189, (2.6, 0.3, -2.4))))
    cast["fill"].data.energy = float(track(frame, (0, 26), (128, 40), (156, 210), (172, 210), (189, 170)))


def aim(light, at):
    light.location = at
    light.rotation_euler = (Vector((0.1, 0, 0)) - Vector(at)).to_track_quat("-Z", "Y").to_euler()


def look(camera, at, target, focus=None):
    camera.location = at
    camera.rotation_euler = (Vector(target) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    camera.data.dof.focus_distance = focus or (Vector(target) - Vector(at)).length


def engine(scene, options):
    scene.render.engine = "CYCLES"
    preferences = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA"):
        try:
            preferences.compute_device_type = kind
            preferences.get_devices()
            for device in preferences.devices:
                device.use = device.type == kind
            scene.cycles.device = "GPU"
            break
        except TypeError:
            continue
    scene.cycles.samples = options.samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.02
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPTIX" if preferences.compute_device_type == "OPTIX" else "OPENIMAGEDENOISE"
    scene.cycles.max_bounces = 8
    scene.render.use_persistent_data = True
    scene.render.resolution_x, scene.render.resolution_y = 1920, 1080
    scene.render.resolution_percentage = options.scale
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = options.look
    scene.render.image_settings.file_format = "PNG"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--frames", default="0", help="numbers and ranges: 0,40-60,90")
    parser.add_argument("--out", default="build/frames")
    parser.add_argument("--again", action="store_true")
    parser.add_argument("--samples", type=int, default=64)
    parser.add_argument("--scale", type=int, default=50)
    parser.add_argument("--detail", type=float, default=1.0)
    parser.add_argument("--key", type=float, default=520)
    parser.add_argument("--look", default="AgX - High Contrast")
    options = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    scene, cast = build(options)
    engine(scene, options)
    frames = []
    for part in options.frames.split(","):
        a, _, b = part.partition("-")
        frames += range(int(a), int(b or a) + 1)
    os.makedirs(os.path.join(HERE, options.out), exist_ok=True)
    for frame in frames:
        path = os.path.join(HERE, options.out, f"{frame:03d}.png")
        if os.path.exists(path) and not options.again:
            continue
        pose(frame, cast)
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        print(f"frame {frame} done", flush=True)


if __name__ == "__main__":
    main()
