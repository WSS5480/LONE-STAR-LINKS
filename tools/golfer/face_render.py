# Small Cycles helpers for face_build.py --landmarks and face_test_portraits.py (y-up metres in, PNG out).
import bpy, numpy as np, math
from mathutils import Vector
def reset(w=768,h=768,samples=48):
    bpy.ops.wm.read_factory_settings(use_empty=True); s=bpy.context.scene; s.render.engine='CYCLES'; s.cycles.samples=samples; s.cycles.use_denoising=True; s.cycles.device='CPU'
    s.render.resolution_x=w; s.render.resolution_y=h; s.view_settings.view_transform='Standard'; s.render.image_settings.file_format='PNG'; return s
Z=lambda p: (p[0],-p[2],p[1])   # y-up -> blender z-up
def mesh(name,V,T,N=None,uv=None,vcol=None):
    me=bpy.data.meshes.new(name); me.from_pydata([Z(p) for p in V],[],[tuple(int(x) for x in t) for t in T]); 
    if uv is not None:
        l=me.uv_layers.new(name='uv'); idx=np.zeros(len(me.loops),int); me.loops.foreach_get('vertex_index',idx); l.data.foreach_set('uv',np.asarray(uv)[idx].astype('f4').ravel())
    if vcol is not None:
        a=me.color_attributes.new('col','FLOAT_COLOR','POINT'); a.data.foreach_set('color',np.concatenate([vcol,np.ones((len(vcol),1))],1).astype('f4').ravel())
    me.shade_smooth()
    if N is not None: me.normals_split_custom_set_from_vertices([Z(n) for n in N])
    o=bpy.data.objects.new(name,me); bpy.context.collection.objects.link(o); return o
def mat(o,img=None,vcol=False,color=(.8,.8,.8),rough=.5,sss=0,bump=None):
    m=bpy.data.materials.new(o.name); m.use_nodes=True; nt=m.node_tree; b=nt.nodes['Principled BSDF']; b.inputs['Roughness'].default_value=rough
    b.inputs['Base Color'].default_value=(*color,1)
    if img is not None:
        t=nt.nodes.new('ShaderNodeTexImage'); t.image=bpy.data.images.load(img,check_existing=False); nt.links.new(t.outputs[0],b.inputs['Base Color'])
    if vcol: t=nt.nodes.new('ShaderNodeVertexColor'); t.layer_name='col'; nt.links.new(t.outputs[0],b.inputs['Base Color'])
    if sss: b.inputs['Subsurface Weight'].default_value=sss; b.inputs['Subsurface Radius'].default_value=(.004,.0015,.0008); b.inputs['Subsurface Scale'].default_value=1
    o.data.materials.append(m); return m
def cam(target,yaw=0,pitch=0,dist=1.6,lens=85,roll=0):
    c=bpy.data.cameras.new('c'); c.lens=lens; o=bpy.data.objects.new('c',c); bpy.context.collection.objects.link(o)
    y,p=math.radians(yaw),math.radians(pitch); d=Vector((math.sin(y)*math.cos(p),math.sin(p),math.cos(y)*math.cos(p)))
    P=Vector(target)+d*dist; o.location=Z(P); q=(Vector(Z(target))-o.location).to_track_quat('-Z','Y'); o.rotation_euler=q.to_euler(); 
    if roll: o.rotation_euler.rotate_axis('Z',math.radians(roll))
    bpy.context.scene.camera=o
def light(target,yaw,pitch,power,size=.6,color=(1,1,1),dist=1.5):
    l=bpy.data.lights.new('l','AREA'); l.energy=power; l.size=size; l.color=color; o=bpy.data.objects.new('l',l); bpy.context.collection.objects.link(o)
    y,p=math.radians(yaw),math.radians(pitch); d=Vector((math.sin(y)*math.cos(p),math.sin(p),math.cos(y)*math.cos(p))); P=Vector(target)+d*dist; o.location=Z(P)
    o.rotation_euler=(Vector(Z(target))-o.location).to_track_quat('-Z','Y').to_euler()
def world(c=(.5,.5,.5),s=.6):
    w=bpy.data.worlds.new('w'); bpy.context.scene.world=w; w.use_nodes=True; b=w.node_tree.nodes['Background']; b.inputs[0].default_value=(*c,1); b.inputs[1].default_value=s
def go(path): bpy.context.scene.render.filepath=path; bpy.ops.render.render(write_still=True)
def seam(o):  # faces that run over the seam at the back
    me=o.data; l=me.uv_layers[0].data
    for pl in me.polygons:
        us=[l[i].uv[0] for i in pl.loop_indices]
        if max(us)-min(us)>.5:
            for i in pl.loop_indices:
                if l[i].uv[0]<.5: l[i].uv[0]+=1
def eyes(h):  # simple dark irises for the first pass of the landmark search
    for c in (h.eL,h.eR):
        bpy.ops.mesh.primitive_uv_sphere_add(radius=.0062,location=Z((c[0],c[1]-.002,h.P[h.isEye][:,2].max()-.004))); mat(bpy.context.object,color=(.03,.02,.01),rough=.2)
