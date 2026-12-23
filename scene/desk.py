"""What the inner pages are made of: the desk, a sheet of vellum, the seals and the press.

blender -b --factory-startup -P desk.py -- --make desk,sheet,seals,press --scale 50
"""
import argparse
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import seal as S  # noqa: E402

TILT = math.radians(20)  # how far the loose seals are seen from straight above


def clear(options):
    for thing in list(bpy.data.objects):
        bpy.data.objects.remove(thing)
    scene = bpy.context.scene
    world = scene.world or bpy.data.worlds.new("world")
    scene.world = world
    world.use_nodes = True
    ground = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    ground.inputs["Color"].default_value = (0.30, 0.27, 0.22, 1)
    ground.inputs["Strength"].default_value = 0.10
    options.look = "AgX - Medium High Contrast"
    S.engine(scene, options)
    return scene


def eye(scene, to, width, height, across, tilt=0.0, lens=120):
    """A camera above `to` whose picture is `across` units wide there. `tilt` leans it towards the reader."""
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.data.lens = lens
    camera.data.sensor_fit = "HORIZONTAL"
    away = across * lens / camera.data.sensor_width
    camera.location = Vector(to) + Vector((0, -math.sin(tilt), math.cos(tilt))) * away
    camera.rotation_euler = (tilt, 0, 0)
    camera.data.clip_end = away * 3
    scene.render.resolution_x, scene.render.resolution_y = width, height
    return camera


def catcher(size=30):
    bpy.ops.mesh.primitive_plane_add(size=size)
    plane = bpy.context.object
    plane.is_shadow_catcher = True
    material = bpy.data.materials.new("vellum below")
    S.nodes_of(material)[1].inputs["Base Color"].default_value = S.srgb("#CDB98F")
    plane.data.materials.append(material)
    return plane


def render(scene, name, transparent):
    scene.render.film_transparent = transparent
    scene.render.image_settings.color_mode = "RGBA" if transparent else "RGB"
    scene.render.filepath = os.path.join(HERE, "build", "desk", name + ".png")
    bpy.ops.render.render(write_still=True)
    print("made", name, flush=True)


def candle(scale=1.0, power=1.0):
    S.area("key", (-6.5 * scale, 6.0 * scale, 6.0 * scale), (0, 0, 0), 1.1 * scale, 1500 * power * scale ** 2, (1.0, 0.80, 0.58))
    S.area("fill", (6.5 * scale, -3.0 * scale, 8.0 * scale), (0, 0, 0), 6.0 * scale, 210 * power * scale ** 2, (0.92, 0.94, 0.90))


# --------------------------------------------------------------------- the desk

def leather():
    material = bpy.data.materials.new("green leather")
    tree, bsdf = S.nodes_of(material)
    place = tree.nodes.new("ShaderNodeTexCoord").outputs["Object"]
    cells = S.add(tree, "ShaderNodeTexVoronoi", {"Vector": place, "Scale": 24.0, "Randomness": 0.95}, feature="DISTANCE_TO_EDGE").outputs["Distance"]
    small = S.add(tree, "ShaderNodeTexVoronoi", {"Vector": place, "Scale": 57.0}, feature="DISTANCE_TO_EDGE").outputs["Distance"]
    pebble = S.add(tree, "ShaderNodeMath", {0: cells, 1: small}, operation="ADD").outputs[0]
    pebble = S.add(tree, "ShaderNodeMapRange", {"Value": pebble, "From Max": 0.42}, interpolation_type="SMOOTHSTEP").outputs["Result"]
    cloud = S.texture(tree, 0.42, Detail=9.0, Roughness=0.62)
    rub = S.add(tree, "ShaderNodeMapRange", {"Value": cloud, "From Min": 0.40, "From Max": 0.72}).outputs["Result"]
    base = S.mix(tree, rub, S.srgb("#0C2F23"), S.srgb("#184A37"))
    base = S.mix(tree, pebble, S.srgb("#071C14"), base)
    tree.links.new(base, bsdf.inputs["Base Color"])
    shine = S.add(tree, "ShaderNodeMapRange", {"Value": cloud, "From Min": 0.35, "From Max": 0.7, "To Min": 0.60, "To Max": 0.46})
    tree.links.new(shine.outputs["Result"], bsdf.inputs["Roughness"])
    bump = S.add(tree, "ShaderNodeBump", {"Height": pebble, "Strength": 0.30, "Distance": 0.016})
    tree.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return material


