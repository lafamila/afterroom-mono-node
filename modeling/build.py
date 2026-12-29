"""Run with the Blender MCP entry point in mcp_build.py."""
import math
from pathlib import Path
import sys
import tempfile

import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE))

import geometry
import objects
import grips

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.name = 'Afterroom · Lost and found'
models = [make() for make in (
    objects.board, objects.fridge, objects.lamp, objects.player, objects.cabinet,
    objects.chair, objects.radio, objects.notebook, objects.clock, objects.spray,
    objects.phone, lambda: objects.cabinet(opened=True), objects.spray_empty, objects.chalk, objects.mobile,
)]

# These display transforms are not exported. Each mesh has a bottom-centred origin.
for model, x, depth, angle in zip(
        models,
        (-2.61, -1.017, -.142, .82, 1.839, 2.956, -.725, -.008, .463, -1.488, -2.105, 4.065, -1.211, .937, 1.321),
        (-.783, -.702, -.59, -.49, -.629, -.118, .67, .832, .701, .856, 1.055, -.307, .856, .775, .887),
        (8, 12, 0, -13, -18, -31, 12, -14, -16, -10, 13, -21, 8, -18, -9)):
    model.location = (x, -depth, 0)
    model.rotation_euler.z = math.radians(angle)

# Display the door hardware face up. Its animation origins are baked into the mesh.
for part, x, z, base in ((objects.lever(), 1.775, .921, .066),
                         (objects.push_bar(), 2.372, .921, .0325)):
    part.location = (x, -z, base)
    part.rotation_euler.x = -math.pi/2
    models.append(part)

# Each carry pose replaces the resting right forearm, and stays hidden in the studio.
models.extend(grips.variants())

# An editable contact-sheet stage for inspecting the shapes and proportions.
studio = bpy.data.collections.new('Studio')
scene.collection.children.link(studio)
scene.world = bpy.data.worlds.new('Studio sky')
scene.world.color = (.24, .28, .3)


def place(name, data, pos, target=(0, 0, .87)):
    obj = bpy.data.objects.new(name, data)
    studio.objects.link(obj)
    obj.location = pos
    obj.rotation_euler = (Vector(target) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()
    return obj


for key, pos, energy, size, color in (
        ('Key', (-3, -4, 5), 590, 4, (1, .9, .76)),
        ('Fill', (4, -2, 3), 360, 3, (.73, .89, 1)),
        ('Rim', (2, 3, 5), 760, 4, (1, .78, .56))):
    light = bpy.data.lights.new(key, 'AREA')
    light.energy, light.shape, light.size, light.color = energy, 'DISK', size, color
    place(key, light, pos)

camera = bpy.data.cameras.new('Inventory')
camera.type, camera.ortho_scale = 'ORTHO', 9.15
scene.camera = place('Inventory', camera, (.48, -11.1, 5.12), (.48, 0, .87))
floor = bpy.data.meshes.new('Floor')
floor.from_pydata([(-15, -15, 0), (15, -15, 0), (15, 15, 0), (-15, 15, 0)], [], [(0, 1, 2, 3)])
floor.materials.append(geometry.surface('5b625e'))
studio.objects.link(bpy.data.objects.new('Floor', floor))

scene.render.engine = 'CYCLES'
scene.cycles.samples = 8
scene.cycles.use_denoising = True
scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = 1830, 708, 100
scene.render.image_settings.file_format = 'PNG'
scene.render.filepath = '//studio.png'
bpy.context.preferences.filepaths.save_version = 0
scene.view_settings.view_transform = 'AgX'

dest = HERE.parent / 'public' / 'models'
dest.mkdir(exist_ok=True, parents=True)
with tempfile.TemporaryDirectory(dir=HERE, prefix='.staging-') as folder:
    stage = Path(folder)
    for model in models:
        geometry.export(model, stage)
    bpy.ops.wm.save_as_mainfile(filepath=str(stage / 'Afterroom.blend'), compress=True,
                                relative_remap=False)
    bpy.ops.render.render(write_still=True)
    for name in ('Afterroom.blend', 'studio.png'):
        (stage / name).replace(HERE / name)
    for model in models:
        name = model.name + '.json'
        (stage / name).replace(dest / name)
print('AFTERROOM_MODELS_READY', bpy.app.version_string)
