"""Run from the project folder with Blender in background mode and model.blend open."""
import math
from pathlib import Path

import bpy
from mathutils import Matrix, Vector


scene = bpy.context.scene
direction = (bpy.data.objects['Fret.021'].matrix_world.translation -
             bpy.data.objects['Nut'].matrix_world.translation)
rotation = Matrix.Rotation(-math.atan2(direction.y, direction.x), 4, 'Z')
meshes = [obj for obj in scene.objects if obj.type == 'MESH']
matrices = {obj: rotation @ obj.matrix_world.copy() for obj in meshes}
bpy.ops.object.select_all(action='DESELECT')
for obj in meshes:
    obj.parent = None
    obj.matrix_world = matrices[obj]
    obj.select_set(True)

for name, texture, color in [
    ('Darkwood', 'dwood.jpg', (0.20, 0.11, 0.07, 1)),
    ('Wood', 'bwood.jpg', (0.58, 0.38, 0.20, 1)),
    ('Pegs', None, (0.42, 0.43, 0.47, 1)),
    ('Blurred metal', None, (0.55, 0.56, 0.58, 1)),
    ('Bold string', None, (0.40, 0.38, 0.37, 1)),
    ('Light strings', None, (0.51, 0.51, 0.52, 1)),
    ('Black plastic', None, (0.017, 0.014, 0.02, 1)),
]:
    material = bpy.data.materials[name]
    material.use_nodes = True
    tree = material.node_tree
    tree.nodes.clear()
    surface = tree.nodes.new('ShaderNodeBsdfPrincipled')
    surface.inputs['Base Color'].default_value = color
    surface.inputs['Roughness'].default_value = 0.52
    surface.inputs['Metallic'].default_value = 0.42 if texture is None and name != 'Black plastic' else 0
    tree.links.new(surface.outputs['BSDF'], tree.nodes.new('ShaderNodeOutputMaterial').inputs['Surface'])
    if not texture:
        continue
    image = bpy.data.images[texture]
    source = Path(bpy.data.filepath).parent / image.filepath.removeprefix('//').replace('\\', '/')
    if source.is_file():
        image.filepath = str(source)
        image.reload()
        if max(image.size) > 768:
            scale = 768 / max(image.size)
            image.scale(*(max(1, int(dimension * scale)) for dimension in image.size))
            image.pack()
        node = tree.nodes.new('ShaderNodeTexImage')
        node.image = image
        tree.links.new(node.outputs['Color'], surface.inputs['Base Color'])

for obj in meshes:
    if obj.name.startswith('Tuning peg') or obj.name == 'String tree':
        modifier = obj.modifiers.new('Web hardware', 'DECIMATE')
        modifier.ratio = 0.3

bpy.context.view_layer.update()
nut = bpy.data.objects['Nut'].matrix_world.translation
frets = [bpy.data.objects['Fret'].matrix_world.translation.x]
frets.extend(bpy.data.objects[f'Fret.{index:03}'].matrix_world.translation.x for index in range(1, 22))
for number in range(1, 7):
    string = bpy.data.objects[f'String #{number}']
    vertices = [string.matrix_world @ vertex.co for vertex in string.data.vertices]
    for fret, x in enumerate([nut.x - 0.08] + [(a + b) / 2 for a, b in zip([nut.x] + frets, frets)]):
        nearest = sorted(vertices, key=lambda vertex: abs(vertex.x - x))[:8]
        position = sum(nearest, Vector()) / len(nearest)
        marker = bpy.data.objects.new(f'RIFF_S{number}_F{fret}', None)
        scene.collection.objects.link(marker)
        marker.location = (x, position.y, position.z + 0.015)
        marker.select_set(True)
    modifier = string.modifiers.new('Web mesh', 'DECIMATE')
    modifier.ratio = 0.18

output = Path.cwd() / 'assets' / 'aula-braco.glb'
bpy.ops.export_scene.gltf(filepath=str(output), export_format='GLB',
                          use_selection=True, export_apply=True, export_animations=False)
