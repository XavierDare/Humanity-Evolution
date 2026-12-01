"""Bake a rigged USD character (optionally holding a gun) into a posed, decimated, skinned, vertex-coloured mesh.
Generalises tools/bake_soldier.py so every infantry model shares one pipeline and one runtime loader.

    pip install usd-core numpy pillow fast-simplification scipy
    node tools/fbx-to-json.mjs gun.fbx gun.json
    python3 tools/bake_character.py config.json src/render/assets/<name>.ts EXPORT_NAME [preview.png]

config.json:
  usd            path to scene.usdc of the character (facing +z, y up)
  exclude        mesh-name substrings to drop (e.g. ground planes, eyes hidden in the head)
  tint           mesh-name substrings tinted with the owner's colour (tag 1)
  keep           {"substring": fraction, "*": fraction} decimation ratio per mesh
  height         game height of the finished figure (default 0.4)
  bones          [[name, parent|null, pivot joint, [extra joints]], ...] - the 15 game bones; unlisted joints fold
                 into their nearest mapped ancestor
  arms           {"R": [shoulder, elbow, wrist, palm], "L": [...]} joints for the IK hold (omit to keep the rest pose)
  rh             right-wrist target as fractions of body height [x, y, z] (character space: +z forward, -x right)
  gun            {"json": dump from fbx-to-json, "texture": base colour, "grip": [x,y,z], "guard": [x,y,z],
                  "length": cm, "keep": fraction, "muzzle": "+z"}
"""
import base64, json, os, sys
import numpy as np
from PIL import Image
from pxr import Usd, UsdGeom, UsdSkel, UsdShade
import fast_simplification
from scipy.spatial import cKDTree

cfg = json.load(open(sys.argv[1])); out_ts, export = sys.argv[2], sys.argv[3]
preview = sys.argv[4] if len(sys.argv) > 4 else None
usd_dir = os.path.dirname(cfg['usd'])
stage = Usd.Stage.Open(cfg['usd'])
skel = next(UsdSkel.Skeleton(p) for p in stage.Traverse() if p.GetTypeName() == 'Skeleton')
joints = list(skel.GetJointsAttr().Get())
names = [j.split('/')[-1] for j in joints]
J = {n: i for i, n in enumerate(names)}
parent = [joints.index(j.rsplit('/', 1)[0]) if '/' in j else -1 for j in joints]
children = {i: [k for k in range(len(joints)) if parent[k] == i] for i in range(len(joints))}
bind = np.array([np.array(m) for m in skel.GetBindTransformsAttr().Get()])
# some exporters leave unused joints with an empty bind: rebuild those from the rest pose (scaled to bind units)
q = UsdSkel.Cache().GetSkelQuery(skel)
rest = np.array([np.array(m) for m in q.ComputeJointWorldTransforms(UsdGeom.XformCache(), True)])
good = [i for i in range(len(joints)) if np.abs(bind[i][3, :3]).sum() > 1e-6 and np.abs(rest[i][3, :3]).sum() > 1e-6]
ratio = np.median([np.linalg.norm(bind[i][3, :3]) / max(1e-9, np.linalg.norm(rest[i][3, :3])) for i in good]) if good else 1
for i in range(len(joints)):
    if np.abs(bind[i][3, :3]).sum() < 1e-6 and np.abs(rest[i][3, :3]).sum() > 1e-6:
        bind[i] = rest[i].copy(); bind[i][3, :3] *= ratio
posed = bind.copy()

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
    M = np.eye(4); M[:3, :3] = R.T; M[3, :3] = pivot - pivot @ R.T
    for k in subtree(i): posed[k] = posed[k] @ M

pos = lambda i: posed[i][3, :3].copy()

def two_bone(sh, el, wr, target, pole):
    S, E, W = pos(sh), pos(el), pos(wr)
    a, b = np.linalg.norm(E - S), np.linalg.norm(W - E)
    d = target - S; L = min(np.linalg.norm(d), a + b - 1e-3 * (a + b)); dn = d / np.linalg.norm(d)
    x = (a * a - b * b + L * L) / (2 * L); h = np.sqrt(max(a * a - x * x, 0))
    pn = pole - dn * np.dot(pole, dn); pn /= np.linalg.norm(pn)
    E2 = S + dn * x + pn * h
    rotate_subtree(sh, rot_between(E - S, E2 - S), S)
    E, W = pos(el), pos(wr)
    rotate_subtree(el, rot_between(W - E, (S + dn * L) - E), E)

