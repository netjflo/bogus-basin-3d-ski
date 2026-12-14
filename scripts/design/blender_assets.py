# v9 design assets: Blender renders for the meet-up pin (glass head) and a frost grain tile for panels.
# Run: blender -b --factory-startup -P scripts/design/blender_assets.py -- <outdir>
import bpy, sys, math, os
out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '.'
os.makedirs(out, exist_ok=True)

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 256
    sc.cycles.use_denoising = True
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.view_settings.view_transform = 'Standard'
    return sc

def mat(name, color, rough=0.3, metal=0.0, transmission=0.0, emission=None, estr=0.0, alpha=1.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if 'Transmission Weight' in b.inputs: b.inputs['Transmission Weight'].default_value = transmission
    if emission: b.inputs['Emission Color'].default_value = (*emission, 1); b.inputs['Emission Strength'].default_value = estr
    b.inputs['Alpha'].default_value = alpha
    return m

def area(name, loc, rot, size, power, color=(1, 1, 1)):
    l = bpy.data.lights.new(name, 'AREA'); l.energy = power; l.size = size; l.color = color
    o = bpy.data.objects.new(name, l); o.location = loc; o.rotation_euler = rot
    bpy.context.scene.collection.objects.link(o); return o

# ---------------------------------------------------------------- meet-up pin
sc = reset()
# body: one smooth surface of revolution (lathe) so the head flows into the tip with no seam
import bmesh
cz, R = 2.55, 1.0
join_deg = -62.0                      # where the stem meets the head, degrees from +x
ja = math.radians(join_deg)
jx, jz = R * math.cos(ja), cz + R * math.sin(ja)
prof = []
# stem: tip to the join point, slightly concave
M = 60
for i in range(M):
    t = i / M
    z = 0.02 + (jz - 0.02) * t
    r = 0.012 + (jx - 0.012) * (t ** 1.45)
    prof.append((r, z))
# head: from the join, counter-clockwise the long way round (right side, top, left) to the mirrored join
start = ja
end = ja + math.radians(360 - 2 * (90 + join_deg))   # long way round: right, top, left
N = 200
for i in range(N + 1):
    th = start + (end - start) * i / N
    prof.append((R * math.cos(th), cz + R * math.sin(th)))
# mirrored stem back down to the tip
for i in range(M - 1, -1, -1):
    r, z = prof[i]
    prof.append((max(r, 0.0005), z))
bm = bmesh.new()
segs = 128
rings = []
for (r, z) in prof:
    ring = [bm.verts.new((r * math.cos(2 * math.pi * k / segs), r * math.sin(2 * math.pi * k / segs), z)) for k in range(segs)]
    rings.append(ring)
for a, b in zip(rings[:-1], rings[1:]):
    for k in range(segs):
        k2 = (k + 1) % segs
        try: bm.faces.new((a[k], a[k2], b[k2], b[k]))
        except ValueError: pass
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
me = bpy.data.meshes.new('pin'); bm.to_mesh(me); bm.free()
body = bpy.data.objects.new('pin', me); sc.collection.objects.link(body)
bpy.context.view_layer.objects.active = body
for poly in me.polygons: poly.use_smooth = True
sub = body.modifiers.new('sub', 'SUBSURF'); sub.levels = 1
tint = mat('porcelain', (0.20, 0.55, 0.92), rough=0.28)
bs = tint.node_tree.nodes['Principled BSDF']
if 'Coat Weight' in bs.inputs: bs.inputs['Coat Weight'].default_value = 0.8; bs.inputs['Coat Roughness'].default_value = 0.06
body.data.materials.append(tint)
# flag glyph: pole + pennant, sitting just proud of the front of the head, dark graphite
pole = mat('graphite', (0.04, 0.06, 0.10), rough=0.4)
bpy.ops.mesh.primitive_cube_add(size=1, location=(-0.22, -0.985, 2.55))
p = bpy.context.object; p.scale = (0.05, 0.02, 0.44); p.data.materials.append(pole)
verts = [(-0.17, -0.99, 2.97), (0.44, -0.99, 2.79), (-0.17, -0.99, 2.61)]
me2 = bpy.data.meshes.new('flag'); me2.from_pydata(verts, [], [(0, 1, 2)]); me2.update()
f = bpy.data.objects.new('flag', me2); sc.collection.objects.link(f); f.data.materials.append(pole)
sol = f.modifiers.new('s', 'SOLIDIFY'); sol.thickness = 0.03
# ground shadow catcher
bpy.ops.mesh.primitive_plane_add(size=20, location=(0, 0, 0))
g = bpy.context.object; g.is_shadow_catcher = True
sc.cycles.film_transparent_glass = False
area('key', (-3.5, -4.5, 7), (math.radians(40), math.radians(-20), math.radians(-30)), 4, 520)
area('rim', (4, 3, 5), (math.radians(-50), math.radians(25), math.radians(140)), 4, 500, (0.8, 0.9, 1))
area('fill', (3, -5, 2), (math.radians(75), 0, math.radians(30)), 6, 200)
w = bpy.data.worlds.new('w'); w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.55, 0.65, 0.8, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.35
sc.world = w
cam = bpy.data.cameras.new('cam'); cam.type = 'ORTHO'; cam.ortho_scale = 4.6
co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co)
co.location = (0, -10, 3.6); co.rotation_euler = (math.radians(84), 0, 0)
sc.camera = co
sc.render.resolution_x = 408; sc.render.resolution_y = 528
sc.render.filepath = os.path.join(out, 'meetup-pin-3x.png')
bpy.ops.render.render(write_still=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, 'meetup-pin.blend'))

# ---------------------------------------------------------------- frost grain tile (fine noise, neutral grey, low contrast)
sc = reset()
bpy.ops.mesh.primitive_plane_add(size=2)
pl = bpy.context.object
m = bpy.data.materials.new('frost'); m.use_nodes = True
nt = m.node_tree; bsdf = nt.nodes['Principled BSDF']
noise = nt.nodes.new('ShaderNodeTexNoise'); noise.inputs['Scale'].default_value = 180; noise.inputs['Detail'].default_value = 6
ramp = nt.nodes.new('ShaderNodeValToRGB')
ramp.color_ramp.elements[0].position = 0.35; ramp.color_ramp.elements[0].color = (0.42, 0.42, 0.42, 1)
ramp.color_ramp.elements[1].position = 0.65; ramp.color_ramp.elements[1].color = (0.58, 0.58, 0.58, 1)
nt.links.new(noise.outputs['Fac'], ramp.inputs['Fac']); nt.links.new(ramp.outputs['Color'], bsdf.inputs['Emission Color'])
bsdf.inputs['Emission Strength'].default_value = 1.0
pl.data.materials.append(m)
cam = bpy.data.cameras.new('cam'); cam.type = 'ORTHO'; cam.ortho_scale = 2
co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co); co.location = (0, 0, 3)
sc.camera = co
sc.cycles.samples = 32
sc.render.resolution_x = 256; sc.render.resolution_y = 256
sc.render.filepath = os.path.join(out, 'frost-grain.png')
bpy.ops.render.render(write_still=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, 'frost-grain.blend'))
print('done')
