"""Tətbiqin 3D ikonları. Hamısı burada sıfırdan modelləşdirilir və Cycles ilə render olunur.
   pip install bpy pillow
   python tools/ikonlar.py [ad ...]     (adsız: hamısı)  ->  src/client/media/ikon/*.webp
"""
import bpy, bmesh, math, os, sys, tempfile
from math import pi, sin, cos, radians
from mathutils import Vector
from PIL import Image

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'client', 'media', 'ikon')
SAMPLES = int(os.environ.get('SAMPLES', 96))
os.makedirs(OUT, exist_ok=True)

# ---------- Materiallar ----------
def lin(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return (*[x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c], 1)
def mat(name, color, metal=0, rough=.4, coat=0, bump=0, scale=30, emit=0, wood=None):
    if name in bpy.data.materials: return bpy.data.materials[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links; b = next(x for x in n if x.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = lin(color); b.inputs['Metallic'].default_value = metal; b.inputs['Roughness'].default_value = rough
    b.inputs['Coat Weight'].default_value = coat; b.inputs['Coat Roughness'].default_value = .08
    if emit: b.inputs['Emission Color'].default_value = lin(color); b.inputs['Emission Strength'].default_value = emit
    if bump:
        t = n.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value = scale; t.inputs['Detail'].default_value = 6
        u = n.new('ShaderNodeBump'); u.inputs['Strength'].default_value = bump; l.new(t.outputs[0], u.inputs['Height']); l.new(u.outputs[0], b.inputs['Normal'])
    if wood:
        c = n.new('ShaderNodeTexCoord'); w = n.new('ShaderNodeTexWave'); w.inputs['Scale'].default_value = 1.6; w.inputs['Distortion'].default_value = 7; w.inputs['Detail'].default_value = 4
        r = n.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].color = lin(color); r.color_ramp.elements[1].color = lin(wood)
        l.new(c.outputs['Object'], w.inputs['Vector']); l.new(w.outputs['Fac'], r.inputs[0]); l.new(r.outputs[0], b.inputs['Base Color'])
    return m
M = {}
def mats():
    M.update(gold=mat('gold', '#f2b02e', 1, .2, .3), gold2=mat('gold2', '#c97f14', 1, .3), bone=mat('bone', '#f7ead0', 0, .28, .7), pip=mat('pip', '#080405', 0, .35, .15),
             red=mat('red', '#c1112e', 0, .25, .9), felt=mat('felt', '#0b7a4b', 0, .95, 0, .25, 220), felt2=mat('felt2', '#0a5a3a', 0, .9),
             wood=mat('wood', '#6d3014', 0, .32, .6, wood='#a75a26'), dark=mat('dark', '#3a1410', 0, .35, .5), nar=mat('nar', '#650818', 0, .5, .12),
             silver=mat('silver', '#c3d0de', 1, .2), teal=mat('teal', '#0fa08f', 0, .3, .8), blue=mat('blue', '#1f4fa8', 0, .3, .7), glow=mat('glow', '#ffd36a', 0, .4, emit=5),
             cyan=mat('cyan', '#4ff0e0', 0, .3, emit=5), green=mat('green', '#1fae63', 0, .3, .8), white=mat('white', '#fff6e4', 0, .4, .4), skin=mat('skin', '#e3a06f', 0, .5, .2))

# ---------- Fiqurlar ----------
def fin(o, m, bev=0, seg=4, smooth=True, par=None):
    if m: o.data.materials.clear(); o.data.materials.append(M[m] if isinstance(m, str) else m)
    if smooth:
        for p in o.data.polygons: p.use_smooth = True
    if bev: b = o.modifiers.new('b', 'BEVEL'); b.width = bev; b.segments = seg; b.limit_method = 'ANGLE'; b.angle_limit = radians(35); o.modifiers.new('w', 'WEIGHTED_NORMAL')
    if par: o.parent = par
    return o
def box(x, y, z, sx, sy, sz, m, bev=.03, rot=(0, 0, 0), par=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z), rotation=rot); o = bpy.context.object; o.scale = (sx, sy, sz)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); return fin(o, m, bev, par=par)
def cyl(x, y, z, r, h, m, bev=.02, rot=(0, 0, 0), v=64, par=None, r2=None):
    if r2 is None: bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, vertices=v, location=(x, y, z), rotation=rot)
    else: bpy.ops.mesh.primitive_cone_add(radius1=r, radius2=r2, depth=h, vertices=v, location=(x, y, z), rotation=rot)
    return fin(bpy.context.object, m, bev, par=par)
