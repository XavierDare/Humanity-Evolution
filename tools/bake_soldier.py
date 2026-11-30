"""Bake the owner's rigged Soldier (USDZ) and bullpup rifle (FBX) into one posed, decimated, vertex-coloured mesh
for the Marine Squad (src/render/assets/soldier.ts).

    pip install usd-core numpy pillow fast-simplification
    node tools/fbx-to-json.mjs "Bullpup Assault Rifle.fbx" rifle.json
    python3 tools/bake_soldier.py <unzipped usdz dir> <rifle textures dir> rifle.json src/render/assets/soldier.ts [preview.png]

Steps: two-bone IK lifts both arms from the T-pose into a rifle-ready hold, the skinned meshes are posed with linear
blend skinning, texture colours are sampled into vertex colours (the game is flat-shaded, no textures), each part is
decimated to about a tenth, and the rifle is scaled and placed between the hands.
"""
import base64, json, os, sys
import numpy as np
from PIL import Image
from pxr import Usd, UsdGeom, UsdSkel, UsdShade
import fast_simplification

usd_dir, rifle_tex_dir, rifle_json, out_ts = sys.argv[1:5]
preview = sys.argv[5] if len(sys.argv) > 5 else None
stage = Usd.Stage.Open(os.path.join(usd_dir, 'scene.usdc'))
skel = next(UsdSkel.Skeleton(p) for p in stage.Traverse() if p.GetTypeName() == 'Skeleton')
joints = [j for j in skel.GetJointsAttr().Get()]
names = [j.split('/')[-1] for j in joints]
J = {n: i for i, n in enumerate(names)}
parent = [-1] * len(joints)
for i, j in enumerate(joints):
    if '/' in j: parent[i] = joints.index(j.rsplit('/', 1)[0])
bind = np.array([np.array(m) for m in skel.GetBindTransformsAttr().Get()])   # world bind, row-vector convention
posed = bind.copy()
children = {i: [k for k in range(len(joints)) if parent[k] == i] for i in range(len(joints))}

def subtree(i):
    out, st = [], [i]
    while st:
        k = st.pop(); out.append(k); st.extend(children[k])
    return out

def rot_between(a, b):
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b)
    v = np.cross(a, b); c = float(np.dot(a, b)); s = np.linalg.norm(v)
    if s < 1e-8: return np.eye(3)
    k = v / s; K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
    return np.eye(3) + np.sin(np.arctan2(s, c)) * K + (1 - c) * (K @ K)

def rotate_subtree(i, R, pivot):
    # column-vector rotation R about pivot, applied to world matrices stored row-vector style
    M = np.eye(4); M[:3, :3] = R.T; M[3, :3] = pivot - pivot @ R.T
    for k in subtree(i): posed[k] = posed[k] @ M

pos = lambda i: posed[i][3, :3].copy()

def two_bone(sh, el, wr, target, pole):
    S, E, W = pos(sh), pos(el), pos(wr)
    a, b = np.linalg.norm(E - S), np.linalg.norm(W - E)
    d = target - S; L = min(np.linalg.norm(d), a + b - 1e-3); dn = d / np.linalg.norm(d)
    x = (a * a - b * b + L * L) / (2 * L); h = np.sqrt(max(a * a - x * x, 0))
    pn = pole - dn * np.dot(pole, dn); pn /= np.linalg.norm(pn)
    E2 = S + dn * x + pn * h
    rotate_subtree(sh, rot_between(E - S, E2 - S), S)
    E, W = pos(el), pos(wr)
    rotate_subtree(el, rot_between(W - E, (S + dn * L) - E), E)

