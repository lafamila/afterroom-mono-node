"""Build a Blender mesh from parts in game coordinates and export indexed triangles."""
import json
import math

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

TO_BLENDER = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))
TO_GAME = TO_BLENDER.transposed()
FRONT = (math.pi * .5, 0, 0)
ZERO = (0, 0, 0)


def rgb(color):
    return [int(color[i:i+2], 16) / 255 for i in (0, 2, 4)]


def surface(color):
    if color not in bpy.data.materials:
        mat = bpy.data.materials.new(color)
        linear = [v / 12.92 if v <= .04045 else ((v + .055) / 1.055)**2.4 for v in rgb(color)]
        mat.diffuse_color = (*linear, 1)
        mat.use_nodes = True
        shader = mat.node_tree.nodes['Principled BSDF']
        shader.inputs['Base Color'].default_value = (*linear, 1)
        shader.inputs['Roughness'].default_value = .48
    return bpy.data.materials[color]


class Model:
    def __init__(self, name):
        self.name = name
        self.points = []
        self.faces = []
        self.materials = []
        self.slots = []
        self.smooth = []
        self.zone = self.limb = self.rest_arm_start = None
        self.groups = {}

    def add(self, bm, color, pos, rotation, smooth=False):
        if color not in self.slots:
            self.slots.append(color)
        bm.normal_update()
        bm.verts.index_update()
        offset = len(self.points)
        for prefix, name in (('dye', self.zone), ('limb', self.limb)):
            if name:
                group = self.groups.setdefault(f'{prefix}.{name}', [])
                group.extend(range(offset, offset+len(bm.verts)))
        rot = Euler(rotation, 'XYZ').to_matrix()
        self.points.extend(tuple(TO_BLENDER @ (Vector(pos) + rot @ v.co)) for v in bm.verts)
        for f in bm.faces:
            self.faces.append(tuple(offset + v.index for v in f.verts))
            self.materials.append(self.slots.index(color))
            self.smooth.append(smooth is True or (smooth == 'sides' and abs(f.normal.y) < .999))
        bm.free()

    def box(self, color, x, y, z, w, h, d, bevel=0, rot=ZERO, steps=1):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        bmesh.ops.scale(bm, vec=Vector((w, h, d)), verts=list(bm.verts))
        if bevel:
            bm.normal_update()
            bmesh.ops.bevel(bm, geom=list(bm.edges), affect='EDGES', segments=steps, profile=.5,
                            offset=min(bevel, min(w, h, d) * .48), clamp_overlap=True)
        self.add(bm, color, (x, y, z), rot)

    def cyl(self, color, x, y, z, r, h, top=None, n=12, rot=ZERO):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=n,
                              radius1=r, radius2=r if top is None else top, depth=h,
                              matrix=Matrix.Rotation(-math.pi * .5, 4, 'X'))
        self.add(bm, color, (x, y, z), rot, 'sides')

    def disc(self, color, x, y, z, r, h, n=16):
        self.cyl(color, x, y, z, r, h, n=n, rot=FRONT)

    def rod(self, color, a, b, r, end=None, n=8):
        v = Vector(b) - Vector(a)
        rot = Vector((0, 1, 0)).rotation_difference(v.normalized()).to_euler()
        self.cyl(color, *((Vector(a) + Vector(b)) / 2), r, v.length, top=end, n=n, rot=rot)

    def ball(self, color, x, y, z, w, h, d, rot=ZERO, power=1, n=10):
        """Ellipsoid given full dimensions. Lower powers create padded, boxy forms."""
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=n, v_segments=max(6, n // 2), radius=1,
                                  matrix=Matrix.Rotation(-math.pi * .5, 4, 'X'))
        for v in bm.verts:
            v.co = Vector([math.copysign(abs(c) ** power, c) * size / 2
                           for c, size in zip(v.co, (w, h, d))])
        self.add(bm, color, (x, y, z), rot, True)

    def cable(self, color, points, radius, sides=6):
        """Sweep a continuous tube. Parallel transport keeps the cross-section untwisted."""
        bm = bmesh.new()
        path = list(map(Vector, points))
        previous = None
        for i, center in enumerate(path):
            tangent = (path[min(i+1, len(path)-1)] - path[max(i-1, 0)]).normalized()
            if previous is None:
                u = tangent.orthogonal().normalized()
            else:
                u = old_tangent.rotation_difference(tangent) @ u
            v = tangent.cross(u)
            ring = [bm.verts.new(center + radius*(math.cos(a)*u + math.sin(a)*v))
                    for a in (j * math.tau / sides for j in range(sides))]
            if previous is not None:
                for j in range(sides):
                    bm.faces.new([previous[j-1], previous[j], ring[j], ring[j-1]])
            else:
                bm.faces.new(ring[::-1])
            previous = ring
            old_tangent = tangent
        bm.faces.new(previous)
        self.add(bm, color, ZERO, ZERO, smooth=True)

    def finish(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.points, [], self.faces)
        for color in self.slots:
            mesh.materials.append(surface(color))
        mesh.polygons.foreach_set('material_index', self.materials)
        mesh.polygons.foreach_set('use_smooth', self.smooth)
        mesh.update()
        if mesh.validate():
            raise RuntimeError(f'Invalid geometry: {self.name}')
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        for name, members in self.groups.items():
            obj.vertex_groups.new(name=name).add(members, 1.0, 'REPLACE')
        if self.rest_arm_start is not None:
            obj['restArmStart'] = self.rest_arm_start
        obj.asset_mark()
        return obj


