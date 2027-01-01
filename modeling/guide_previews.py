"""Run with the project's Blender MCP Python to render both sets of in-game props."""
import json
from math import radians
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
WIDTH, HEIGHT = 320, 240
# Turn and elevation in degrees. Both eras use the same pose and magnification.
ANGLES = {
    'chalk': (-19, 27), 'spray': (-14, 14), 'lamp': (15, 9), 'fridge': (-19, 12),
    'radio': (-16, 14), 'notebook': (-16, 57), 'board': (13, 10), 'clock': (13, 11),
    'chair': (-27, 19), 'cabinet': (-20, 13), 'mobile': (-15, 11), 'phone': (16, 21),
}
ERAS = ('', 'past')


def build():
    # The restricted MCP adapter executes only its sibling build.py. Run a copy
    # in a disposable workspace so neither Blender project is opened or saved.
    with tempfile.TemporaryDirectory(prefix='.staging-guide-', dir=HERE) as temp:
        stage = Path(temp)
        for script in ('mcp_build.py', 'headless_addon.py'):
            shutil.copyfile(HERE / script, stage / script)
        shutil.copyfile(__file__, stage / 'build.py')
        (stage / 'source').write_text(str(HERE))
        subprocess.run([sys.executable, '-B', str(stage / 'mcp_build.py')], cwd=stage,
                       env={**os.environ, 'TMPDIR': temp, 'OMP_NUM_THREADS': '2'}, check=True)
        for era in ERAS:
            dest = HERE.parent / 'public/guide-items' / era
            dest.mkdir(parents=True, exist_ok=True)
            for kind in ANGLES:
                name = kind + '.png'
                (stage / 'images' / era / name).replace(dest / name)


def triples(values):
    return zip(*[iter(values)] * 3, strict=True)


def prop(path):
    """Reassemble exactly the indexed WebGL triangles, including split normals."""
    import bpy
    from geometry import surface

    data = json.loads(path.read_text())
    mesh = bpy.data.meshes.new(path.stem)
    vertices = [(x, -z, y) for x, y, z in triples(data['positions'])]
    faces = list(triples(data['indices']))
    mesh.from_pydata(vertices, [], faces, shade_flat=False)
    mesh.normals_split_custom_set_from_vertices([(x, -z, y) for x, y, z in triples(data['normals'])])
    # Exported faces have a single colour and do not share vertices across materials.
    colors = [bytes(round(c * 255) for c in rgb).hex() for rgb in triples(data['colors'])]
    slots = {color: i for i, color in enumerate(dict.fromkeys(colors))}
    for color in slots:
        mat = surface(color)
        shader = mat.node_tree.nodes['Principled BSDF']
        if color in ('d6a150', 'ffcf69', 'b96937', 'b48b50', '898983', 'c3bfac'):
            shader.inputs['Metallic'].default_value = .56
            shader.inputs['Roughness'].default_value = .32
        elif color == '5efbd7':
            shader.inputs['Emission Color'].default_value = mat.diffuse_color
            shader.inputs['Emission Strength'].default_value = 1
        elif color in ('fffef8', 'faf5dc', 'eeeade', 'fffdf7', 'fffffa', 'f5f1e2'):
            # The chalk tips are coplanar with each stick's top. Keep the white
            # finish visible without letting it cast a shadow onto itself.
            rays = mat.node_tree.nodes.new('ShaderNodeLightPath')
            mat.node_tree.links.new(rays.outputs['Is Camera Ray'], shader.inputs['Alpha'])
        mesh.materials.append(mat)
    mesh.polygons.foreach_set('material_index', [slots[colors[a]] for a, _, _ in faces])
    mesh.update()
    obj = bpy.data.objects.new(path.stem, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.hide_render = True
    return obj


def render():
    import bpy
    from mathutils import Vector
    source = Path((HERE / 'source').read_text())
    sys.path.insert(0, str(source))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.render.threads_mode, scene.render.threads = 'FIXED', 2
    scene.cycles.samples, scene.cycles.max_bounces = 16, 3
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = WIDTH, HEIGHT
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    image = scene.render.image_settings
    image.file_format, image.color_mode, image.color_depth, image.compression = 'PNG', 'RGBA', '8', 65
    scene.world = bpy.data.worlds.new('Skylight')
    scene.world.color = (.23, .25, .27)
    for name, pos, power, color in (
        ('Key', (-3, -5, 7), 770, (1, .92, .81)),
        ('Fill', (5, -3, 4), 450, (.8, .9, 1)),
        ('Edge', (2, 4, 6), 820, (1, .88, .7)),
    ):
        light = bpy.data.lights.new(name, 'AREA')
        light.energy, light.size, light.color = power, 4, color
        obj = bpy.data.objects.new(name, light)
        scene.collection.objects.link(obj)
        obj.location = pos
        obj.rotation_euler = (-Vector(pos)).to_track_quat('-Z', 'Y').to_euler()
    camera = bpy.data.cameras.new('Guide')
    camera.type, camera.ortho_scale = 'ORTHO', 2.8
    scene.camera = bpy.data.objects.new('Guide', camera)
    scene.collection.objects.link(scene.camera)
    for kind, (turn, elevation) in ANGLES.items():
        scene.camera.rotation_euler = (radians(90 - elevation), 0, 0)
        rotation = scene.camera.rotation_euler.to_matrix()
        scene.camera.location = rotation @ Vector((0, 0, 7))
        pair = []
        extent = 0
        for era in ERAS:
            obj = prop(source.parent / 'public/models' / era / (kind + '.json'))
            obj.rotation_euler.z = radians(turn)
            # Fit the projected silhouettes, avoiding empty bounding-box corners.
            project = rotation.transposed() @ obj.rotation_euler.to_matrix()
            points = [project @ v.co for v in obj.data.vertices]
            low, high = [Vector([fn(axis) for axis in zip(*points)]) for fn in (min, max)]
            extent = max(extent, high.x - low.x, (high.y - low.y) * WIDTH / HEIGHT)
            pair.append((era, obj, rotation @ ((high + low) / 2)))
        scale = camera.ortho_scale * .86 / extent
        for era, obj, center in pair:
            obj.scale = (scale,) * 3
            obj.location = -center * scale
            obj.hide_render = False
            scene.render.filepath = str(HERE / 'images' / era / (kind + '.png'))
            bpy.ops.render.render(write_still=True)
            obj.hide_render = True
    print('AFTERROOM_MODELS_READY', bpy.app.version_string)


if __name__ == '__main__':
    if Path(__file__).name == 'build.py':
        render()
    else:
        build()
