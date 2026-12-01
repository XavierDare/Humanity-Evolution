"""Bake the owner's rigged Soldier (USDZ) and bullpup rifle (FBX) into one posed, decimated, vertex-coloured mesh
for the Marine Squad (src/render/assets/soldier.ts).

    pip install usd-core numpy pillow fast-simplification
    node tools/fbx-to-json.mjs "Bullpup Assault Rifle.fbx" rifle.json
    python3 tools/bake_soldier.py <unzipped usdz dir> <rifle textures dir> rifle.json src/render/assets/soldier.ts [preview.png]

Steps: two-bone IK lifts both arms from the T-pose into a rifle-ready hold, the skinned meshes are posed with linear
blend skinning, texture colours are sampled into vertex colours (the game is flat-shaded, no textures), each part is
decimated, and the rifle (welded into one solid mesh first) is placed between the hands. The 52-joint rig is reduced
to 16 bones and the posed result is exported as the bind pose, with skin weights, so the game can swing the limbs.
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

# ---- reduced skeleton: every original joint folds into one of these bones (fingers into the hand, etc.)
BONES = [  # name, parent, original joint that gives its pivot, original joints it absorbs
    ('hips', None, 'n22', ['n22']), ('spine', 'hips', 'n24', ['n23', 'n24', 'n25', 'n31', 'n55']), ('head', 'spine', 'n26', ['n26', 'n27']),
    ('upperL', 'spine', 'n32', ['n32']), ('foreL', 'upperL', 'n33', ['n33']), ('handL', 'foreL', 'n34', ['n34']),
    ('upperR', 'spine', 'n56', ['n56']), ('foreR', 'upperR', 'n57', ['n57']), ('handR', 'foreR', 'n58', ['n58']),
    ('thighR', 'hips', 'n79', ['n79']), ('shinR', 'thighR', 'n80', ['n80']), ('footR', 'shinR', 'n81', ['n81', 'n82']),
    ('thighL', 'hips', 'n84', ['n84']), ('shinL', 'thighL', 'n85', ['n85']), ('footL', 'shinL', 'n86', ['n86', 'n87']),
]
BI = {b[0]: i for i, b in enumerate(BONES)}
joint_bone = np.zeros(len(joints), int)
for bi, (_, _, _, absorbs) in enumerate(BONES):
    for n in absorbs:
        for k in subtree(J[n]):
            joint_bone[k] = bi
for bi, (_, _, _, absorbs) in enumerate(BONES):   # re-assert direct joints (subtrees above overlap)
    for n in absorbs: joint_bone[J[n]] = bi

def bone_weights(jidx, jw):
    W = np.zeros((len(jidx), len(BONES)))
    for c in range(jidx.shape[1]):
        np.add.at(W, (np.arange(len(jidx)), joint_bone[jidx[:, c]]), jw[:, c])
    return W

def nearest(P2, P):
    out = np.empty(len(P2), int)
    for s0 in range(0, len(P2), 512):
        d = ((P2[s0:s0 + 512, None, :] - P[None, :, :]) ** 2).sum(-1)
        out[s0:s0 + 512] = d.argmin(1)
    return out

def decimate(P, F, attrs, keep):
    if len(F) * keep < 60: return P, F, attrs
    P2, F2 = fast_simplification.simplify(P.astype(np.float32), F.astype(np.int32), target_reduction=1 - keep)
    n = nearest(P2, P)   # carry colours and weights over from the nearest original vertex
    return P2, F2, [a[n] for a in attrs]

def weld(P, F, attrs, tol):
    key = np.round(P / tol).astype(np.int64)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    F2 = inv.reshape(-1)[F]
    F2 = F2[(F2[:, 0] != F2[:, 1]) & (F2[:, 1] != F2[:, 2]) & (F2[:, 0] != F2[:, 2])]
    return P[first], F2, [a[first] for a in attrs]

parts = []   # (tag, P, F, C, W)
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
    W = bone_weights(remap[ji], jw)
    tag = 1 if name.startswith('Tops') else 0
    keep = 0.075 if name.startswith('Body') else 0.1
    P2, F2, (C2, W2) = decimate(out, F, [C, W], keep)
    parts.append((tag, P2, F2, C2, W2))
    print(name, len(F), '->', len(F2), file=sys.stderr)

# ---- rifle: all pieces merged and welded into ONE solid mesh before decimating (the FBX splits every UV seam)
tex_for = {'01___Default': 'mat0_c.jpg', '02___Default': 'mat1_c.jpg', '03___Default': 'mat2_c.jpg', '04___Default': 'mat3_c.jpg'}
RPs, RFs, RCs, off = [], [], [], 0
for m in rifle:
    P = np.array(m['pos']).reshape(-1, 3); F = np.array(m['idx']).reshape(-1, 3)
    used = np.unique(F); rm = -np.ones(len(P), int); rm[used] = np.arange(len(used))
    P = P[used]; F = rm[F]
    uv = np.array(m['uv']).reshape(-1, 2)[used] if m['uv'] else None
    t = os.path.join(rifle_tex_dir, tex_for.get(m['material'], 'mat0_c.jpg'))
    C = tex_sampler(t)(uv) if uv is not None and os.path.exists(t) else np.full((len(P), 3), 0.25)
    RPs.append(P); RFs.append(F + off); RCs.append(C); off += len(P)
RP, RF, (RC,) = weld(np.concatenate(RPs), np.concatenate(RFs), [np.concatenate(RCs)], 0.01)
print('rifle welded', off, '->', len(RP), 'verts', len(RF), 'tris', file=sys.stderr)
RP, RF, (RC,) = decimate(RP, RF, [RC], 0.12)
RW = np.zeros((len(RP), len(BONES))); RW[:, BI['handR']] = 1           # the rifle rides on the trigger hand
parts.append((2, ((RP - GRIP) * scale) @ Rm + rh, RF, RC, RW))
print('rifle', len(RF), 'tris', file=sys.stderr)

# ---- to game units: 0.4 tall, feet at 0, facing +x (game forward)
allP = np.concatenate([p[1] for p in parts])
h = allP[:, 1].max() - allP[:, 1].min(); s = 0.4 / h; ymin = allP[:, 1].min()
toGame = lambda P: np.c_[P[:, 2], P[:, 1] - ymin, -P[:, 0]] * s   # +z(front) -> +x, keep handedness
bones_out = [{'name': b[0], 'parent': BI[b[1]] if b[1] else -1, 'pos': [round(float(v), 5) for v in toGame(pos(J[b[2]])[None])[0]]} for b in BONES]
pos_all, col_all, idx_all, sk_i, sk_w, table = [], [], [], [], [], []
v0 = i0 = 0
for tag, P, F, C, W in parts:
    G = toGame(P)
    top = np.argsort(-W, axis=1)[:, :4]
    tw = np.take_along_axis(W, top, 1); tw = tw / np.maximum(tw.sum(1, keepdims=True), 1e-9)
    table.append({'tag': tag, 'v0': v0, 'vn': len(G), 'i0': i0, 'in': int(F.size)})
    pos_all.append(G); col_all.append(C); idx_all.append(F.reshape(-1)); sk_i.append(top); sk_w.append(tw)
    v0 += len(G); i0 += F.size
G = np.concatenate(pos_all); ext = np.abs(G).max(); Qs = 32767 / ext
b64 = lambda a: base64.b64encode(a.tobytes()).decode()
pb = np.round(G * Qs).astype(np.int16)
cb = np.clip(np.concatenate(col_all) * 255, 0, 255).astype(np.uint8)
ib = np.concatenate(idx_all).astype(np.uint16)
si = np.concatenate(sk_i).astype(np.uint8); sw = np.round(np.concatenate(sk_w) * 255).astype(np.uint8)
tris = sum(t['in'] for t in table) // 3
with open(out_ts, 'w') as f:
    f.write('// Generated by tools/bake_soldier.py from the Soldier and Bullpup Assault Rifle models supplied by the project owner.\n')
    f.write(f'// {len(table)} parts, {len(G)} vertices, {tris} triangles, {len(BONES)} bones. tag 0 = soldier, 1 = top (owner tint), 2 = rifle.\n')
    f.write('export const SOLDIER = {\n')
    f.write(f'  scale: {1 / Qs},\n  bones: {json.dumps(bones_out)},\n  parts: {json.dumps(table)},\n')
    f.write(f"  positions: '{b64(pb)}',\n  colors: '{b64(cb)}',\n  indices: '{b64(ib)}',\n  skinIndex: '{b64(si)}',\n  skinWeight: '{b64(sw)}',\n}};\n")
print('verts', len(G), 'tris', tris, 'bytes', pb.nbytes + cb.nbytes + ib.nbytes + si.nbytes + sw.nbytes, file=sys.stderr)

if preview:   # quick orthographic side/front check
    import PIL.ImageDraw as D
    img = Image.new('RGB', (900, 480), (30, 34, 40)); d = D.Draw(img)
    for ox, ax in ((0, (0, 1)), (450, (2, 1))):
        for tag, P, F, C, W in parts:
            Gp = toGame(P)
            order = np.argsort(Gp[F].mean(1)[:, 2 if ax[0] == 0 else 0])
            for fi in order:
                tri = Gp[F[fi]]
                pts = [(ox + 225 + v[ax[0]] * 1100, 460 - v[ax[1]] * 1100) for v in tri]
                d.polygon(pts, fill=tuple(int(x * 255) for x in C[F[fi]].mean(0)))
    img.save(preview)