# rifle-ready hold. Rifle model axes: muzzle +z, up +y; pistol grip and handguard points read off a side view.
GRIP, GUARD, RIFLE_LEN = np.array([0.35, 1.2, 1.6]), np.array([0.35, 3.0, 5.6]), 85.0
fwd = np.array([0.06, -0.14, 1.0]); fwd /= np.linalg.norm(fwd)             # pointing ahead, slightly low
up = np.array([0, 1.0, 0]); up -= fwd * np.dot(up, fwd); up /= np.linalg.norm(up)
side = np.cross(up, fwd)
Rm = np.stack([side, up, fwd])                                             # model x, y, z -> world
RH = np.array([-8.0, 116.0, 27.0])                                         # right wrist: grip at the chest
# the left hand goes where the handguard ends up (scale fixed below from the model length)
two_bone(J['n56'], J['n57'], J['n58'], RH, np.array([-0.6, -1.0, -0.2]))
rifle = json.load(open(rifle_json))
_RP = np.concatenate([np.array(m['pos']).reshape(-1, 3)[np.unique(m['idx'])] for m in rifle])
scale = RIFLE_LEN / (_RP[:, 2].max() - _RP[:, 2].min())
rh = (pos(J['n58']) + pos(J['n59'])) / 2                                   # palm of the trigger hand
LH = rh + ((GUARD - GRIP) * scale) @ Rm - (pos(J['n59']) - pos(J['n58'])) * 0.5
two_bone(J['n32'], J['n33'], J['n34'], LH, np.array([0.7, -1.0, -0.1]))
skin = np.array([np.linalg.inv(bind[i]) @ posed[i] for i in range(len(joints))])

def tex_sampler(path):
    im = np.asarray(Image.open(path).convert('RGB')).astype(np.float32)
    h, w = im.shape[:2]
    def sample(uv):
        x = np.clip((uv[:, 0] % 1.0) * (w - 1), 0, w - 1).astype(int)
        y = np.clip((1 - (uv[:, 1] % 1.0)) * (h - 1), 0, h - 1).astype(int)
        return im[y, x] / 255.0
    return sample

def material_texture(prim):
    mat = UsdShade.MaterialBindingAPI(prim).ComputeBoundMaterial()[0]
    for p in Usd.PrimRange(mat.GetPrim()):
        a = p.GetAttribute('inputs:file')
        if a and a.Get() and 'baseColor' in a.Get().path: return os.path.join(usd_dir, a.Get().path.replace('./', ''))
    return None

def decimate(P, F, C, keep):
    if len(F) * keep < 60: return P, F, C
    P2, F2 = fast_simplification.simplify(P.astype(np.float32), F.astype(np.int32), target_reduction=1 - keep)
    # carry colours over from the nearest original vertex
    C2 = np.empty((len(P2), 3), np.float32)
    for s in range(0, len(P2), 512):
        d = ((P2[s:s + 512, None, :] - P[None, :, :]) ** 2).sum(-1)
        C2[s:s + 512] = C[d.argmin(1)]
    return P2, F2, C2

parts = []   # (tag, P, F, C)
for prim in stage.Traverse():
    if prim.GetTypeName() != 'Mesh': continue
    name = prim.GetName()
    if name.startswith('default_'): continue
    m = UsdGeom.Mesh(prim)
    P = np.array(m.GetPointsAttr().Get(), np.float64)
    counts = np.array(m.GetFaceVertexCountsAttr().Get()); idx = np.array(m.GetFaceVertexIndicesAttr().Get())
    F, o = [], 0
    for c in counts:
        for k in range(1, c - 1): F.append((idx[o], idx[o + k], idx[o + k + 1]))
        o += c
    F = np.array(F)
    pv = UsdGeom.PrimvarsAPI(prim)
    gbv = pv.GetPrimvar('skel:geomBindTransform').Get()
    gb = np.array([[gbv[r][c] for c in range(4)] for r in range(4)]) if gbv is not None else np.eye(4)
    ji = np.array(pv.GetPrimvar('skel:jointIndices').Get()); jw = np.array(pv.GetPrimvar('skel:jointWeights').Get())
    k = pv.GetPrimvar('skel:jointIndices').GetElementSize()
    ji = ji.reshape(-1, k); jw = jw.reshape(-1, k)
    mj = UsdSkel.BindingAPI(prim).GetJointsAttr().Get()
    remap = np.array([joints.index(j) for j in mj]) if mj else np.arange(len(joints))
    Ph = np.c_[P, np.ones(len(P))] @ gb
    out = np.zeros((len(P), 3))
    for c in range(k):
        Mi = skin[remap[ji[:, c]]]
        out += jw[:, c:c + 1] * np.einsum('ni,nij->nj', Ph, Mi)[:, :3]
    st = np.array(pv.GetPrimvar('st0').Get()) if pv.GetPrimvar('st0') else None
    tex = material_texture(prim)
    C = tex_sampler(tex)(st) if (tex and st is not None and len(st) == len(P)) else np.full((len(P), 3), 0.5)
    tag = 1 if name.startswith('Tops') else 0
    keep = 0.075 if name.startswith('Body') else 0.1
    parts.append((tag, *decimate(out, F, C, keep)))
    print(name, len(F), '->', len(parts[-1][2]), file=sys.stderr)