def gilt():
    material = bpy.data.materials.new("gilt line")
    tree, bsdf = S.nodes_of(material)
    worn = S.texture(tree, 6.0, Detail=9.0, Roughness=0.75)
    bsdf.inputs["Base Color"].default_value = S.srgb("#D9A94F")
    bsdf.inputs["Metallic"].default_value = 1
    bsdf.inputs["Roughness"].default_value = 0.34
    kept = S.add(tree, "ShaderNodeMapRange", {"Value": worn, "From Min": 0.36, "From Max": 0.46}).outputs["Result"]
    tree.links.new(kept, bsdf.inputs["Alpha"])
    return material


def frame_line(half_w, half_h, inset, width, material):
    x, y = half_w - inset, half_h - inset
    for cx, cy, w, h in [(0, y, 2 * x + width, width), (0, -y, 2 * x + width, width), (x, 0, width, 2 * y), (-x, 0, width, 2 * y)]:
        bpy.ops.mesh.primitive_plane_add(size=1, location=(cx, cy, 0.004))
        line = bpy.context.object
        line.scale = (w, h, 1)
        line.data.materials.append(material)


def flower(x, y, size, material):
    """A small tooled quatrefoil."""
    for k in range(4):
        a = k * math.pi / 2 + math.pi / 4
        bpy.ops.mesh.primitive_circle_add(vertices=48, radius=size, fill_type="NGON", location=(x + size * 1.15 * math.cos(a), y + size * 1.15 * math.sin(a), 0.005))
        bpy.context.object.data.materials.append(material)


def make_desk(options):
    scene = clear(options)
    bpy.ops.mesh.primitive_plane_add(size=40)
    bpy.context.object.data.materials.append(leather())
    gold = gilt()
    frame_line(8.0, 4.5, 0.13, 0.030, gold)
    frame_line(8.0, 4.5, 0.21, 0.011, gold)
    for sx in (-1, 1):
        for sy in (-1, 1):
            flower(sx * 7.60, sy * 4.10, 0.046, gold)

    wood = S.wax("wax stick", ("#113B2B", "#1F5A43"), "#05140D", rough=0.36, glow=(0.3, 1.0, 0.6))
    for (x, y, turn, length, w) in [(6.35, -1.95, 21, 2.3, 0.16), (6.75, -2.35, 29, 1.9, 0.16)]:
        bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, w * 0.85), rotation=(0, 0, math.radians(turn)))
        stick = bpy.context.object
        stick.scale = (length, w * 1.7, w * 1.7)
        bpy.ops.object.transform_apply(scale=True)
        bevel = stick.modifiers.new("round", "BEVEL")
        bevel.width, bevel.segments = 0.05, 5
        for polygon in stick.data.polygons:
            polygon.use_smooth = True
        stick.data.attributes.new("hollow", "FLOAT", "POINT")
        stick.data.materials.append(wood)

    turns = np.linspace(0, 2 * math.pi * 3.1, 80)
    coil = [(4.55 + (0.62 + 0.035 * t / 6) * math.cos(t) * 1.15, -3.0 + (0.62 + 0.03 * t / 6) * math.sin(t), 0.06 + 0.055 * (t / (2 * math.pi)) + 0.02 * math.sin(3 * t)) for t in turns]
    tail = [(5.6, -3.35, 0.09), (6.5, -3.8, 0.06), (7.2, -3.6, 0.06), (8.6, -4.1, 0.06)]
    colours = [S.silk("green silk", "#2B6B4E"), S.silk("gold silk", "#C49A50"), S.silk("deep silk", "#174634")]
    for k, ply in enumerate(S.cord("coil", coil + tail)):
        ply.data.materials.append(colours[k])

    S.area("key", (-7.5, 6.5, 7.5), (0.5, 0.2, 0), 1.0, 3600, (1.0, 0.80, 0.56))
    S.area("fill", (9.0, 1.0, 7.0), (5.0, -1.0, 0), 4.0, 420, (1.0, 0.88, 0.72))
    eye(scene, (0, 0, 0), 2560, 1440, 16.0)
    render(scene, "desk", False)


