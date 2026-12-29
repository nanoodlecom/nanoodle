"""Optional static interoperability check with the CC0 Filmic Worlds data.

Prepare just the geometry and 52 shape targets of the solved 2021 FBX as a
single uncompressed GLB. No textures, recorded performances or identities go
into any project assets. This fixture is for local numerical checks only.
"""

import argparse
import hashlib
import json
from pathlib import Path
import struct
import subprocess
from zipfile import ZipFile

import numpy as np
import ufbx


URL = "https://filmicworlds.com/downloads/2021_11_26_arkit/colin_shape_data.zip"
SHA = "d93910584d2a15521fe60397b7fa8020c036a015f7ca89c777d8aabb3ea7efc3"


def geometry(source):
    with ZipFile(source) as archive:
        scene = ufbx.load_memory(archive.read("colin_shape_data/colin_dst_rig.fbx"), load_external_files=False)
    meshes = list(scene.meshes)
    shapes = list(scene.blend_shapes)
    mesh = meshes[0]
    x = np.array(list(mesh.vertices), dtype="<f4")
    assert len(meshes) == 1 and x.shape == (6191, 3) and len(shapes) == 52
    index = list(mesh.vertex_indices)
    indices = []
    for face in mesh.faces:
        i = face.index_begin
        for k in range(1, face.num_indices - 1):
            indices.extend([index[i], index[i + k], index[i + k + 1]])
    assert len(indices) == mesh.num_triangles * 3
    changes = {}
    for s in shapes:
        d = np.zeros_like(x)
        d[list(s.offset_vertices)] = list(s.position_offsets)
        changes[s.name] = d
    return x, np.array(indices, dtype="<u4"), changes


def fixture(positions, index, changes):
    views, accessors = [], []
    binary = bytearray()

    def add(v, vec=True):
        views.append(dict(buffer=0, byteOffset=len(binary), byteLength=v.nbytes, target=34962 if vec else 34963))
        binary.extend(v.tobytes())
        a = dict(
            bufferView=len(views) - 1,
            componentType=5126 if vec else 5125,
            type="VEC3" if vec else "SCALAR",
            count=len(v),
        )
        if vec:
            a.update(min=v.min(0).tolist(), max=v.max(0).tolist())
        accessors.append(a)
        return len(accessors) - 1

    primitive = dict(
        attributes=dict(POSITION=add(positions)),
        indices=add(index, False),
        targets=[dict(POSITION=add(d)) for d in changes.values()],
    )
    obj = dict(
        asset=dict(version="2.0"),
        scene=0,
        scenes=[dict(nodes=[0])],
        nodes=[dict(name="Head", mesh=0)],
        meshes=[dict(primitives=[primitive], extras=dict(targetNames=list(changes)), weights=[0] * len(changes))],
        accessors=accessors,
        bufferViews=views,
        buffers=[dict(byteLength=len(binary))],
    )
    header = json.dumps(obj, separators=(",", ":")).encode("ascii")
    header += b" " * (-len(header) % 4)
    return (
        struct.pack("<4sIII4s", b"glTF", 2, 28 + len(header) + len(binary), len(header), b"JSON")
        + header
        + struct.pack("<I4s", len(binary), b"BIN\0")
        + binary
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--source", type=Path, default=Path("face-runs/colin_shape_data.zip"))
    p.add_argument("--out", type=Path, default=Path("face-runs/native.glb"))
    p.add_argument("--fetch", action="store_true")
    args = p.parse_args()
    if args.fetch and not args.source.exists():
        args.source.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["curl", "-fSL", "--proto", "=https", "-o", str(args.source), URL], check=True)
    if hashlib.sha256(args.source.read_bytes()).hexdigest() != SHA:
        raise ValueError("Unexpected CC0 archive")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_bytes(fixture(*geometry(args.source)))
