"""Sculpt a little travelling goblin as an unlabelled, unrigged GLB.

Nothing here is used in the fit. Pass --compact for the Game example.
Requires numpy, scipy, scikit-image and trimesh. The compact version uses fast-simplification.
"""

import json
import struct
import sys
from pathlib import Path

import numpy as np
import trimesh as tm
from scipy.spatial.transform import Rotation
from skimage.measure import marching_cubes

compact = "--compact" in sys.argv
skin = "86bd65"
leaf = "43855c"
shade = "295343"
inner = "be795e"
umber = "613c3a"
dark = "342b35"
shoe = "623b32"
wine = "8c334b"
rust = "c4513a"
warm = "ed8550"
clay = "a15d39"
gold = "efb74d"
linen = "ffe9af"
cloth = "2b4b58"
night = "212537"
parts = []


def color(c):
    return (np.array(list(bytes.fromhex(c))) / 255) ** 2.2


def add(mesh, c):
    parts.append((mesh, np.broadcast_to(color(c) if isinstance(c, str) else c, mesh.vertices.shape)))


def ball(center, radii, c, turn=(0, 0, 0), sub=2):
    m = tm.creation.icosphere(subdivisions=max(1, sub - 1) if compact else sub)
    m.vertices = Rotation.from_euler("xyz", turn, degrees=True).apply(m.vertices * radii) + center
    add(m, c)


def pipe(points, radii, c, sides=12):
    path = np.array(points, float)
    radii = np.broadcast_to(np.asarray(radii), (len(points),))
    last = [0, 0, 1]
    rings = []
    for i, tangent in enumerate(np.gradient(path, axis=0)):
        tangent /= np.linalg.norm(tangent)
        u = np.cross(tangent, last)
        if np.linalg.norm(u) < 0.0001:
            u = np.cross(tangent, [0, 1, 0])
        u /= np.linalg.norm(u)
        last = np.cross(u, tangent)
        rings.append(
            [path[i] + radii[i] * (np.cos(t) * u + np.sin(t) * last) for t in np.arange(sides) * 2 * np.pi / sides]
        )
    wrap(rings, c)


def wrap(rings, c):
    n = len(rings[0])
    f = []
    for j in range(len(rings) - 1):
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n
            f.extend([[a, b, a + n], [a + n, b, b + n]])
    last = n * (len(rings) - 1)
    for i in range(1, n - 1):
        f.extend([[0, i + 1, i], [last, last + i, last + i + 1]])
    m = tm.Trimesh(np.reshape(rings, (-1, 3)), f, process=False)
    if m.volume < 0:
        m.invert()
    add(m, c)


def band(rows, c, x=0, z=0, slope=0, sides=36):
    if compact:
        sides = min(sides, 20)
    wrap(
        [
            [
                (x + a * np.cos(t), y + slope * a * np.cos(t), z + b * np.sin(t))
                for t in np.arange(sides) * 2 * np.pi / sides
            ]
            for y, a, b in rows
        ],
        c,
    )


def torus(center, radius, width, c, turn=(0, 0, 0)):
    m = tm.creation.torus(radius, width, major_sections=20 if compact else 32, minor_sections=6 if compact else 8)
    m.vertices = Rotation.from_euler("xyz", turn, degrees=True).apply(m.vertices) + center
    add(m, c)


# One joined surface for the body, including the limbs, large ears and nose.
step = 0.012
lo = np.array([-0.70, -0.06, -0.38])
field = np.full(tuple(np.ceil([1.4 / step, 1.91 / step, 0.88 / step]).astype(int)), 10.0, dtype="f")
paint = np.zeros(field.shape + (3,), "f")


def form(a, b, r, c, k=0.03, aspect=(1, 1, 1)):
    a, b = np.array(a), np.array(b)
    aspect = np.array(aspect)
    rim = (max(r) + k + 2 * step) * aspect
    start = np.maximum(np.floor((np.minimum(a, b) - rim - lo) / step).astype(int), 0)
    end = np.minimum(np.ceil((np.maximum(a, b) + rim - lo) / step).astype(int), field.shape)
    sl = tuple(slice(i, j) for i, j in zip(start, end))
    p = (np.moveaxis(np.indices(end - start, dtype="f"), 0, -1) * step + (start * step + lo - a)) / aspect
    v = (b - a) / aspect
    t = np.clip((p @ v) / max(1.0e-8, v @ v), 0, 1)
    d = np.linalg.norm(p - t[..., None] * v, axis=-1) - (r[0] + t * (r[1] - r[0]))
    h = np.clip(0.5 + 0.5 * (field[sl] - d) / k, 0, 1)
    field[sl] += (d - field[sl]) * h - k * h * (1 - h)
    paint[sl] += (color(c) - paint[sl]) * h[..., None]


