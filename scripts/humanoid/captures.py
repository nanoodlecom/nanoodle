"""Read only the 60 Hz uncompressed skeletons from CodePawl's CMU conversion."""

import json
import struct
import subprocess
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation

SOURCES = Path(__file__).resolve().parents[2] / "vendor/humanoid/SOURCES.json"
URL = "https://huggingface.co/datasets/codepawl/cmu-mocap-glb/resolve/7d3be5e613fd032bd1b27ce0ecd94d495142b5cb/"
FPS = 60


def captures(cache, fetch):
    def read(info):
        path = cache / (info["id"] + ".glb")
        if fetch and not path.exists():
            subprocess.run(
                ["curl", "-fsSL", "--max-time", "90", "--retry", "3", "-o", str(path), URL + info["path"]],
                check=True,
            )
        data = path.read_bytes()
        if sha256(data).hexdigest() != info["sha256"]:
            raise ValueError(f"Wrong data for {path}")
        return info["id"], Capture(data)

    cache.mkdir(exist_ok=True, parents=True)
    with ThreadPoolExecutor(4) as pool:
        return dict(pool.map(read, json.loads(SOURCES.read_text())))


def unit(v):
    return v / np.maximum(1e-8, np.linalg.norm(v, axis=-1, keepdims=True))


class Capture:
    def __init__(self, data):
        size = struct.unpack_from("<I", data, 12)[0]
        doc = json.loads(data[20 : 20 + size])
        anim = doc["animations"][0]

        def floats(i):
            acc = doc["accessors"][i]
            view = doc["bufferViews"][acc["bufferView"]]
            assert acc["componentType"] == 5126 and "byteStride" not in view
            start = 28 + size + view.get("byteOffset", 0) + acc.get("byteOffset", 0)
            return np.frombuffer(data, "<f4", view["byteLength"] // 4, start).reshape(acc["count"], -1)

        times = floats(anim["samplers"][0]["input"])[:, 0]
        assert np.max(np.abs(times - np.arange(len(times)) / FPS)) < 0.01
        self.t = np.arange(len(times)) / FPS
        rots = {}
        for channel in anim["channels"]:
            tar = channel["target"]
            track = floats(anim["samplers"][channel["sampler"]]["output"])
            if tar["path"] == "translation":
                assert tar["node"] == 0
                root = track.copy()
            else:
                rots[tar["node"]] = Rotation.from_quat(track).as_matrix()
        self.pos, self.rot = {}, {}

        def visit(index, p, r):
            node = doc["nodes"][index]
            if index:
                p = p + r @ node["translation"]
            if index in rots:
                r = r @ rots[index]
            self.pos[node["name"]] = p
            self.rot[node["name"]] = r
            for c in node.get("children", []):
                visit(c, p, r)

        visit(0, root, np.eye(3))
        self.root = root
        self.left = self.rot["root"][:, :, 0]
        chest = self.rot["thorax"]
        self.front = unit((self.rot["root"][:, :, 2] + chest[:, :, 2]) * [1, 0, 1])
        self.lateral = np.cross([0, 1, 0], self.front)
        self.height = np.median(
            np.linalg.norm(self.pos["lfemur"] - self.pos["ltibia"], axis=-1)
            + np.linalg.norm(self.pos["ltibia"] - self.pos["lfoot"], axis=-1)
        )
        self.feet = np.stack([self.pos[s + "foot"] for s in "lr"], 1)

    def project(self, v):
        return np.sum(v * self.front, axis=-1)

    def depth(self, name):
        return self.project(self.pos[name] - self.root)