# --------------------------------------------------------------------- the sheet

def make_sheet(options):
    for name, half_h in (("short", 2.9), ("middle", 5.2), ("long", 9.0)):
        sheet_of(options, name, half_h)


def sheet_of(options, name, half_h):
    scene = clear(options)
    material = bpy.data.materials.new("vellum")
    tree, bsdf = S.nodes_of(material)
    cloud = S.texture(tree, 0.55, Detail=9.0, Roughness=0.60)
    flecks = S.texture(tree, 9.0, Detail=9.0, Roughness=0.7)
    pores = S.texture(tree, 34.0, Detail=5.0)
    skin = S.mix(tree, S.add(tree, "ShaderNodeMapRange", {"Value": cloud, "From Min": 0.30, "From Max": 0.74}).outputs["Result"], S.srgb("#EDDCB2"), S.srgb("#D6BF8C"))
    skin = S.mix(tree, S.add(tree, "ShaderNodeMapRange", {"Value": flecks, "From Min": 0.62, "From Max": 0.84, "To Max": 0.30}).outputs["Result"], skin, S.srgb("#B99C69"))
    skin = S.mix(tree, S.attribute(tree, "rim"), skin, S.srgb("#A8916A"))
    tree.links.new(skin, bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.58
    bsdf.inputs["Subsurface Weight"].default_value = 0.2
    bsdf.inputs["Subsurface Radius"].default_value = (1.0, 0.6, 0.3)
    bsdf.inputs["Subsurface Scale"].default_value = 0.012
    bump = S.add(tree, "ShaderNodeBump", {"Height": pores, "Strength": 0.13, "Distance": 0.01})
    tree.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    half_w = 4.6
    columns, rows = 1100, int(240 * half_h)
    wave, crease = S.noise(171, 120), S.noise(172, 26)
    x, y = np.meshgrid(np.linspace(-half_w, half_w, columns), np.linspace(-half_h, half_h, rows))
    dx, dy = half_w - np.abs(x), half_h - np.abs(y)
    edge = -np.log(np.exp(-dx / 0.12) + np.exp(-dy / 0.12)) * 0.12  # rounded at the corners, so no crease runs into them
    torn = lambda t, seed: 0.045 * S.sample(wave, t / 10, np.full_like(t, seed)) + 0.016 * S.sample(crease, t / 10, np.full_like(t, seed))
    x2 = x + np.sign(x) * torn(y, np.where(x > 0, 0.31, -0.42)) * np.exp(-(dx / 0.22) ** 2)
    y2 = y + np.sign(y) * torn(x, np.where(y > 0, 0.77, -0.71)) * np.exp(-(dy / 0.22) ** 2)
    lift = 0.05 * (np.exp(-(dx / 0.5) ** 2) + np.exp(-(dy / 0.5) ** 2)) * (0.8 + 0.7 * S.sample(wave, x / 10, y / 10))
    z = lift + 0.016 * S.sample(crease, x / 10, y / 10) + 0.03 * S.sample(wave, y / 10, x / 10)
    z += 0.035 - z.min()
    rim = np.clip(np.exp(-np.maximum(edge, 0) / 0.03) * 0.8 + 0.22 * np.exp(-np.maximum(edge, 0) / 0.22), 0, 1)
    sheet = S.mesh_from("sheet", np.stack([x2, y2, z], -1).reshape(-1, 3), S.grid_quads(rows, columns, wrap=False), [("rim", rim)])
    sheet.data.materials.append(material)
    thick = sheet.modifiers.new("thick", "SOLIDIFY")
    thick.thickness = 0.03
    floor = catcher(60)
    floor.data.materials[0] = leather()
    S.area("key", (-7.0, 8.0, 13.0), (0, 0, 0), 1.6, 7200, (1.0, 0.84, 0.62))
    S.area("fill", (9.0, -4.0, 12.0), (0, 0, 0), 8.0, 700, (0.95, 0.95, 0.90))
    eye(scene, (0, 0, 0), 1680, round((2 * half_h + 1) * 1680 / 10.2), 10.2, lens=160)
    render(scene, "sheet-" + name, True)


# --------------------------------------------------------------------- the seals and the press

def relief(name):
    a = S.load(name)
    return (0.7 * S.blur(a, 2.2) + 0.3 * S.blur(a, 6.0), None, S.blur(a, 13.0))


def lying_seals(options):
    outline = S.Outline()
    amber = S.wax("beeswax", ("#8F4F1C", "#C98A3A"), "#1E0D04", rough=0.4)
    green = S.wax("green wax", ("#123F2D", "#24664C"), "#04170E", rough=0.34, glow=(0.35, 1.0, 0.6), gilt=True)
    thumbs = [(1.9, 0.04), (3.9, 0.045), (5.7, 0.035)]
    front = S.face("front", relief("front"), outline, 11, options.detail, thumbs=[(2.5, 0.035), (3.55, 0.05), (0.35, 0.04), (5.1, 0.03)])
    back = S.face("back", relief("back"), outline, 31, options.detail, thumbs=thumbs)
    blank = S.face("blank", relief("back"), outline, 31, options.detail, blank=True, thumbs=thumbs)
    front.data.materials.append(amber)
    back.data.materials.append(green)
    blank.data.materials.append(green)
    return dict(amber=front, green=back, blank=blank)


def make_seals(options):
    scene = clear(options)
    seals = lying_seals(options)
    catcher()
    candle(power=1.0)
    eye(scene, (0.05, -0.02, 0.05), 560, 560, 2.5, TILT)
    for name in seals:
        for other, thing in seals.items():
            thing.hide_render = other != name
        render(scene, "seal-" + name, True)


PRESSED, STEPS = 16, 36  # the frame on which the matrix is down, and the number of frames


def make_press(options):
    """The matrix leaves its place, goes down on the wax, waits there, and goes back."""
    scene = clear(options)
    seals = lying_seals(options)
    seals["amber"].hide_render = True
    stamp = S.matrix_stamp(relief("back"), options.detail)
    catcher()
    candle(power=1.0)
    S.area("card", (4.5, -4.5, 3.0), (1.4, 0, 0.6), 3.0, 170, (1.0, 0.84, 0.64))
    eye(scene, (1.15, 0.20, 0.05), 1200, 940, 5.2, math.radians(37))
    rest, over = Vector((2.28, -0.05, 0.0)), Vector((0, 0, S.FLOOR + 0.004))
    steps = [int(f) for f in options.steps.split(",")] if options.steps else range(STEPS)
    for step in steps:
        if step <= PRESSED:
            t = step / PRESSED
        else:
            t = 1 - (step - PRESSED) / (STEPS - 1 - PRESSED)
        across = float(S.smooth(0.08, 0.80, np.float64(t)))
        high = 0.62 * math.sin(math.pi * min(1.0, t)) ** 1.2 if t < 1 else 0.0
        at = rest.lerp(over, across)
        at.z += high
        lean = Matrix.Rotation(math.radians(7 * math.sin(math.pi * across) * (1 if step <= PRESSED else -1)), 4, "Y")
        stamp.matrix_world = Matrix.Translation(at) @ lean @ Matrix.Rotation(math.radians(-18 * (1 - across)), 4, "Z")
        seals["blank"].hide_render = step >= PRESSED
        seals["green"].hide_render = step < PRESSED
        render(scene, f"press-{step:02d}", True)


parser = argparse.ArgumentParser()
parser.add_argument("--make", default="desk,sheet,seals,press")
parser.add_argument("--steps", default="")
parser.add_argument("--samples", type=int, default=96)
parser.add_argument("--scale", type=int, default=100)
parser.add_argument("--detail", type=float, default=0.8)
options = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
os.makedirs(os.path.join(HERE, "build", "desk"), exist_ok=True)
for name in options.make.split(","):
    {"desk": make_desk, "sheet": make_sheet, "seals": make_seals, "press": make_press}[name](options)