# ---- rifle
tex_for = {'01___Default': 'mat0_c.jpg', '02___Default': 'mat1_c.jpg', '03___Default': 'mat2_c.jpg', '04___Default': 'mat3_c.jpg'}
rparts = []
for m in rifle:
    P = np.array(m['pos']).reshape(-1, 3); F = np.array(m['idx']).reshape(-1, 3)
    used = np.unique(F); remap = -np.ones(len(P), int); remap[used] = np.arange(len(used))
    P = P[used]; F = remap[F]
    uv = np.array(m['uv']).reshape(-1, 2)[used] if m['uv'] else None
    t = os.path.join(rifle_tex_dir, tex_for.get(m['material'], 'mat0_c.jpg'))
    C = tex_sampler(t)(uv) if uv is not None and os.path.exists(t) else np.full((len(P), 3), 0.25)
    rparts.append(decimate(P, F, C, 0.08))
for P, F, C in rparts:
    parts.append((2, ((P - GRIP) * scale) @ Rm + rh, F, C))

# ---- to game units: 0.36 tall, feet at 0, facing +x (game forward)
allP = np.concatenate([p[1] for p in parts])
h = allP[:, 1].max() - allP[:, 1].min(); s = 0.4 / h; ymin = allP[:, 1].min()
toGame = lambda P: np.c_[P[:, 2], P[:, 1] - ymin, -P[:, 0]] * s   # +z(front) -> +x, keep handedness
pos_all, col_all, idx_all, table = [], [], [], []
v0 = i0 = 0
for tag, P, F, C in parts:
    G = toGame(P)
    table.append({'tag': tag, 'v0': v0, 'vn': len(G), 'i0': i0, 'in': int(F.size)})
    pos_all.append(G); col_all.append(C); idx_all.append(F.reshape(-1))
    v0 += len(G); i0 += F.size
G = np.concatenate(pos_all); ext = np.abs(G).max(); Qs = 32767 / ext
pb = np.round(G * Qs).astype(np.int16).tobytes()
cb = np.clip(np.concatenate(col_all) * 255, 0, 255).astype(np.uint8).tobytes()
ib = np.concatenate(idx_all).astype(np.uint16).tobytes()
tris = sum(t['in'] for t in table) // 3
with open(out_ts, 'w') as f:
    f.write('// Generated by tools/bake_soldier.py from the Soldier and Bullpup Assault Rifle models supplied by the project owner.\n')
    f.write(f'// {len(table)} parts, {len(G)} vertices, {tris} triangles. tag 0 = soldier, 1 = top (owner tint), 2 = rifle.\n')
    f.write('export const SOLDIER = {\n')
    f.write(f'  scale: {1 / Qs},\n  parts: {json.dumps(table)},\n')
    f.write(f"  positions: '{base64.b64encode(pb).decode()}',\n  colors: '{base64.b64encode(cb).decode()}',\n  indices: '{base64.b64encode(ib).decode()}',\n}};\n")
print('verts', len(G), 'tris', tris, 'bytes', len(pb) + len(cb) + len(ib), file=sys.stderr)

if preview:   # quick orthographic side/front check
    import PIL.ImageDraw as D
    img = Image.new('RGB', (900, 480), (30, 34, 40)); d = D.Draw(img)
    for ox, ax in ((0, (0, 1)), (450, (2, 1))):
        for tag, P, F, C in parts:
            Gp = toGame(P)
            order = np.argsort(Gp[F].mean(1)[:, 2 if ax[0] == 0 else 0])
            for fi in order:
                tri = Gp[F[fi]]
                pts = [(ox + 225 + v[ax[0]] * 1100, 460 - v[ax[1]] * 1100) for v in tri]
                d.polygon(pts, fill=tuple(int(x * 255) for x in C[F[fi]].mean(0)))
    img.save(preview)
