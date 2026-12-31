"""Run the standalone historical prop build through the restricted Blender MCP adapter."""
from argparse import ArgumentParser
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent


def build():
    # The restricted adapter only runs a local build.py. Use an isolated
    # copy so the main Blender project and runtime meshes are never modified.
    parser = ArgumentParser()
    parser.add_argument('--compare', type=Path, help='also render present / past comparison sheets here')
    parser.add_argument('--stage', type=Path, help='write the blend and meshes to an isolated preview directory')
    args = parser.parse_args()
    if args.stage and args.stage.resolve() == (HERE.parent / 'public/models').resolve():
        parser.error('Cannot stage over the current models')
    with tempfile.TemporaryDirectory(prefix='.staging-past-', dir=HERE) as temp:
        stage = Path(temp)
        for script in ('mcp_build.py', 'headless_addon.py'):
            shutil.copyfile(HERE / script, stage / script)
        shutil.copyfile(__file__, stage / 'build.py')
        (stage / 'source').write_text(str(HERE))
        if args.compare:
            (stage / 'compare').write_text(str(args.compare.resolve()))
        subprocess.run([sys.executable, '-B', str(stage / 'mcp_build.py')], cwd=stage, check=True)
        destination = args.stage or HERE.parent / 'public/models/past'
        destination.mkdir(parents=True, exist_ok=True)
        for file in (stage / 'meshes').glob('*.json'):
            file.replace(destination / file.name)
        blend = stage / 'Afterroom-past.blend'
        blend.replace((args.stage or HERE) / blend.name)


def studio():
    import math
    import bpy
    from mathutils import Vector
    sys.path.insert(0, (HERE / 'source').read_text())
    import geometry
    import past

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.name = 'Afterroom · Brass and enamel'
    models = {obj.name: obj for obj in past.variants()}
    for obj in models.values():
        geometry.export(obj, HERE / 'meshes')
    for key in (past.BRASS, past.GOLD, past.COPPER):
        shader = bpy.data.materials[key].node_tree.nodes['Principled BSDF']
        shader.inputs['Metallic'].default_value = .56
        shader.inputs['Roughness'].default_value = .32
    glass = bpy.data.materials['5efbd7'].node_tree.nodes['Principled BSDF']
    glass.inputs['Emission Color'].default_value = glass.inputs['Base Color'].default_value
    glass.inputs['Emission Strength'].default_value = 1.1

    # Presentation transforms belong to Blender only. Web meshes stay in local coordinates.
    groups = [
        ('board', 'fridge', 'lamp', 'chair', 'cabinet', 'cabinetOpen', 'phone'),
        ('spray', 'sprayEmpty', 'notebook', 'clock', 'radio', 'mobile', 'chalk'),
    ]
    for row, xs in zip(groups, [(-2.86,-1.3,-.39,.39,1.3,2.38,3.4),(-2.19,-1.88,-1.44,-.89,-.25,.27,.65)]):
        for i, (name, x) in enumerate(zip(row, xs)):
            obj = models[name]
            obj.location = (x, .26 if row is groups[0] else -.63, 0)
            obj.rotation_euler.z = math.radians(12 if i % 2 else -15)

    scene.world = bpy.data.worlds.new('Skylight')
    scene.world.color = (.25,.27,.29)
    def place(name, data, position, target=(0,0,.72)):
        obj = bpy.data.objects.new(name, data)
        scene.collection.objects.link(obj)
        obj.location = position
        obj.rotation_euler = (Vector(target) - Vector(position)).to_track_quat('-Z','Y').to_euler()
        return obj

    for name, pos, power, color in (
        ('Key',(-3,-5,7),770,(1,.92,.81)), ('Fill',(5,-3,4),450,(.8,.9,1)), ('Edge',(2,4,6),820,(1,.88,.7))
    ):
        light = bpy.data.lights.new(name,'AREA')
        light.energy, light.size, light.color = power, 4, color
        place(name, light, pos)
    floor = bpy.data.meshes.new('Floor')
    floor.from_pydata([(-20,-20,0),(20,-20,0),(20,20,0),(-20,20,0)],[],[(0,1,2,3)])
    floor.materials.append(geometry.surface('655f55'))
    scene.collection.objects.link(bpy.data.objects.new('Floor',floor))
    camera = bpy.data.cameras.new('Props')
    camera.type, camera.ortho_scale = 'ORTHO', 8.55
    scene.camera = place('Camera',camera,(0,-11,5.8))
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 6
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1840, 780
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = '//past.png'
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(HERE / 'Afterroom-past.blend'), compress=True, relative_remap=False)
    if not (HERE / 'compare').exists():
        return
    output = Path((HERE / 'compare').read_text())
    output.mkdir(parents=True, exist_ok=True)
    def render(name):
        scene.render.filepath = str(output / (name+'.png'))
        bpy.ops.render.render(write_still=True)
    render('past')
    import objects
    today = {name: (objects.cabinet(True) if name == 'cabinetOpen' else
                    objects.spray_empty() if name == 'sprayEmpty' else getattr(objects,name)())
             for name in models}
    scene.render.resolution_x, scene.render.resolution_y = 2016, 680
    camera.ortho_scale = 11.55
    for label, names, elevation in [('furniture',groups[0],7.8),('small',groups[1],7.8),('top',groups[1],29)]:
        scene.camera.location = (0,-12,elevation)
        scene.camera.rotation_euler = (Vector((0,0,.48))-scene.camera.location).to_track_quat('-Z','Y').to_euler()
        for batch, depth in ((today,1), (models,-1)):
            for name, obj in batch.items():
                obj.hide_render = name not in names
                if obj.hide_render:
                    continue
                obj.scale = (1,1,1)
                bpy.context.view_layer.update()
                size = 1.26/max(obj.dimensions)
                obj.scale = (size,size,size)
                obj.location = ((names.index(name)-3)*1.62, depth*(1.61 if elevation < 10 else .94), 0)
                obj.rotation_euler.z = math.radians(-14 if elevation < 10 else 8)
        render(label)


if __name__ == '__main__':
    if Path(__file__).name == 'build.py':
        studio()
        import bpy
        print('AFTERROOM_MODELS_READY', bpy.app.version_string)
    else:
        build()
