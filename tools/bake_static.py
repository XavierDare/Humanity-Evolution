"""Bake static models (vehicles, props, trees...) supplied by the project owner into embedded, flat-shaded,
vertex-coloured meshes. Every source format goes through USD first (tools/to_usd.py converts .blend/.fbx with Blender).

    pip install usd-core numpy pillow fast-simplification scipy
    python3 tools/bake_static.py spec.json src/render/assets/<name>.ts EXPORT_NAME [preview_dir]

spec.json: {"models": [{
    "name": "tank", "usd": "path/scene.usdc",
    "bbox": [[x0,y0,z0],[x1,y1,z1]]   (optional: only meshes whose centre lies inside, in source world units)
    "include"/"exclude": ["substring", ...]   (optional: filter by prim path)
    "texture": "override.jpg"          (optional: one texture for every mesh)
    "textures": {"substring": "tex.jpg"} (optional: texture per mesh, matched on prim path)
    "tris": 2500, "fit": "length"|"height"|"width"|"max", "size": 0.55,
    "forward": "+x"|"-x"|"+z"|"-z",     (which source axis is the front; the game's front is +x)
    "tint": ["substring", ...]          (optional: faces of these meshes are tinted with the owner's colour)
    "rot": [x, y, z]                    (optional: extra rotation in degrees, for sources modelled lying down)
    "gamma": 0.6                        (optional: brighten a very dark source, colour ** gamma)
}]}

Colours are sampled from the base-colour texture at each triangle's corners and averaged, so every face gets one
flat colour: this suits the game's low-poly look and sidesteps UV seams. Decimation keeps the silhouette; each new
face takes the colour of the nearest original face.
"""
import base64, json, os, sys
import numpy as np
from PIL import Image
from pxr import Usd, UsdGeom, UsdShade, Sdf
import fast_simplification
from scipy.spatial import cKDTree

spec_path, out_ts, export_name = sys.argv[1:4]
preview_dir = sys.argv[4] if len(sys.argv) > 4 else None
spec = json.load(open(spec_path))
_tex_cache = {}

def load_tex(path):
    if path not in _tex_cache:
        im = Image.open(path).convert('RGB')
        if max(im.size) > 1024: im = im.resize((1024, 1024))
        _tex_cache[path] = np.asarray(im).astype(np.float32) / 255.0
    return _tex_cache[path]

def sample(tex, uv):
    h, w = tex.shape[:2]
    x = np.clip((uv[:, 0] % 1.0) * (w - 1), 0, w - 1).astype(int)
    y = np.clip((1 - (uv[:, 1] % 1.0)) * (h - 1), 0, h - 1).astype(int)
    return tex[y, x]

BAD = ('normal', 'rough', 'metal', 'occl', 'spec', 'gloss', 'emiss', 'height', 'bump', 'opacity', 'alpha')

def material_color(prim, stage_dir):
    """(texture path or None, constant colour)"""
    mat = UsdShade.MaterialBindingAPI(prim).ComputeBoundMaterial()[0]
    const = None
    if mat:
        files = []
        for p in Usd.PrimRange(mat.GetPrim()):
            a = p.GetAttribute('inputs:file')
            if a and a.Get():
                path = a.Get().resolvedPath or os.path.join(stage_dir, a.Get().path.lstrip('./'))
                files.append(path)
            for nm in ('inputs:diffuseColor', 'inputs:baseColor', 'inputs:base_color'):
                c = p.GetAttribute(nm)
                if c and c.Get() is not None and const is None:
                    try: const = np.array(c.Get(), np.float32)[:3]
                    except Exception: pass
        def find(f):
            if os.path.exists(f): return f
            stem = os.path.splitext(os.path.basename(f))[0].lower()
            for d in {os.path.dirname(f), os.path.join(stage_dir, 'textures'), stage_dir}:
                if os.path.isdir(d):
                    for g in os.listdir(d):
                        if os.path.splitext(g)[0].lower() == stem: return os.path.join(d, g)
            return None
        files = [x for x in (find(f) for f in files) if x]
        good = [f for f in files if not any(b in os.path.basename(f).lower() for b in BAD)]
        if good: return good[0], const
    dc = UsdGeom.PrimvarsAPI(prim).GetPrimvar('displayColor')
    if dc and dc.Get() is not None and len(dc.Get()):
        const = np.array(dc.Get()[0], np.float32)
    return None, const if const is not None else np.array([0.5, 0.5, 0.5], np.float32)