def ell(p, r, c, k=0.03):
    form(p, p, (min(r),) * 2, c, k, np.array(r) / min(r))


ell([0, 0.687, 0], [0.219, 0.16, 0.166], cloth)
form([0, 0.72, 0], [0, 1, 0], [0.169, 0.185], cloth, 0.04, (1.24, 1, 0.9))
ell([0, 0.826, 0.029], [0.221, 0.23, 0.186], cloth)
form([0, 1.03, 0], [0, 1.27, 0.055], [0.122, 0.131], leaf)
ell([0, 1.411, 0.035], [0.276, 0.257, 0.238], skin, 0.05)
ell([0, 1.292, 0.112], [0.214, 0.169, 0.202], skin, 0.048)
ell([0, 1.28, 0.24], [0.158, 0.087, 0.099], skin, 0.05)
ell([0, 1.218, 0.202], [0.156, 0.075, 0.11], skin, 0.055)
form([0, 1.48, 0.237], [0, 1.358, 0.333], [0.036, 0.061], skin, 0.029)
for s in (-1, 1):
    ell([s * 0.137, 1.348, 0.222], [0.096, 0.068, 0.067], skin)
    form([s * 0.231, 1.401, 0], [s * 0.53, 1.596, -0.048], [0.114, 0.01], skin, 0.046, (1, 1, 0.55))
    form([s * 0.26, 1.392, 0], [s * 0.35, 1.472, -0.013], [0.091, 0.068], skin, 0.033, (1, 1, 0.66))
    form([s * 0.06, 1.43, 0.223], [s * 0.193, 1.51, 0.174], [0.055, 0.044], skin, 0.028)
    form([s * 0.107, 0.645, 0.005], [s * 0.165, 0.355, 0.047], [0.11, 0.086], cloth, 0.037)
    form([s * 0.165, 0.355, 0.047], [s * 0.173, 0.122, 0.005], [0.085, 0.067], cloth)
    form([s * 0.165, 0.22, 0.019], [s * 0.174, 0.079, 0], [0.088, 0.078], shoe, 0.014)
    form([s * 0.172, 0.09, -0.025], [s * 0.188, 0.074, 0.156], [0.094, 0.105], shoe, 0.015, (1, 0.69, 1))
    form([s * 0.17, 1.061, 0.003], [s * 0.282, 1.032, 0], [0.112, 0.1], cloth, 0.045)
    form([s * 0.28, 1.03, 0], [s * 0.367, 0.81, -0.008], [0.093, 0.07], skin, 0.024)
    form([s * 0.367, 0.81, -0.008], [s * 0.423, 0.622, 0.061], [0.078, 0.058], skin, 0.023)
    ell([s * 0.429, 0.556, 0.086], [0.087, 0.103, 0.089], skin, 0.021)
    for j in range(3):
        form(
            [s * (0.399 + j * 0.036), 0.551, 0.123],
            [s * (0.40 + j * 0.04), 0.479 + j * 0.007, 0.113],
            [0.033, 0.027],
            skin,
            0.011,
        )
    form([s * 0.393, 0.584, 0.105], [s * 0.375, 0.545, 0.164], [0.038, 0.031], skin, 0.018)

v, f, _, _ = marching_cubes(field, 0, allow_degenerate=False)
body = tm.Trimesh(v * step + lo, f, process=False)
if body.volume < 0:
    body.invert()
rgb = paint[tuple(v.round().astype(int).T)]
if compact:
    from scipy.spatial import cKDTree

    # Reduce the continuous surface before adding hard-edged details.
    nearest = cKDTree(body.vertices)
    body = body.simplify_quadric_decimation(face_count=6400, aggression=5)
    rgb = rgb[nearest.query(body.vertices)[1]]
add(body, rgb)

