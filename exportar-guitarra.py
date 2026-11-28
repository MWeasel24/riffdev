"""Export the full guitar from Blender without editing the source file."""
from pathlib import Path

import bpy


source = Path(bpy.data.filepath).parent
body = bpy.data.objects['Plane.000']
materials = {
    'Black body': ((.026, .021, .018, 1), None),
    'Black-Wood body': ((.29, .12, .035, 1), 'burst.jpg'),
    'Wood body': ((.30, .14, .07, 1), 'bwood.jpg'),
    'Darkwood': ((.17, .085, .047, 1), 'dwood.jpg'),
    'Wood': ((.57, .35, .17, 1), 'bwood.jpg'),
    'White plastic': ((.78, .78, .75, 1), None),
    'Backplate': ((.64, .64, .61, 1), None),
    'Pickup': ((.72, .70, .64, 1), None),
    'Black plastic': ((.028, .028, .03, 1), None),
    'Tone': ((.78, .75, .67, 1), 'Tone.jpg'),
    'Volume': ((.78, .75, .67, 1), 'Volume.jpg'),
    'White': ((.73, .74, .7, 1), None),
}
metals = {'Metal', 'Metal_Dark', 'Screw', 'Bridge', 'Input', 'Pegs', 'Blurred metal', 'Light strings', 'Bold string'}
for material in bpy.data.materials:
    name = material.name
    color, texture = materials.get(name, ((.40, .41, .43, 1), None))
    material.use_nodes = True
    tree = material.node_tree
    tree.nodes.clear()
    surface = tree.nodes.new('ShaderNodeBsdfPrincipled')
    surface.inputs['Base Color'].default_value = color
    surface.inputs['Metallic'].default_value = .65 if name in metals else 0
    surface.inputs['Roughness'].default_value = .35 if name in metals or 'body' in name else .52
    tree.links.new(surface.outputs['BSDF'], tree.nodes.new('ShaderNodeOutputMaterial').inputs['Surface'])
    if texture:
        image = bpy.data.images[texture]
        path = source / 'Textures' / texture
        if not path.is_file():
            continue
        if image.filepath != str(path):
            image.filepath = str(path)
            image.reload()
        if max(image.size) > 1024:
            ratio = 1024 / max(image.size)
            image.scale(*(max(1, int(edge * ratio)) for edge in image.size))
            image.pack()
        tex = tree.nodes.new('ShaderNodeTexImage')
        tex.image = image
        if texture == 'burst.jpg':
            uv = tree.nodes.new('ShaderNodeUVMap')
            uv.uv_map = 'Burst'
            tree.links.new(uv.outputs['UV'], tex.inputs['Vector'])
        tree.links.new(tex.outputs['Color'], surface.inputs['Base Color'])

# Use the sunburst finish on the body faces assigned alternate paint in Blender.
body.data.materials[0] = bpy.data.materials['Black-Wood body']
body.data.materials[3] = bpy.data.materials['Black-Wood body']
bpy.ops.object.select_all(action='DESELECT')
for obj in bpy.context.scene.objects:
    if obj.type != 'MESH' or not obj.visible_get():
        continue
    obj.select_set(True)
    for modifier in obj.modifiers:
        if modifier.type == 'SUBSURF':
            modifier.levels = min(modifier.levels, 1)
    if obj != body and obj.name != 'Neck':
        modifier = obj.modifiers.new('Web mesh', 'DECIMATE')
        modifier.ratio = .30

bpy.ops.export_scene.gltf(filepath=str(Path.cwd() / 'assets' / 'home-guitarra.glb'),
                          export_format='GLB', use_selection=True, export_apply=True,
                          export_animations=False)