def ball(x, y, z, r, m, s=(1, 1, 1), par=None):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, segments=48, ring_count=24, location=(x, y, z)); o = bpy.context.object; o.scale = s; return fin(o, m, par=par)
def ring(x, y, z, R, r, m, rot=(0, 0, 0), par=None):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=80, minor_segments=20, location=(x, y, z), rotation=rot); return fin(bpy.context.object, m, par=par)
def lathe(prof, m, x=0, y=0, z=0, par=None, seg=72):
    me = bpy.data.meshes.new('l'); bm = bmesh.new(); R = []
    for i in range(seg): a = 2 * pi * i / seg; R.append([bm.verts.new((r * cos(a), r * sin(a), h)) for r, h in prof])
    for i in range(seg):
        for j in range(len(prof) - 1): bm.faces.new((R[i][j], R[(i + 1) % seg][j], R[(i + 1) % seg][j + 1], R[i][j + 1]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('l', me); bpy.context.collection.objects.link(o); o.location = (x, y, z); fin(o, m, par=par)
    s = o.modifiers.new('s', 'SUBSURF'); s.levels = s.render_levels = 1; return o
def tube(pts, r, m, par=None, cyc=False, taper=False):
    c = bpy.data.curves.new('t', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = r; c.bevel_resolution = 8; c.use_fill_caps = True
    s = c.splines.new('BEZIER'); s.bezier_points.add(len(pts) - 1); s.use_cyclic_u = cyc; s.resolution_u = 24
    for i, (p, q) in enumerate(zip(s.bezier_points, pts)): p.co = q; p.handle_left_type = p.handle_right_type = 'AUTO'; p.radius = 1 - i / len(pts) * .8 if taper else 1
    o = bpy.data.objects.new('t', c); bpy.context.collection.objects.link(o); c.materials.append(M[m]); o.parent = par; return o
def ribbon(pts, w, loc, rot=(0, 0, 0), cyc=True):
    c = bpy.data.curves.new('r', 'CURVE'); c.dimensions = '2D'; c.fill_mode = 'NONE'; c.extrude = w; c.bevel_depth = .025; s = c.splines.new('BEZIER'); s.bezier_points.add(len(pts) - 1); s.use_cyclic_u = cyc; s.resolution_u = 24
    for p, q in zip(s.bezier_points, pts): p.co = (*q, 0); p.handle_left_type = p.handle_right_type = 'AUTO'
    o = bpy.data.objects.new('r', c); bpy.context.collection.objects.link(o); c.materials.append(M['gold']); o.location = loc; o.rotation_euler = (pi / 2, 0, rot[2]); return o
def prism(pts, h, m, bev=.03, par=None, loc=(0, 0, 0), rot=(0, 0, 0)):
    me = bpy.data.meshes.new('p'); bm = bmesh.new(); f = bm.faces.new([bm.verts.new((x, y, 0)) for x, y in pts])
    for v in bmesh.ops.extrude_face_region(bm, geom=[f])['geom']:
        if isinstance(v, bmesh.types.BMVert): v.co.z += h
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('p', me); bpy.context.collection.objects.link(o); o.location = loc; o.rotation_euler = rot; return fin(o, m, bev, par=par)
def star(R, r, n=5): return [((R if i % 2 == 0 else r) * sin(i * pi / n), (R if i % 2 == 0 else r) * cos(i * pi / n)) for i in range(2 * n)]
def group(loc=(0, 0, 0), rot=(0, 0, 0), s=1, par=None):
    e = bpy.data.objects.new('g', None); bpy.context.collection.objects.link(e); e.location = loc; e.rotation_euler = rot; e.scale = (s, s, s); e.parent = par; return e
PIPS = {0: [], 1: [(0, 0)], 2: [(-1, 1), (1, -1)], 3: [(-1, 1), (0, 0), (1, -1)], 4: [(-1, 1), (1, 1), (-1, -1), (1, -1)], 5: [(-1, 1), (1, 1), (0, 0), (-1, -1), (1, -1)], 6: [(-1, 1), (1, 1), (-1, 0), (1, 0), (-1, -1), (1, -1)]}
def domino(a, b, loc=(0, 0, 0), rot=(0, 0, 0), s=1, par=None, body='bone', dot='pip', fine=True):
    """1x2x.3, üzü +Z"""
    g = group(loc, rot, s, par); box(0, 0, 0, 1, 2, .3, body, .09 if fine else .06, par=g)
    if fine: box(0, 0, -.06, 1.012, 2.012, .1, 'gold', .04, par=g)
    for n, y in ((a, .5), (b, -.5)):
        for px, py in PIPS[n]: ball(px * .25, y + py * .25, .15, .1, dot, (1, 1, .32), g)
    box(0, 0, .15, .78, .035, .02, dot, .008, par=g); ball(0, 0, .155, .065, 'gold', (1, 1, .6), g); return g
def coin(loc, rot=(0, 0, 0), s=1, m='gold', par=None):
    g = group(loc, rot, s, par); cyl(0, 0, 0, .5, .12, m, .025, par=g); ring(0, 0, .06, .42, .03, m, par=g)
    ink = mat('ink-' + m, '#8a4a06' if m == 'gold' else '#40566f', 1, .35)
    cyl(0, 0, .035, .385, .06, m, .01, par=g); prism(star(.33, .12, 4), .07, ink, .014, g, (0, 0, .05)); return g
def leaf(loc, rot, s, par, m='gold'):
    o = ball(0, 0, 0, 1, m, (.34, 1, .13), par); o.location = loc; o.rotation_euler = rot; o.scale = (.34 * s, s, .13 * s); return o
def wreath(R, par, n=9, s=.2):
    for side in (1, -1):
        tube([(side * R * sin(a), -R * cos(a), 0) for a in [i / 8 * 2.6 for i in range(9)]], .035, 'gold', par)
        for i in range(n):
            a = .22 + i / (n - 1) * 2.4
            for k in (1, -1): leaf((side * (R + k * .12) * sin(a), -(R + k * .12) * cos(a), .03), (0, 0, side * (a + k * -.55) + pi / 2 * side), s * (1.05 - i * .03), par)
def tabl(par, chairs=True, loc=(0, 0, 0), s=1):
    """Yaşıl mahudlu səkkizguşəli masa, üstündə domino"""
    g = group(loc, (0, 0, 0), s, par)
    oct = lambda r: [(r * cos(pi / 8 + i * pi / 4), r * sin(pi / 8 + i * pi / 4)) for i in range(8)]
    prism(oct(1.5), .26, 'gold', .07, g); prism(oct(1.28), .05, 'felt', .01, g, (0, 0, .245)); prism(oct(1.42), .3, 'wood', .05, g, (0, 0, -.24))
    cyl(0, 0, -.65, .28, .95, 'wood', .04, par=g); cyl(0, 0, -1.1, .72, .14, 'gold', .05, par=g)
    for a, b, x, y, r in ((6, 6, 0, 0, 0), (6, 4, .36, 0, -pi / 2), (3, 6, -.36, 0, -pi / 2), (4, 2, .8, 0, -pi / 2), (5, 3, -.8, 0, -pi / 2), (6, 1, 0, .48, 0), (5, 6, 0, -.48, 0)): domino(a, b, (x, y, .33), (0, 0, r), .2, g, fine=False)
    if chairs:
        for i in range(4):
            c = group((0, 0, 0), (0, 0, i * pi / 2 + pi / 4), 1, g); box(0, 1.95, -.42, .72, .66, .14, 'nar', .05, par=c); box(0, 2.27, .12, .74, .1, .95, 'gold', .06, par=c); box(0, 2.21, .14, .52, .08, .66, 'nar', .04, par=c)
            for x in (-.29, .29):
                for y in (1.7, 2.2): cyl(x, y, -.8, .045, .7, 'gold', .01, par=c)
    return g

# ---------- İkonlar: (qurucu, kamera istiqaməti, böyütmə) ----------
def i_dominolar(): domino(6, 5, (-.55, 0, 0), (0, 0, .28)); domino(3, 2, (.62, -.12, .34), (0, 0, -.24))
def i_oyun(): domino(5, 5, (0, 0, 0), (0, 0, -.3))
def i_arena():
    for r, z in ((1.75, 0), (1.55, .34), (1.35, .68)): cyl(0, 0, z, r, .3, 'gold', .05); cyl(0, 0, z + .16, r - .05, .05, 'nar', .01)
    cyl(0, 0, .9, 1.16, .1, 'felt', .02)
    for i in range(18):
        a = i * pi / 9; ball(1.62 * cos(a), 1.62 * sin(a), .42, .1, 'white'); cyl(1.76 * cos(a), 1.76 * sin(a), 0, .055, .3, 'gold2', .01, v=16)
    domino(6, 6, (0, 0, 1.72), (pi / 2, 0, -.35), .78)
def i_dostlar():
    for x, y, s, c in ((.72, .5, .92, 'teal'), (-.62, -.2, 1.08, 'red')):
        g = group((x, y, 0), (0, 0, 0), s); lathe([(0, 1.0), (.3, .97), (.62, .8), (.8, .45), (.86, 0), (.8, -.06), (0, -.06)], c, par=g); ball(0, 0, 1.52, .56, 'skin', (1, .95, 1.06), g); ring(0, 0, .93, .34, .07, 'gold', par=g)
        # papaq
        lathe([(0, 2.3), (.4, 2.27), (.53, 2.12), (.6, 1.74), (.57, 1.68), (0, 1.68)], 'dark', par=g)
def i_vitrin():
    box(0, 0, .1, 2.9, 1.5, .22, 'gold', .06); box(0, .35, 1.0, 2.6, .7, 1.7, 'nar', .05); box(0, -.32, .62, 2.6, .66, .85, 'wood', .05); box(0, -.32, 1.08, 2.75, .8, .1, 'gold', .04)
    for x in (-1.28, 1.28): cyl(x, -.6, 1.4, .06, 2.4, 'gold', .01)
    for i in range(7):
        x = -1.29 + i * .43
        box(x, -.42, 2.66, .43, 1.3, .08, 'red' if i % 2 == 0 else 'white', .02, (radians(28), 0, 0)); cyl(x, -.99, 2.36, .215, .08, 'red' if i % 2 == 0 else 'white', .02, (pi / 2, 0, 0))
    box(0, .2, 3.0, 3.1, .3, .16, 'gold', .05); box(0, .35, 2.3, 2.6, .5, 1.2, 'nar', .03)
    domino(6, 3, (-.75, -.3, 1.6), (radians(78), 0, .1), .42); domino(5, 5, (0, -.3, 1.6), (radians(78), 0, 0), .42); domino(4, 6, (.75, -.3, 1.6), (radians(78), 0, -.1), .42)
    coin((0, -.68, .62), (pi / 2, 0, 0), .62)
def i_profil():
    g = group((0, 0, 0), (0, 0, 0)); cyl(0, 0, -.05, 1.02, .2, 'nar', .05, par=g); ring(0, 0, .05, 1.02, .09, 'gold', par=g); wreath(1.42, g)
    ball(0, .26, .2, .34, 'gold', (1, 1.05, .6), g); o = lathe([(0, .42), (.3, .38), (.5, .22), (.6, 0), (0, 0)], 'gold', 0, -.62, .12, g); o.rotation_euler = (-pi / 2, 0, 0); o.scale = (1.05, .5, 1.25)
def i_kubok():
    lathe([(0, .55), (.2, .56), (.5, .72), (.78, 1.1), (.92, 1.65), (.98, 2.1), (1.04, 2.14), (1.02, 2.2), (.92, 2.18), (.84, 1.66), (.6, 1.1), (0, .85)], 'gold')
    lathe([(0, .6), (.16, .58), (.12, .3), (.28, .12), (.42, .02), (0, .02)], 'gold'); cyl(0, 0, -.12, .56, .3, 'dark', .05); cyl(0, 0, -.34, .74, .18, 'gold', .05); box(0, -.55, -.12, .5, .06, .18, 'gold', .02)
    for s in (1, -1): tube([(s * .92, 0, 1.95), (s * 1.38, 0, 1.98), (s * 1.42, 0, 1.45), (s * 1.05, 0, 1.08), (s * .7, 0, 1.06)], .085, 'gold')
    prism(star(.4, .17), .1, 'white', .025, None, (0, -.93, 1.55), (radians(98), 0, 0))
    for i in range(3): coin((-1.0 + i * .95, -.75 - (i % 2) * .2, -.38 + i * .03), (.12 * (i - 1), .1, 0), .72)
def i_tac():
    n, R = 120, 1.2; me = bpy.data.meshes.new('t'); bm = bmesh.new(); V = []
    for i in range(n):
        a = 2 * pi * i / n; h = .75 + .75 * abs(cos(a * 2.5 + pi / 4)) ** 1.6; V.append((bm.verts.new((R * cos(a), R * sin(a), 0)), bm.verts.new((R * 1.18 * cos(a), R * 1.18 * sin(a), h))))
    for i in range(n): bm.faces.new((V[i][0], V[(i + 1) % n][0], V[(i + 1) % n][1], V[i][1]))
    bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('t', me); bpy.context.collection.objects.link(o); fin(o, 'gold'); s = o.modifiers.new('s', 'SOLIDIFY'); s.thickness = .1; o.modifiers.new('b', 'BEVEL').width = .02
    ring(0, 0, .04, 1.22, .1, 'gold'); ring(0, 0, .36, 1.27, .055, 'gold'); ball(0, 0, .35, 1.08, 'nar', (1, 1, .95))
    for k in range(5): a = (k * pi - pi / 4) / 2.5; ball(1.44 * cos(a), 1.44 * sin(a), 1.62, .15, 'white')
    for k in range(12): a = k * pi / 6 + .2; ball(1.3 * cos(a), 1.3 * sin(a), .2, .1, ('red', 'teal')[k % 2], (1, 1, 1.1))
def i_hediyye():
    box(0, 0, .75, 1.9, 1.9, 1.5, 'red', .06); box(0, 0, 1.64, 2.1, 2.1, .36, 'red', .06)
    for a in (0, pi / 2): box(0, 0, .76, .4, 1.94, 1.54, 'gold', .02, (0, 0, a)); box(0, 0, 1.65, .4, 2.14, .4, 'gold', .02, (0, 0, a))
    for s in (1, -1):
        ribbon([(0, 0), (s * .45, .62), (s * 1.0, .66), (s * 1.02, .2), (s * .5, .04)], .2, (0, 0, 1.9)); ribbon([(0, 0), (s * .3, .1), (s * .62, -.02), (s * .86, .1)], .15, (0, -.42, 1.86), (0, 0, s * -.5), False)
    ball(0, 0, 2.0, .2, 'gold', (1.1, 1.2, .9))
def i_kitab():
    g = group((0, 0, 0), (0, 0, .25)); box(0, 0, 0, 1.9, 2.5, .1, 'nar', .05, par=g); box(.05, 0, .22, 1.76, 2.34, .34, 'white', .02, par=g); box(0, 0, .44, 1.9, 2.5, .1, 'nar', .05, par=g); cyl(-.93, 0, .22, .27, 2.5, 'nar', .03, (pi / 2, 0, 0), par=g)
    for sx in (1, -1):
        for sy in (1, -1): prism([(0, 0), (.42 * sx, 0), (0, .42 * sy)], .05, 'gold', .01, g, (-.92 * sx + (0), -1.22 * sy, .47))
    domino(6, 5, (.08, 0, .6), (0, 0, -.3), .62, g)
def i_qapi():
    box(0, .6, -.06, 3.5, 2.7, .12, 'wood', .04)
    for x in (-1.32, 1.32): box(x, 0, 1.55, .26, .34, 3.1, 'gold', .05)
    box(0, 0, 3.16, 3.1, .44, .32, 'gold', .06); box(0, 0, 3.4, 2.7, .36, .16, 'gold', .05); coin((0, -.26, 3.2), (pi / 2, 0, 0), .52)
    for s in (1, -1):
        d = group((s * 1.18, -.05, 0), (0, 0, s * radians(128))); k = -s
        box(k * .57, 0, 1.52, 1.12, .1, 2.94, 'nar', .04, par=d)
        for z in (.85, 2.2):
            for y in (-.07, .07): box(k * .57, y, z, .78, .05, 1.12, 'gold', .03, par=d); box(k * .57, y * 1.3, z, .62, .05, .96, 'nar', .03, par=d)
        ball(k * 1.0, -.13, 1.45, .08, 'gold', par=d); ball(k * 1.0, .13, 1.45, .08, 'gold', par=d)
    tabl(None, True, (0, 1.35, .66), .56)
def i_bot():
    tabl(None, False, (0, -.55, .1), 1.05)
    g = group((0, 1.35, .2), (0, 0, 0), .95); box(0, 0, .5, 1.0, .75, 1.0, 'gold', .2, par=g); cyl(0, -.4, .55, .2, .08, 'cyan', .02, (pi / 2, 0, 0), par=g); cyl(0, 0, 1.08, .16, .2, 'silver', .02, par=g)
    box(0, 0, 1.72, 1.35, 1.0, 1.05, 'gold', .3, par=g); box(0, -.47, 1.72, 1.02, .12, .66, 'pip', .06, par=g)
    for x in (-.25, .25): ball(x, -.54, 1.78, .13, 'cyan', (1, .4, 1.15), g)
    tube([(-.2, -.55, 1.53), (0, -.56, 1.48), (.2, -.55, 1.53)], .025, 'cyan', g)
    cyl(0, 0, 2.38, .035, .35, 'silver', .01, par=g); ball(0, 0, 2.6, .12, 'red', par=g)
    for s in (1, -1): cyl(s * .72, 0, 1.72, .2, .14, 'silver', .03, (0, pi / 2, 0), par=g); tube([(s * .5, 0, .85), (s * .86, -.3, .7), (s * .8, -.95, .45)], .12, 'silver', g); ball(s * .8, -1.0, .43, .18, 'gold', par=g)
def i_yarat():
    tabl(None, True)
    g = group((0, -1.75, .15), (radians(52), 0, 0)); cyl(0, 0, 0, .82, .2, 'gold', .05, par=g); cyl(0, 0, .08, .68, .1, 'green', .03, par=g); box(0, 0, .16, .82, .22, .12, 'white', .04, par=g); box(0, 0, .16, .22, .82, .12, 'white', .04, par=g)
def i_gumus():
    coin((0, 0, 0), m='silver')
def i_qizil(): coin((0, 0, 0))
def i_liqa():
    g = group(); prism([(-1.05, 1.05), (0, 1.32), (1.05, 1.05), (1.0, -.2), (.62, -.95), (0, -1.42), (-.62, -.95), (-1.0, -.2)], .24, 'gold', .08, g); prism([(-.84, .88), (0, 1.1), (.84, .88), (.8, -.14), (.5, -.78), (0, -1.16), (-.5, -.78), (-.8, -.14)], .1, 'nar', .03, g, (0, 0, .2))
    prism(star(.62, .27), .16, 'gold', .04, g, (0, .02, .28))
def i_telefon():
    for a, b, x, y, r in ((5, 5, 0, 0, 0), (5, 6, 1.52, 0, pi / 2), (5, 4, -1.52, 0, -pi / 2), (5, 0, 0, -2.03, 0), (3, 5, 0, 2.03, 0)): domino(a, b, (x, y, 0), (0, 0, r))
def i_yuzbir():
    domino(6, 6, (0, .1, 0), (0, 0, 0)); domino(1, 4, (-1.02, -.1, .02), (0, 0, .24)); domino(3, 5, (1.02, -.1, .02), (0, 0, -.24))
def spikes(items, m):
    """(kök, istiqamət, uzunluq, en) siyahısından küknar iynələri"""
    V, T = [], []
    for o, d, L, w in items:
        d = d.normalized(); a = d.orthogonal().normalized() * w; b = d.cross(a); k = len(V)
        V += [o + a, o - a * .5 + b * .87, o - a * .5 - b * .87, o + d * L]; T += [(k, k + 1, k + 3), (k + 1, k + 2, k + 3), (k + 2, k, k + 3)]
    me = bpy.data.meshes.new('n'); me.from_pydata(V, [], T); o = bpy.data.objects.new('n', me); bpy.context.collection.objects.link(o); return fin(o, m)
def twig(p, d, L, out, rnd, n=70, nl=.26, w=.016):
    """Budaq: iynələr ətrafa və irəli baxır, ucu bir az əyilir"""
    d = d.normalized(); u = d.orthogonal().normalized(); v = d.cross(u)
    for i in range(n):
        t = i / n; a = rnd.random() * 6.28; q = p + d * (L * t) + Vector((0, 0, -.18 * L * t * t)); out[0 if rnd.random() < .7 else 1 if rnd.random() < .8 else 2].append((q, d * .75 + (u * cos(a) + v * sin(a)) * .85, nl * (1.05 - t * .45) * (.8 + rnd.random() * .4), w))
def fir(out):
    M.update(fir=mat('fir', '#17763d', 0, .5, .2), fir2=mat('fir2', '#0b4b29', 0, .6), snow=mat('snow', '#f4f9ff', 0, .6))
    for o, m in zip(out, ('fir', 'fir2', 'snow')): spikes(o, m)
def bauble(p, r, m, par=None): ball(*p, r, m, par=par); cyl(p[0], p[1], p[2] + r, r * .28, r * .3, 'gold', .01, par=par)
def i_yolka():
    import random; rnd = random.Random(5); out = [[], [], []]; cyl(0, 0, .2, .16, .9, 'dark'); H = 3.5
    for k in range(13):
        t = k / 12; z = .55 + t * H; R = 1.5 * (1 - t) ** .85 + .12; n = max(4, int(17 * (1 - t)) + 3)
        for i in range(n): a = i / n * 2 * pi + k * .7; twig(Vector((0, 0, z + .12)), Vector((cos(a), sin(a), -.32 + t * .3)), R, out, rnd, int(24 + 62 * (1 - t)), .27)
    twig(Vector((0, 0, H + .3)), Vector((0, 0, 1)), .7, out, rnd, 60, .22); fir(out)
    for i in range(34):
        t = (i + .5) / 34; a = i * 2.4; R = 1.5 * (1 - t) ** .85 + .1; bauble((R * cos(a), R * sin(a), .42 + t * H - .1), .125 - t * .035, ('red', 'gold', 'teal', 'red', 'silver')[i % 5])
    for i in range(70): t = (i + .5) / 70; a = i * .62; R = (1.5 * (1 - t) ** .85 + .1) * 1.02; ball(R * cos(a), R * sin(a), .5 + t * H, .038, 'glow')
    prism(star(.36, .15), .12, 'glow', .03, None, (0, -.02, H + 1.12), (pi / 2, 0, 0))
    for x, y, w, m in ((-.9, -.95, .5, 'red'), (-.2, -1.35, .42, 'teal'), (.6, -1.15, .56, 'gold2'), (1.15, -.6, .4, 'red')): box(x, y, w * .4 - .2, w, w, w * .8, m, .03); box(x, y, w * .4 - .2, w * .2, w * 1.03, w * .83, 'gold', .01); box(x, y, w * .4 - .2, w * 1.03, w * .2, w * .83, 'gold', .01)
def i_budaq():
    import random; rnd = random.Random(9); out = [[], [], []]; C = Vector((2.2, 2.3, 0))
    for i in range(11):
        a = radians(182 + i * 9.2); L = (3.9, 3.3, 2.7, 2.3, 2.0, 1.9, 2.0, 2.4, 2.9, 3.5, 4.0)[i]; d = Vector((cos(a), sin(a), 0)); z = Vector((0, 0, rnd.random() * .5)); twig(C + z, d, L, out, rnd, 230, .36, .014)
        for k in range(3, 7):
            for sg in (1, -1): b = a + sg * .62; twig(C + z + d * L * k / 7.6, Vector((cos(b), sin(b), 0)), L * .3, out, rnd, 80, .3, .013)
    fir(out)
    for x, y, r, m in ((-.55, 1.45, .27, 'red'), (.5, .35, .3, 'gold'), (1.55, -.7, .26, 'red'), (.35, 1.75, .2, 'teal'), (1.35, .7, .22, 'silver')): bauble((x, y, .75), r, m)
    for i in range(26): a = radians(184 + i * 3.4); R = .7 + (i * .77) % 2.6; ball(2.2 + R * cos(a), 2.3 + R * sin(a), .62, .06, 'glow')
    for x, y, t in ((-.1, .95, .5), (1.0, -.25, -.4)):
        g = group((x, y, .7), (radians(70), t, 0), .3)
        for k in range(7):
            for j in range(8): a = j * pi / 4 + k * .4; o = ball(0, 0, 0, 1, 'wood', par=g); q = (1 - abs(k - 2.2) / 6) * .75; o.location = (q * cos(a), q * sin(a), k * .3 - 1); o.scale = (.3, .3, .1); o.rotation_euler = (0, .7, a)
def i_banner():
    M.update(floor=mat('floor', '#2a0610', 0, .22, .6)); box(0, 6, -.2, 60, 40, .1, 'floor', 0)
    P = [(6, 6, -4.6, .2, .2), (6, 4, -3.0, .35, 1.75), (4, 4, -1.45, .8, .5), (4, 1, .1, 1.35, 1.95), (1, 1, 1.6, 2.1, .6), (1, 5, 3.1, 2.8, 2.05), (5, 5, 4.6, 3.8, .7)]
    for a, b, x, y, r in P: domino(a, b, (x, y, 0), (0, 0, r))
    domino(6, 5, (1.7, -1.05, .52), (radians(20), radians(-8), .5), 1.05)
    for x, y, n in ((4.0, -.4, 5), (5.1, .5, 8), (3.1, -1.5, 2), (5.4, -1.3, 3)):
        for k in range(n): coin((x + .05 * sin(k * 2.1), y + .05 * cos(k * 1.7), -.1 + k * .125), (0, 0, k), 1.05)
    coin((2.9, .35, .3), (radians(62), 0, .5), 1.0)
F = (0, -.42, 1)    # demək olar üstdən
Q = (.62, -1, .72)  # dörddəüç
ICONS = dict(dominolar=(i_dominolar, F), oyun=(i_oyun, (0, -.25, 1)), arena=(i_arena, (0, -1, .62)), dostlar=(i_dostlar, (0, -1, .16)), vitrin=(i_vitrin, (.3, -1, .28)), profil=(i_profil, (0, -.3, 1)), kubok=(i_kubok, (.12, -1, .22)), tac=(i_tac, (0, -1, .42)),
             hediyye=(i_hediyye, (.62, -1, .62)), kitab=(i_kitab, (0, -.62, 1)), qapi=(i_qapi, (.16, -1, .34)), bot=(i_bot, (.4, -1, .62)), yarat=(i_yarat, (.0, -1, .82)), gumus=(i_gumus, (0, -.2, 1)), qizil=(i_qizil, (0, -.2, 1)), liqa=(i_liqa, (0, -.28, 1)), telefon=(i_telefon, (.25, -.6, 1)), yuzbir=(i_yuzbir, (0, -.5, 1)),
             yolka=(i_yolka, (0, -1, .12)), budaq=(i_budaq, (0, 0, 1)), banner=(i_banner, (.1, -1, .55)))
SIZE = dict(yolka=384, budaq=384, gumus=96, qizil=96, arena=192, dostlar=192, vitrin=192, profil=192, oyun=192)

def light(kind, loc, e, size, color):
    d = bpy.data.lights.new('l', 'AREA'); d.energy = e; d.size = size; d.color = lin(color)[:3]; o = bpy.data.objects.new('l', d); bpy.context.collection.objects.link(o); o.location = loc; o.rotation_euler = (-Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
def render(name):
    bpy.ops.wm.read_factory_settings(use_empty=True); M.clear(); mats(); build, d = ICONS[name]; build()
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; c = sc.cycles; c.samples = SAMPLES; c.use_denoising = True; c.max_bounces = 6; c.device = 'CPU'; sc.render.threads_mode = 'FIXED'; sc.render.threads = int(os.environ.get('THREADS', 4))
    bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get(); P = []
    for i in dg.object_instances:
        if i.object.type in ('MESH', 'CURVE'):
            for v in i.object.bound_box: P.append(i.matrix_world @ Vector(v))
    d = Vector(d).normalized(); cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam; q = d.to_track_quat('Z', 'Y'); cam.rotation_euler = q.to_euler(); cam.data.lens = 85
    inv = q.inverted(); L = [inv @ p for p in P]; lo = [min(p[i] for p in L) for i in range(3)]; hi = [max(p[i] for p in L) for i in range(3)]; mid = q @ Vector([(lo[i] + hi[i]) / 2 for i in range(3)]); R = max(hi[0] - lo[0], hi[1] - lo[1])
    cam.location = mid + d * (R / 2 * 85 / 18 * 1.12 + (hi[2] - lo[2]) / 2)
    # İşıqlar kamera istiqamətinə bağlıdır: isti əsas, soyuq doldurucu, arxadan qızıl haşiyə
    k = R / 3
    for loc, e, s, col in (((-3, 4, 5), 620, 3.2, '#fff0d8'), ((5, 0, 4), 210, 4, '#ffd0c4'), ((2.5, 5, -3.5), 700, 2.4, '#ffc06a'), ((-5, -2, 2), 130, 3, '#a8c8ff')):
        w = q @ Vector(loc) * k; light('A', w, e * k * k, s * k, col); bpy.context.collection.objects[-1].location = mid + w
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; n, l = w.node_tree.nodes, w.node_tree.links
    # Metalın əks etdirəcəyi studiya: yuxarı açıq, aşağı tünd nar rəngi
    bg = next(x for x in n if x.type == 'BACKGROUND'); t = n.new('ShaderNodeTexCoord'); s = n.new('ShaderNodeSeparateXYZ'); r = n.new('ShaderNodeValToRGB'); e = r.color_ramp.elements
    e[0].color = lin('#3a0c14'); e[0].position = .35; e[1].color = lin('#fff1d6'); e[1].position = .82; x = e.new(.56); x.color = lin('#a35a26')
    a = n.new('ShaderNodeMath'); a.operation = 'MULTIPLY_ADD'; a.inputs[1].default_value = .5; a.inputs[2].default_value = .5
    l.new(t.outputs['Generated'], s.inputs[0]); l.new(s.outputs['Z'], a.inputs[0]); l.new(a.outputs[0], r.inputs[0]); l.new(r.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = .75
    if name == 'banner':
        sc.render.resolution_x, sc.render.resolution_y = 1040, 520; cam.data.lens = 62; tgt = Vector((1.9, .5, .2)); cam.location = tgt + d * 13.5; cam.data.dof.use_dof = True; cam.data.dof.focus_distance = 13.2; cam.data.dof.aperture_fstop = .22
        for o in [o for o in sc.objects if o.type == 'LIGHT']: bpy.data.objects.remove(o)
        for loc, e, s, col in (((-6, 5, 7), 1500, 3, '#ffd9a0'), ((9, 4, 5), 900, 3, '#ff9a4a'), ((0, -7, 6), 260, 5, '#ffc7b0')): light('A', loc, e, s, col)
        bg.inputs[1].default_value = .22; f = os.path.join(tempfile.gettempdir(), 'ikon-banner.png'); sc.view_settings.view_transform = 'Standard'; sc.render.image_settings.file_format = 'PNG'; sc.render.filepath = f; bpy.ops.render.render(write_still=True)
        Image.open(f).convert('RGB').save(os.path.join(OUT, 'banner.webp'), quality=84, method=6); os.remove(f); print('OK', name, flush=True); return
    px = 512 if SIZE.get(name, 0) > 300 else 384; sc.render.resolution_x = sc.render.resolution_y = px; sc.render.film_transparent = True; sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
    sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'; f = os.path.join(tempfile.gettempdir(), f'ikon-{name}.png'); sc.render.filepath = f; bpy.ops.render.render(write_still=True)
    im = Image.open(f).convert('RGBA'); im = im.crop(im.getchannel('A').point(lambda v: 255 if v > 6 else 0).getbbox()); w = max(im.size); sq = Image.new('RGBA', (w, w)); sq.paste(im, ((w - im.width) // 2, (w - im.height) // 2))
    s = SIZE.get(name, 256); sq.resize((s, s), Image.LANCZOS).save(os.path.join(OUT, f'{name}.webp'), quality=88, method=6); os.remove(f); print('OK', name, flush=True)
for n in sys.argv[1:] or ICONS: render(n)