# Flared boots, cuffs and wraps.
for s in (-1, 1):
    band(
        [(0.004, 0.097, 0.165), (0.014, 0.11, 0.173), (0.041, 0.111, 0.174), (0.055, 0.10, 0.16)],
        dark,
        s * 0.18,
        0.069,
    )
    band(
        [(0.165, 0.093, 0.092), (0.226, 0.105, 0.108), (0.242, 0.107, 0.110), (0.251, 0.101, 0.109)],
        clay,
        s * 0.165,
        0.021,
        -s * 0.13,
    )
    band([(0.218, 0.107, 0.112), (0.236, 0.109, 0.113)], gold, s * 0.165, 0.021, -s * 0.13)
    ball((s * 0.167, 0.189, 0.123), (0.024, 0.024, 0.014), gold, sub=1)
    for y, x, z, r in [(0.64, 0.419, 0.056, 0.072), (0.69, 0.407, 0.042, 0.083), (0.741, 0.39, 0.023, 0.089)]:
        pipe(
            [[s * (x + 0.006), y - 0.027, z + 0.009], [s * x, y, z], [s * (x - 0.006), y + 0.026, z - 0.009]],
            [r * 0.99, r, r * 0.97],
            umber,
            20,
        )
    for x, y, z, r in [(0.423, 0.627, 0.057, 0.074), (0.39, 0.758, 0.019, 0.092)]:
        pipe([[s * (x + 0.002), y - 0.011, z + 0.006], [s * (x - 0.002), y + 0.011, z - 0.006]], r, gold, 22)
    band([(0.948, 0.104, 0.1), (1.005, 0.117, 0.116), (1.07, 0.095, 0.096)], cloth, s * 0.289, 0, s * 0.25)
    ball([s * 0.288, 1.046, 0.006], [0.12, 0.114, 0.116], cloth)
    pipe([[s * 0.308, 0.964, -0.003], [s * 0.316, 0.939, -0.003]], 0.107, clay, 24)

# Sash, belt, brass buckle, pouch and an asymmetrical scarf.
band([(0.645, 0.232, 0.178), (0.66, 0.24, 0.194), (0.744, 0.238, 0.206), (0.758, 0.222, 0.19)], umber, slope=0.09)
band([(0.742, 0.239, 0.21), (0.759, 0.234, 0.206)], clay, slope=0.09)
band([(0.635, 0.238, 0.183), (0.649, 0.24, 0.196)], clay, slope=0.09)
for x in [-0.156, -0.115, 0.115, 0.156]:
    ball([x, 0.702 + x * 0.09, 0.202 * (1 - (x / 0.249) ** 2) ** 0.5], [0.012] * 3, gold, sub=1)
torus((0, 0.698, 0.206), 0.058, 0.015, gold)
ball([0, 0.698, 0.209], [0.042, 0.042, 0.019], dark)
ball([0, 0.698, 0.224], [0.027, 0.027, 0.01], "65d3bd", sub=1)
ball([-0.203, 0.62, 0.077], [0.078, 0.09, 0.077], clay)
ball([-0.201, 0.657, 0.096], [0.069, 0.044, 0.071], shoe)
ball([-0.207, 0.64, 0.168], [0.017, 0.017, 0.008], gold)
pipe(
    [
        [0.207, 1.124, 0.084],
        [0.14, 1.04, 0.161],
        [0.035, 0.959, 0.188],
        [-0.064, 0.888, 0.217],
        [-0.19, 0.765, 0.145],
    ],
    [0.038, 0.038, 0.037, 0.036, 0.036],
    shoe,
    14,
)
for x, y, z in [(0.125, 1.02, 0.202), (0.066, 0.97, 0.214), (-0.033, 0.91, 0.25), (-0.112, 0.837, 0.225)]:
    ball([x, y, z], [0.01] * 3, gold)
band(
    [(1.018, 0.143, 0.181), (1.073, 0.23, 0.204), (1.129, 0.229, 0.189), (1.178, 0.17, 0.144)],
    wine,
    z=0.015,
    slope=0.09,
)
band(
    [(1.07, 0.213, 0.206), (1.098, 0.232, 0.211), (1.143, 0.23, 0.18), (1.17, 0.202, 0.16)],
    rust,
    z=0.017,
    slope=-0.115,
)
band([(1.098, 0.235, 0.213), (1.111, 0.239, 0.207)], warm, z=0.017, slope=-0.115)
ball([-0.206, 1.081, 0.135], [0.059, 0.058, 0.035], gold)
ball([-0.21, 1.081, 0.166], [0.033, 0.033, 0.012], "4cb6a6", sub=1)
for s in (-1, 1):
    # Warm inner ear, cheek spots, ivory eye, iris, pupil and catch light.
    ball([s * 0.338, 1.476, 0.045], [0.135, 0.048, 0.019], inner, (0, s * 10, s * 34), 3)
    ball([s * 0.117, 1.414, 0.254], [0.085, 0.067, 0.042], shade, (0, s * 20, s * 16), 3)
    ball([s * 0.113, 1.421, 0.26], [0.079, 0.061, 0.046], linen, (0, s * 20, s * 16), 3)
    ball([s * 0.094, 1.419, 0.301], [0.034, 0.043, 0.019], gold, (0, s * 18, s * 12), 3)
    ball([s * 0.091, 1.419, 0.312], [0.021, 0.032, 0.012], night, (0, s * 18, s * 10), 3)
    ball([s * 0.091 - 0.007, 1.433, 0.324], [0.008] * 3, "ffffff", sub=2)
    pipe(
        [
            [s * 0.042, 1.454, 0.292],
            [s * 0.107, 1.484, 0.281],
            [s * 0.166, 1.509, 0.251],
            [s * 0.221, 1.504, 0.203],
        ],
        [0.012, 0.029, 0.028, 0.003],
        shade,
        10,
    )
    for x, y, z in [(0.174, 1.347, 0.288), (0.19, 1.356, 0.279), (0.156, 1.337, 0.291)]:
        ball([s * x, y, z], [0.007, 0.006, 0.005], leaf)
    ball([s * 0.034, 1.333, 0.374], [0.011, 0.006, 0.01], shade)
    pipe(
        [[s * 0.112, 1.245, 0.307], [s * 0.126, 1.275, 0.321], [s * 0.133, 1.313, 0.328]],
        [0.023, 0.018, 0.002],
        linen,
        12,
    )