def uv_primvar(prim):
    pv = UsdGeom.PrimvarsAPI(prim)
    for p in pv.GetPrimvars():
        if p.GetTypeName().role == 'TextureCoordinate' or p.GetTypeName() in (Sdf.ValueTypeNames.TexCoord2fArray, Sdf.ValueTypeNames.Float2Array):
            return p
    return None

def load_model(m):
    stage = Usd.Stage.Open(m['usd'])
    stage_dir = os.path.dirname(m['usd'])
    mpu = UsdGeom.GetStageMetersPerUnit(stage)
    zup = UsdGeom.GetStageUpAxis(stage) == 'Z'
    xc = UsdGeom.XformCache()
    Ps, Fs, Cs, Tags, off = [], [], [], [], 0
    lo, hi = (np.array(m['bbox'][0]), np.array(m['bbox'][1])) if 'bbox' in m else (None, None)
    for prim in stage.Traverse():
        if prim.GetTypeName() != 'Mesh': continue
        path = str(prim.GetPath())
        if 'include' in m and not any(s in path for s in m['include']): continue
        if any(s in path for s in m.get('exclude', [])): continue
        if not UsdGeom.Imageable(prim).ComputeVisibility() == 'inherited': continue
        mesh = UsdGeom.Mesh(prim)
        P = np.array(mesh.GetPointsAttr().Get() or [], np.float64)
        if not len(P): continue
        M = np.array(xc.GetLocalToWorldTransform(prim))
        W = (np.c_[P, np.ones(len(P))] @ M)[:, :3]
        if lo is not None:
            c = (W.min(0) + W.max(0)) / 2
            if not (np.all(c >= lo) and np.all(c <= hi)): continue
        counts = np.array(mesh.GetFaceVertexCountsAttr().Get()); idx = np.array(mesh.GetFaceVertexIndicesAttr().Get())
        tri_v, tri_c, o = [], [], 0          # vertex indices and face-corner indices
        for cnt in counts:
            for k in range(1, cnt - 1):
                tri_v.append((idx[o], idx[o + k], idx[o + k + 1])); tri_c.append((o, o + k, o + k + 1))
            o += cnt
        if not tri_v: continue
        tri_v = np.array(tri_v); tri_c = np.array(tri_c)
        # per-face material: whole-mesh binding, or GeomSubsets (one mesh, several materials)
        tri_face = np.repeat(np.arange(len(counts)), np.maximum(counts - 2, 0))
        groups = [(prim, None)]
        subsets = UsdShade.MaterialBindingAPI(prim).GetMaterialBindSubsets()
        if subsets: groups = [(ss.GetPrim(), set(ss.GetIndicesAttr().Get() or [])) for ss in subsets]
        col = np.tile(np.array([0.5, 0.5, 0.5], np.float32), (len(tri_v), 1))
        uvp = uv_primvar(prim)
        uv = np.array(uvp.ComputeFlattened(), np.float32) if uvp is not None else None
        for gprim, faces in groups:
            tex_path, const = material_color(gprim, stage_dir)
            if m.get('texture'): tex_path = m['texture']
            for sub, tp in m.get('textures', {}).items():   # per-mesh texture overrides (OBJ packs without materials)
                if sub in path: tex_path = tp
            sel = np.ones(len(tri_v), bool) if faces is None else np.isin(tri_face, list(faces))
            col[sel] = const
            if tex_path and uv is not None:
                if uvp.GetInterpolation() == 'faceVarying' and len(uv) == len(idx): corners = uv[tri_c[sel]]
                elif len(uv) == len(P): corners = uv[tri_v[sel]]
                else: corners = None
                if corners is not None and len(corners):
                    tex = load_tex(tex_path)
                    cc = np.stack([sample(tex, corners[:, k]) for k in range(3)], 1)
                    col[sel] = (cc.sum(1) + sample(tex, corners.mean(1)) * 2) / 5
        # keep every triangle facing outward: USD meshes may be left-handed, and mirrored copies (negative scale)
        # reverse the winding again
        flip = (mesh.GetOrientationAttr().Get() == 'leftHanded') != (np.linalg.det(M[:3, :3]) < 0)
        if flip: tri_v = tri_v[:, [0, 2, 1]]
        Ps.append(W); Fs.append(tri_v + off); Cs.append(col); off += len(W)
        Tags.append(np.full(len(tri_v), 1 if any(s in path for s in m.get('tint', [])) else 0))
    if not Ps: raise SystemExit(f"{m['name']}: no meshes matched")
    P = np.concatenate(Ps) * mpu * 100; F = np.concatenate(Fs); C = np.concatenate(Cs); T = np.concatenate(Tags)
    if zup: P = np.c_[P[:, 0], P[:, 2], -P[:, 1]]
    if 'rot' in m:   # extra rotation in degrees [x, y, z] for sources modelled lying down
        for ax, deg in zip('xyz', m['rot']):
            if not deg: continue
            a = np.radians(deg); c, s_ = np.cos(a), np.sin(a)
            R = {'x': [[1, 0, 0], [0, c, -s_], [0, s_, c]], 'y': [[c, 0, s_], [0, 1, 0], [-s_, 0, c]], 'z': [[c, -s_, 0], [s_, c, 0], [0, 0, 1]]}[ax]
            P = P @ np.array(R).T
    return P, F, C, T

