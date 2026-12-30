"""Run with the Blender MCP Python environment to rebuild only pointHand.json."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


HERE = Path(__file__).resolve().parent

if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='.staging-hand-', dir=HERE) as work:
        stage = Path(work)
        for script in ('mcp_build.py', 'headless_addon.py', 'geometry.py', 'grips.py'):
            shutil.copyfile(HERE / script, stage / script)
        # The restricted MCP adapter accepts only the build.py in its own folder.
        (stage / 'build.py').write_text("""import bpy, sys
from pathlib import Path
folder = Path(__file__).resolve().parent
sys.path.insert(0, str(folder))
import geometry, grips
bpy.ops.wm.read_factory_settings(use_empty=True)
arm = geometry.Model('pointHand')
grips.point(arm)
geometry.export(arm.finish(), folder)
print('AFTERROOM_MODELS_READY', bpy.app.version_string)
""")
        subprocess.run([sys.executable, '-B', str(stage / 'mcp_build.py')], cwd=stage, check=True)
        (stage / 'pointHand.json').replace(HERE.parent / 'public/models/pointHand.json')