# ---- meshes (bind pose) to measure the figure
def mesh_prims():
    for prim in stage.Traverse():
        if prim.GetTypeName() != 'Mesh': continue
        if any(s in prim.GetName() for s in cfg.get('exclude', [])): continue
        if not prim.HasAPI(UsdSkel.BindingAPI): continue
        yield prim

def geom_bind(prim):
    pv = UsdGeom.PrimvarsAPI(prim)
    gbv = pv.GetPrimvar('skel:geomBindTransform').Get()
    return np.array([[gbv[r][c] for c in range(4)] for r in range(4)]) if gbv is not None else np.eye(4)

allP = np.concatenate([(np.c_[np.array(UsdGeom.Mesh(p).GetPointsAttr().Get()), np.ones(len(UsdGeom.Mesh(p).GetPointsAttr().Get()))] @ geom_bind(p))[:, :3] for p in mesh_prims()])
H = allP[:, 1].max() - allP[:, 1].min(); FOOT = allP[:, 1].min()

# ---- gun and the hold
gun = cfg.get('gun')
if gun:
    G = json.load(open(gun['json']))
    GP = np.concatenate([np.array(m['pos']).reshape(-1, 3)[np.unique(m['idx'])] for m in G])
    gscale = gun['length'] / 170.0 * H / (GP[:, 2].max() - GP[:, 2].min())     # gun length relative to a 170 cm soldier
    GRIP, GUARD = np.array(gun['grip'], float), np.array(gun['guard'], float)
    fwd = np.array([0.06, -0.14, 1.0]); fwd /= np.linalg.norm(fwd)
    up = np.array([0, 1.0, 0]); up -= fwd * np.dot(up, fwd); up /= np.linalg.norm(up)
    Rm = np.stack([np.cross(up, fwd), up, fwd])
if 'arms' in cfg:
    R_, L_ = cfg['arms']['R'], cfg['arms']['L']
    RH = np.array(cfg['rh'], float) * H + np.array([0, FOOT, 0])
    two_bone(J[R_[0]], J[R_[1]], J[R_[2]], RH, np.array([-0.6, -1.0, -0.2]))
    rh = (pos(J[R_[2]]) + pos(J[R_[3]])) / 2
    if gun:
        LH = rh + ((GUARD - GRIP) * gscale) @ Rm - (pos(J[R_[3]]) - pos(J[R_[2]])) * 0.5
    else:
        LH = rh + np.array([4, 4, 14]) * H / 170
    two_bone(J[L_[0]], J[L_[1]], J[L_[2]], LH, np.array([0.7, -1.0, -0.1]))
skin = np.array([np.linalg.inv(bind[i]) @ posed[i] for i in range(len(joints))])

# ---- reduced skeleton
BONES = cfg['bones']
BI = {b[0]: i for i, b in enumerate(BONES)}
explicit = {}
for bi, (_, _, pivot, extra) in enumerate(BONES):
    for n in [pivot, *extra]: explicit[J[n]] = bi
joint_bone = np.zeros(len(joints), int)
for k in range(len(joints)):
    a = k
    while a >= 0 and a not in explicit: a = parent[a]
    joint_bone[k] = explicit.get(a, 0)

def tex_sampler(path):
    im = Image.open(path).convert('RGB')
    if max(im.size) > 1024: im = im.resize((1024, 1024))
    im = np.asarray(im).astype(np.float32) / 255
    h, w = im.shape[:2]
    def sample(uv):
        x = np.clip((uv[:, 0] % 1.0) * (w - 1), 0, w - 1).astype(int)
        y = np.clip((1 - (uv[:, 1] % 1.0)) * (h - 1), 0, h - 1).astype(int)
        return im[y, x]
    return sample