def rounded(values, precision):
    return tuple(int(v) if v.is_integer() else v for v in (round(c, precision) for c in values))


def export(obj, directory):
    # Split vertices only for hard edges and changes of paint color.
    mesh = obj.data
    mesh.calc_loop_triangles()
    colors = [rounded(rgb(m.name), 3) for m in mesh.materials]
    cache = {}
    data = {'positions': [], 'normals': [], 'colors': [], 'indices': []}
    if 'sockets' in obj:
        data['sockets'] = {name: rounded(point, 5) for name, point in obj['sockets'].items()}
    for triangle in mesh.loop_triangles:
        color = colors[triangle.material_index]
        for i, loop in zip(triangle.vertices, triangle.loops):
            normal = rounded(TO_GAME @ mesh.corner_normals[loop].vector, 4)
            key = (i, normal, color)
            if 'handsetStart' in obj and i >= obj['handsetStart'] and 'handsetFirst' not in data:
                data['handsetFirst'] = len(cache)
            if 'restArmStart' in obj and i >= obj['restArmStart'] and 'restArmFirst' not in data:
                # drawElements consumes indices. The groups below address exported vertices instead.
                data['restArmFirst'] = len(data['indices'])
            if key not in cache:
                vertex = len(cache)
                cache[key] = vertex
                for binding in mesh.vertices[i].groups:
                    prefix, name = obj.vertex_groups[binding.group].name.split('.', 1)
                    field = {'dye': 'dyeZones', 'limb': 'limbs'}[prefix]
                    runs = data.setdefault(field, {}).setdefault(name, [])
                    if runs and sum(runs[-1]) == vertex:
                        runs[-1][1] += 1
                    else:
                        runs.append([vertex, 1])
                data['positions'].extend(rounded(TO_GAME @ mesh.vertices[i].co, 5))
                data['normals'].extend(normal)
                data['colors'].extend(color)
            data['indices'].append(cache[key])
    directory.mkdir(parents=True, exist_ok=True)
    (directory / (obj.name + '.json')).write_text(json.dumps(data, separators=(',', ':'), allow_nan=False))
    print(f'{obj.name}: {len(cache)} vertices, {len(mesh.loop_triangles)} triangles')