def weld(P, F, tol):
    key = np.round(P / tol).astype(np.int64)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    F2 = inv.reshape(-1)[F]
    ok = (F2[:, 0] != F2[:, 1]) & (F2[:, 1] != F2[:, 2]) & (F2[:, 0] != F2[:, 2])
    return P[first], F2, ok

def bake(m):
    P, F, C, T = load_model(m)
    size = P.max(0) - P.min(0)
    Pw, Fw, ok = weld(P, F, max(size) * 2e-4)
    Fw, C, T = Fw[ok], C[ok], T[ok]
    cent_orig = Pw[Fw].mean(1)
    target = m.get('tris', 2500)
    out = []
    for tag in (0, 1):
        sel = T == tag
        if not sel.any(): continue
        Fs = Fw[sel]
        used = np.unique(Fs); rm = -np.ones(len(Pw), int); rm[used] = np.arange(len(used))
        Ps, Fs2 = Pw[used], rm[Fs]
        share = max(40, int(target * sel.sum() / len(Fw)))
        if len(Fs2) > share:
            Ps, Fs2 = fast_simplification.simplify(Ps.astype(np.float32), Fs2.astype(np.int32), target_reduction=1 - share / len(Fs2))
            # fragmented meshes (many loose pieces) resist decimation: retry harder
            for agg in (9, 12, 16):
                if len(Fs2) <= share * 1.3: break
                Ps, Fs2 = fast_simplification.simplify(Ps.astype(np.float32), Fs2.astype(np.int32), target_reduction=1 - share / len(Fs2), agg=agg)
            if len(Fs2) > share * 1.3:   # still too many: drop the smallest faces
                a = np.linalg.norm(np.cross(Ps[Fs2[:, 1]] - Ps[Fs2[:, 0]], Ps[Fs2[:, 2]] - Ps[Fs2[:, 0]]), axis=1)
                Fs2 = Fs2[np.argsort(-a)[:share]]
        tree = cKDTree(cent_orig[sel])
        _, near = tree.query(Ps[Fs2].mean(1))
        out.append((tag, Ps[Fs2], C[sel][near]))          # (tag, tri corners [n,3,3], face colours)
    # orient: source forward -> +x, then fit and seat on y = 0
    fwd = m.get('forward', '+x')
    def orient(V):
        x, y, z = V[..., 0], V[..., 1], V[..., 2]
        if fwd == '+x': return np.stack([x, y, z], -1)
        if fwd == '-x': return np.stack([-x, y, -z], -1)
        if fwd == '+z': return np.stack([z, y, -x], -1)
        if fwd == '-z': return np.stack([-z, y, x], -1)
    out = [(t, orient(V), c) for t, V, c in out]
    allV = np.concatenate([V.reshape(-1, 3) for _, V, _ in out])
    lo, hi = allV.min(0), allV.max(0)
    dim = {'length': hi[0] - lo[0], 'height': hi[1] - lo[1], 'width': hi[2] - lo[2], 'max': max(hi - lo)}[m.get('fit', 'length')]
    s = m['size'] / dim
    shift = np.array([(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2])
    out = [(t, (V - shift) * s, c) for t, V, c in out]
    if 'gamma' in m:   # lift very dark source textures (colour ** gamma, gamma < 1 brightens shadows most)
        out = [(t, V, np.clip(c, 0, 1) ** m['gamma']) for t, V, c in out]
    return out

def encode(name, parts):
    V = np.concatenate([p[1].reshape(-1, 3) for p in parts])
    ext = np.abs(V).max(); Q = 32767 / ext
    table, pos, col, v0 = [], [], [], 0
    for tag, Vt, Ct in parts:
        n = Vt.shape[0] * 3
        table.append({'tag': int(tag), 'v0': v0, 'vn': n}); v0 += n
        pos.append(np.round(Vt.reshape(-1, 3) * Q).astype(np.int16))
        col.append(np.repeat(np.clip(Ct * 255, 0, 255).astype(np.uint8), 3, axis=0))
    pb = np.concatenate(pos).tobytes(); cb = np.concatenate(col).tobytes()
    print(f'{name}: {v0 // 3} tris, {len(pb) + len(cb)} bytes', file=sys.stderr)
    return {'scale': 1 / Q, 'parts': table, 'positions': base64.b64encode(pb).decode(), 'colors': base64.b64encode(cb).decode()}

def preview(name, parts, path, ang_deg=-40, label=None):
    if os.environ.get('PREVIEW_VIEWS') and label is None:
        # four side views: camera looking from +x, +z, -x, -z (the face visible in the '+x' tile is the front)
        tiles = []
        for a, lb in ((90, '+x'), (0, '+z'), (-90, '-x'), (180, '-z')):
            preview(name, parts, path, a, lb); tiles.append(Image.open(os.path.join(path, f'{name}.png')).copy())
        out = Image.new('RGB', (840, 600))
        for i, t in enumerate(tiles): out.paste(t, ((i % 2) * 420, (i // 2) * 300))
        out.save(os.path.join(path, f'{name}.png')); return
    from PIL import ImageDraw
    img = Image.new('RGB', (420, 300), (34, 38, 44)); d = ImageDraw.Draw(img)
    V = np.concatenate([p[1] for p in parts]); C = np.concatenate([p[2] for p in parts])
    ang = np.radians(ang_deg); R = np.array([[np.cos(ang), 0, -np.sin(ang)], [0, 1, 0], [np.sin(ang), 0, np.cos(ang)]])
    tl = np.radians(22); Tm = np.array([[1, 0, 0], [0, np.cos(tl), -np.sin(tl)], [0, np.sin(tl), np.cos(tl)]])
    W = V @ R.T @ Tm.T
    s = 300 / max(np.ptp(W[..., 0]), np.ptp(W[..., 1]) * 1.4, 1e-6)
    cx, cy = W[..., 0].mean(), W[..., 1].mean()
    light = np.array([0.3, 0.8, 0.5]); light /= np.linalg.norm(light)
    order = np.argsort(W[:, :, 2].mean(1))
    for i in order:
        a, b, c = V[i]; n = np.cross(b - a, c - a); ln = np.linalg.norm(n)
        sh = 0.45 + 0.55 * abs(np.dot(n / ln, light)) if ln > 0 else 0.6
        col = tuple(int(min(255, x * 255 * sh * 1.2)) for x in C[i])
        d.polygon([(210 + (p[0] - cx) * s, 150 - (p[1] - cy) * s) for p in W[i]], fill=col)
    d.text((6, 6), name + (f'  view from {label}' if label else '  (front = +x, toward lower right)'), fill=(255, 220, 120))
    img.save(os.path.join(path, f'{name}.png'))

result = {}
for m in spec['models']:
    parts = bake(m)
    result[m['name']] = encode(m['name'], parts)
    if preview_dir: preview(m['name'], parts, preview_dir)
with open(out_ts, 'w') as f:
    f.write(f'// Generated by tools/bake_static.py from models supplied by the project owner. Do not edit by hand.\n')
    f.write(f'// Flat-shaded, one colour per face. tag 0 = as modelled, tag 1 = owner-tinted.\n')
    f.write(f'export const {export_name}: Record<string, {{ scale: number; parts: {{ tag: number; v0: number; vn: number }}[]; positions: string; colors: string }}> = {json.dumps(result)};\n')