pipe(
    [
        [x, 1.252 + 0.034 * (x / 0.159) ** 2 + x * 0.042, 0.336 - 0.04 * (x / 0.159) ** 2]
        for x in np.linspace(-0.159, 0.159, 16)
    ],
    [0.003] + [0.008] * 14 + [0.002],
    dark,
)
torus([0.323, 1.375, 0.006], 0.055, 0.012, gold, (0, 15, 0))
ball([0.317, 1.419, 0.042], [0.019] * 3, gold)
# A tuft swept back.
for x, y, z, r in [(-0.085, 1.702, -0.07, 0.057), (0.005, 1.758, -0.111, 0.07), (0.09, 1.714, -0.08, 0.053)]:
    pipe(
        [[0.6 * x, 1.611, 0.064], [x, 1.655, 0.036], [x * 1.12, y - 0.031, z + 0.06], [x * 0.82, y, z]],
        [r * 0.87, r, r * 0.59, 0.003],
        shade,
        14,
    )


def glb():
    buf = bytearray()
    doc = {
        "asset": {"version": "2.0", "generator": "Nanoodle • Bracken"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0}],
        "materials": [{"pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 0.79}}],
        "buffers": [{}],
        "accessors": [],
        "bufferViews": [],
    }

    def attribute(a, type_, dtype, component, **kwargs):
        i = len(doc["bufferViews"])
        raw = a.astype(dtype).tobytes()
        doc["bufferViews"].append(
            {
                "buffer": 0,
                "byteOffset": len(buf),
                "byteLength": len(raw),
                "target": 34963 if type_ == "SCALAR" else 34962,
            }
        )
        buf.extend(raw)
        buf.extend(b"\0" * (-len(buf) % 4))
        doc["accessors"].append(dict(bufferView=i, type=type_, componentType=component, count=len(a), **kwargs))
        return i

    m = tm.util.concatenate([mesh for mesh, _ in parts])
    x = m.vertices.astype("f")
    p = attribute(x, "VEC3", "<f4", 5126, min=x.min(0).tolist(), max=x.max(0).tolist())
    n = attribute(m.vertex_normals, "VEC3", "<f4", 5126)
    rgb = np.concatenate([c for _, c in parts])
    c = attribute(np.round(np.c_[rgb, np.ones(len(x))] * 255).clip(0, 255), "VEC4", "u1", 5121, normalized=True)
    small = compact and len(x) < 65536
    idx = attribute(m.faces.reshape(-1), "SCALAR", "<u2" if small else "<u4", 5123 if small else 5125)
    doc["meshes"] = [
        {"primitives": [{"attributes": {"POSITION": p, "NORMAL": n, "COLOR_0": c}, "indices": idx, "material": 0}]}
    ]
    doc["buffers"][0]["byteLength"] = len(buf)
    js = json.dumps(doc, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    print(len(x), "vertices", len(m.faces), "triangles")
    return (
        struct.pack("<4sIII4s", b"glTF", 2, 28 + len(js) + len(buf), len(js), b"JSON")
        + js
        + struct.pack("<I4s", len(buf), b"BIN\0")
        + buf
    )


if __name__ == "__main__":
    Path(next(x for x in sys.argv[1:] if x != "--compact")).write_bytes(glb())