BAD = ('normal', 'rough', 'metal', 'occl', 'spec', 'gloss', 'emiss', 'height', 'bump')
def material_texture(prim):
    mat = UsdShade.MaterialBindingAPI(prim).ComputeBoundMaterial()[0]
    if not mat: return None
    for p in Usd.PrimRange(mat.GetPrim()):
        a = p.GetAttribute('inputs:file')
        if a and a.Get():
            f = os.path.join(usd_dir, a.Get().path.replace('./', ''))
            if os.path.exists(f) and not any(b in os.path.basename(f).lower() for b in BAD): return f
    return None

def decimate(P, F, attrs, keep):
    if len(F) * keep < 60: return P, F, attrs
    P2, F2 = fast_simplification.simplify(P.astype(np.float32), F.astype(np.int32), target_reduction=1 - keep)
    _, n = cKDTree(P).query(P2)
    return P2, F2, [a[n] for a in attrs]

def weld(P, F, attrs, tol):
    key = np.round(P / tol).astype(np.int64)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    F2 = inv.reshape(-1)[F]
    F2 = F2[(F2[:, 0] != F2[:, 1]) & (F2[:, 1] != F2[:, 2]) & (F2[:, 0] != F2[:, 2])]
    return P[first], F2, [a[first] for a in attrs]

keep_cfg = cfg.get('keep', {'*': 0.1})
parts = []
for prim in mesh_prims():
    name = prim.GetName()
    m = UsdGeom.Mesh(prim)
    P = np.array(m.GetPointsAttr().Get(), np.float64)
    counts = np.array(m.GetFaceVertexCountsAttr().Get()); idx = np.array(m.GetFaceVertexIndicesAttr().Get())
    F, o = [], 0
    for c in counts:
        for k in range(1, c - 1): F.append((idx[o], idx[o + k], idx[o + k + 1]))
        o += c
    F = np.array(F)
    pv = UsdGeom.PrimvarsAPI(prim)
    ji = np.array(pv.GetPrimvar('skel:jointIndices').Get()); jw = np.array(pv.GetPrimvar('skel:jointWeights').Get())
    k = pv.GetPrimvar('skel:jointIndices').GetElementSize()
    ji = ji.reshape(-1, k); jw = jw.reshape(-1, k)
    mj = UsdSkel.BindingAPI(prim).GetJointsAttr().Get()
    remap = np.array([joints.index(j) for j in mj]) if mj else np.arange(len(joints))
    if len(ji) == 1 and len(P) > 1: ji = np.repeat(ji, len(P), 0); jw = np.repeat(jw, len(P), 0)   # constant binding
    Ph = np.c_[P, np.ones(len(P))] @ geom_bind(prim)
    out = np.zeros((len(P), 3))
    for c in range(k):
        out += jw[:, c:c + 1] * np.einsum('ni,nij->nj', Ph, skin[remap[ji[:, c]]])[:, :3]
    uvp = next((p for p in pv.GetPrimvars() if p.GetTypeName().role == 'TextureCoordinate'), None)
    st = np.array(uvp.ComputeFlattened()) if uvp is not None else None
    tex = material_texture(prim)
    C = tex_sampler(tex)(st) if (tex and st is not None and len(st) == len(P)) else np.full((len(P), 3), 0.55)
    W = np.zeros((len(P), len(BONES)))
    for c in range(k): np.add.at(W, (np.arange(len(P)), joint_bone[remap[ji[:, c]]]), jw[:, c])
    keep = next((v for s, v in keep_cfg.items() if s != '*' and s in name), keep_cfg.get('*', 0.1))
    tag = 1 if any(s in name for s in cfg.get('tint', [])) else 0
    P2, F2, (C2, W2) = decimate(out, F, [C, W], keep)
    parts.append((tag, P2, F2, C2, W2))
    print(name, len(F), '->', len(F2), file=sys.stderr)

