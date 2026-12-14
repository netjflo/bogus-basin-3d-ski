
import os, bpy, numpy as np, json, math, sys
W='/workspace/bogus-v4-work/'
g=np.load(W+'grid_blender.npy'); meta=json.load(open(W+'grid_blender.json'))
H,Wd=g.shape
mb=meta['merc_bounds']; wm=mb[2]-mb[0]; hm=mb[3]-mb[1]
cell=wm/Wd
z=(g-np.nanmin(g))*meta['scale']*1.0   # true relief in mercator units (no exaggeration for the bake)
# scene
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene
bpy.ops.mesh.primitive_grid_add(x_subdivisions=Wd-1, y_subdivisions=H-1, size=1)
ob=bpy.context.active_object; me=ob.data
n=len(me.vertices); print('verts', n, Wd*H)
co=np.empty(n*3, np.float32); me.vertices.foreach_get('co', co); co=co.reshape(-1,3)
# grid_add orders vertices row by row along x then y (y from -0.5 to 0.5)
xs=np.linspace(-wm/2, wm/2, Wd, dtype=np.float32); ys=np.linspace(-hm/2, hm/2, H, dtype=np.float32)
X,Y=np.meshgrid(xs,ys)
Z=z[::-1,:]  # row 0 of grid = north; blender y up = north
co[:,0]=X.ravel(); co[:,1]=Y.ravel(); co[:,2]=Z.ravel()
me.vertices.foreach_set('co', co.ravel()); me.update()
for p in me.polygons: pass
me.shade_smooth() if hasattr(me,'shade_smooth') else None
mat=bpy.data.materials.new('clay'); mat.use_nodes=True
bs=mat.node_tree.nodes['Principled BSDF']; bs.inputs['Base Color'].default_value=(0.8,0.8,0.8,1); bs.inputs['Roughness'].default_value=1.0
me.materials.append(mat)
# camera: orthographic top-down covering exactly the bbox
cam=bpy.data.cameras.new('cam'); cam.type='ORTHO'; cam.ortho_scale=max(wm,hm); cam.clip_end=100000
co_=bpy.data.objects.new('cam',cam); sc.collection.objects.link(co_); co_.location=(0,0,20000); co_.rotation_euler=(0,0,0); sc.camera=co_
cam.sensor_fit='HORIZONTAL' if wm>=hm else 'VERTICAL'
RX=int(sys.argv[-1]) if sys.argv[-1].isdigit() else 4096
sc.render.resolution_x=RX; sc.render.resolution_y=int(round(RX*hm/wm)); sc.render.resolution_percentage=100
# lights: low warm sun from WNW + soft sky dome
sun=bpy.data.lights.new('sun','SUN'); sun.energy=float(os.environ.get('SUN_E','1.9')); sun.angle=math.radians(6); sun.color=(1.0,0.86,0.7)
so=bpy.data.objects.new('sun',sun); sc.collection.objects.link(so)
import os
alt=math.radians(float(os.environ.get('SUN_ALT','20'))); az=math.radians(float(os.environ.get('SUN_AZ','220')))  # light coming FROM azimuth 300 (WNW)
d=(math.sin(az)*math.cos(alt), math.cos(az)*math.cos(alt), math.sin(alt))
import mathutils
so.rotation_euler=mathutils.Vector((-d[0],-d[1],-d[2])).to_track_quat('-Z','Y').to_euler()
world=bpy.data.worlds.new('w'); sc.world=world; world.use_nodes=True
world.node_tree.nodes['Background'].inputs['Color'].default_value=(0.55,0.68,0.9,1); world.node_tree.nodes['Background'].inputs['Strength'].default_value=0.42
sc.render.engine='CYCLES'; sc.cycles.device='CPU'; sc.cycles.samples=int(sys.argv[-2]) if len(sys.argv)>2 and sys.argv[-2].isdigit() else 32
sc.cycles.use_denoising=True; sc.cycles.max_bounces=3
sc.view_settings.view_transform='Standard'; sc.view_settings.look='None'
sc.render.image_settings.file_format='PNG'; sc.render.image_settings.color_mode='BW'; sc.render.image_settings.color_depth='16'
sc.render.filepath=W+os.environ.get('OUTN','relief.png')
sc.render.threads_mode='AUTO'
bpy.ops.render.render(write_still=True)
print('RENDERED', sc.render.resolution_x, sc.render.resolution_y)
