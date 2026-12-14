
import os, sys, bpy, numpy as np, json, math, mathutils
W='/workspace/bogus-v4-work/'
g=np.load(W+'snow_dem.npy'); G=json.load(open(W+'snow_grid.json'))
H,Wd=g.shape; x0,y0,x1,y1=G['merc_bounds']; wm=x1-x0; hm=y1-y0
scale=1/math.cos(math.radians(43.765))
z=(g-g.min())*scale     # true relief in mercator units
bpy.ops.wm.read_factory_settings(use_empty=True); sc=bpy.context.scene
bpy.ops.mesh.primitive_grid_add(x_subdivisions=Wd-1, y_subdivisions=H-1, size=1)
ob=bpy.context.active_object; me=ob.data
co=np.empty(len(me.vertices)*3,np.float32); me.vertices.foreach_get('co',co); co=co.reshape(-1,3)
X,Y=np.meshgrid(np.linspace(-wm/2,wm/2,Wd,dtype=np.float32), np.linspace(-hm/2,hm/2,H,dtype=np.float32))
co[:,0]=X.ravel(); co[:,1]=Y.ravel(); co[:,2]=z[::-1,:].ravel()
me.vertices.foreach_set('co',co.ravel()); me.update()
me.shade_smooth()
# groomed-snow material: bright, slightly cool, soft sheen, fine mottling so it reads as painted snow not flat paint
mat=bpy.data.materials.new('snow'); mat.use_nodes=True; nt=mat.node_tree; bs=nt.nodes['Principled BSDF']
bs.inputs['Base Color'].default_value=(0.93,0.95,0.98,1); bs.inputs['Roughness'].default_value=0.62
try: bs.inputs['Subsurface Weight'].default_value=0.08
except Exception: pass
tc=nt.nodes.new('ShaderNodeTexCoord'); nz=nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value=0.05; nz.inputs['Detail'].default_value=6
bump=nt.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value=0.06
nt.links.new(tc.outputs['Object'], nz.inputs['Vector']); nt.links.new(nz.outputs['Fac'], bump.inputs['Height']); nt.links.new(bump.outputs['Normal'], bs.inputs['Normal'])
me.materials.append(mat)
cam=bpy.data.cameras.new('cam'); cam.type='ORTHO'; cam.ortho_scale=wm; cam.sensor_fit='HORIZONTAL'; cam.clip_end=100000
co_=bpy.data.objects.new('cam',cam); sc.collection.objects.link(co_); co_.location=(0,0,20000); sc.camera=co_
sc.render.resolution_x=G['w']; sc.render.resolution_y=G['h']; sc.render.resolution_percentage=100
sun=bpy.data.lights.new('sun','SUN'); sun.energy=float(os.environ.get('SUN_E','2.6')); sun.angle=math.radians(8); sun.color=(1.0,0.95,0.88)
so=bpy.data.objects.new('sun',sun); sc.collection.objects.link(so)
alt=math.radians(float(os.environ.get('SUN_ALT','32'))); az=math.radians(float(os.environ.get('SUN_AZ','220')))
d=(math.sin(az)*math.cos(alt), math.cos(az)*math.cos(alt), math.sin(alt))
so.rotation_euler=mathutils.Vector((-d[0],-d[1],-d[2])).to_track_quat('-Z','Y').to_euler()
world=bpy.data.worlds.new('w'); sc.world=world; world.use_nodes=True
world.node_tree.nodes['Background'].inputs['Color'].default_value=(0.62,0.74,0.95,1); world.node_tree.nodes['Background'].inputs['Strength'].default_value=0.7
sc.render.engine='CYCLES'; sc.cycles.device='CPU'; sc.cycles.samples=int(os.environ.get('SAMPLES','24')); sc.cycles.use_denoising=True; sc.cycles.max_bounces=3
sc.view_settings.view_transform='Standard'; sc.view_settings.look='None'
sc.render.image_settings.file_format='PNG'; sc.render.image_settings.color_mode='RGB'; sc.render.image_settings.color_depth='16'
sc.render.filepath=W+'snow_shade.png'
bpy.ops.render.render(write_still=True); print('RENDERED', sc.render.resolution_x, sc.render.resolution_y)