if gun:
    tex = tex_sampler(gun['texture'])
    Ps, Fs, Cs, off = [], [], [], 0
    for m in G:
        P = np.array(m['pos']).reshape(-1, 3); F = np.array(m['idx']).reshape(-1, 3)
        used = np.unique(F); rm = -np.ones(len(P), int); rm[used] = np.arange(len(used))
        uv = np.array(m['uv']).reshape(-1, 2)[used] if m['uv'] else None
        Ps.append(P[used]); Fs.append(rm[F] + off); Cs.append(tex(uv) if uv is not None else np.full((len(used), 3), 0.3)); off += len(used)
    RP, RF, (RC,) = weld(np.concatenate(Ps), np.concatenate(Fs), [np.concatenate(Cs)], (GP.max(0) - GP.min(0)).max() * 6e-4)
    RP, RF, (RC,) = decimate(RP, RF, [RC], gun.get('keep', 0.1))
    RW = np.zeros((len(RP), len(BONES))); RW[:, BI['handR']] = 1
    parts.append((2, ((RP - GRIP) * gscale) @ Rm + rh, RF, RC, RW))
    print('gun', len(RF), 'tris', file=sys.stderr)

# ---- to game units: feet at 0, facing +x
allP = np.concatenate([p[1] for p in parts])
s = cfg.get('height', 0.4) / (allP[:, 1].max() - allP[:, 1].min()); ymin = allP[:, 1].min()
toGame = lambda P: np.c_[P[:, 2], P[:, 1] - ymin, -P[:, 0]] * s
bones_out = [{'name': b[0], 'parent': BI[b[1]] if b[1] else -1, 'pos': [round(float(v), 5) for v in toGame(pos(J[b[2]])[None])[0]]} for b in BONES]
pos_all, col_all, idx_all, sk_i, sk_w, table = [], [], [], [], [], []
v0 = i0 = 0
for tag, P, F, C, W in parts:
    Gp = toGame(P)
    top = np.argsort(-W, axis=1)[:, :4]
    tw = np.take_along_axis(W, top, 1); tw = tw / np.maximum(tw.sum(1, keepdims=True), 1e-9)
    table.append({'tag': tag, 'v0': v0, 'vn': len(Gp), 'i0': i0, 'in': int(F.size)})
    pos_all.append(Gp); col_all.append(C); idx_all.append(F.reshape(-1)); sk_i.append(top); sk_w.append(tw)
    v0 += len(Gp); i0 += F.size
Gp = np.concatenate(pos_all); Qs = 32767 / np.abs(Gp).max()
b64 = lambda a: base64.b64encode(a.tobytes()).decode()
pb = np.round(Gp * Qs).astype(np.int16); cb = np.clip(np.concatenate(col_all) * 255, 0, 255).astype(np.uint8)
ib = np.concatenate(idx_all).astype(np.uint16)
si = np.concatenate(sk_i).astype(np.uint8); sw = np.round(np.concatenate(sk_w) * 255).astype(np.uint8)
tris = sum(t['in'] for t in table) // 3
with open(out_ts, 'w') as f:
    f.write(f'// Generated by tools/bake_character.py from models supplied by the project owner. Do not edit by hand.\n')
    f.write(f'// {len(table)} parts, {len(Gp)} vertices, {tris} triangles, {len(BONES)} bones. tag 0 = figure, 1 = owner tint, 2 = weapon.\n')
    f.write(f'export const {export} = {{\n  scale: {1 / Qs},\n  bones: {json.dumps(bones_out)},\n  parts: {json.dumps(table)},\n')
    f.write(f"  positions: '{b64(pb)}',\n  colors: '{b64(cb)}',\n  indices: '{b64(ib)}',\n  skinIndex: '{b64(si)}',\n  skinWeight: '{b64(sw)}',\n}};\n")
print(export, 'verts', len(Gp), 'tris', tris, 'bytes', pb.nbytes + cb.nbytes + ib.nbytes + si.nbytes + sw.nbytes, file=sys.stderr)

if preview:
    import PIL.ImageDraw as D
    img = Image.new('RGB', (900, 480), (30, 34, 40)); d = D.Draw(img)
    for ox, ax in ((0, (0, 1)), (450, (2, 1))):
        for tag, P, F, C, W in parts:
            Gq = toGame(P)
            for fi in np.argsort(Gq[F].mean(1)[:, 2 if ax[0] == 0 else 0]):
                d.polygon([(ox + 225 + v[ax[0]] * 1000, 460 - v[ax[1]] * 1000) for v in Gq[F[fi]]], fill=tuple(int(x * 255) for x in C[F[fi]].mean(0)))
    img.save(preview)
