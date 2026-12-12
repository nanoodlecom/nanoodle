"""Compare CLI requests at the provider boundary. No remote server, secrets or paid calls.

Use complete examples and a saved video catalog. Return one tiny stand-in
image, text and decisions. Stop before a video job would be created.
"""

import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import Thread


ROOT = Path(__file__).resolve().parents[1]
JS = Path(os.getenv("NANOODLE_JS", ROOT.parent / "nanoodle-js")).resolve()
PY = Path(os.getenv("NANOODLE_PY", ROOT.parent / "nanoodle-py")).resolve()
RS = Path(os.environ["NANOODLE_RS"]).resolve() if os.getenv("NANOODLE_RS") else None
MEDIA = "https://nanoodle.com/examples/field-notes/media/"
PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
IMAGE = "/v1/images/generations"
VIDEO = "/api/generate-video"
SONG = "/api/v1/audio/speech"
CHAT = "/api/v1/chat/completions"
DECISION = "/api/v1/decisions"


class Provider(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.calls.append((self.path, body))
        status = 200
        if self.path == CHAT:
            answer = {"choices": [{"message": {"content": "A fish darts through a market"}}], "usage": {"cost": 0}}
        elif self.path == DECISION:
            selected = {"type": "choice", "choice": "kandinsky6-lite", "confidence": 1,
                        "probabilities": {"kandinsky6-lite": 1}}
            answer = {"answers": {"answer": selected}, "usage": {"cost": 0}}
        elif self.path == IMAGE:
            answer = {"data": [{"b64_json": PIXEL}], "cost": 0}
        else:
            # The call itself is under test. Reject it without starting polling.
            status = 400
            answer = {"error": "Stopped by local request test"}
        data = json.dumps(answer).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def capture(server, folder, slug, runner):
    server.calls = []
    origin = "http://127.0.0.1:%d" % server.server_port
    env = {"PATH": os.environ["PATH"], "HOME": str(folder), "NANOGPT_API_KEY": "test-only",
           "NANOGPT_BASE_URL": origin, "PYTHONPATH": str(PY / "src")}
    workflow = ROOT / "examples/field-notes" / (slug + ".json")
    if runner == "rust":
        command = [RS, "run", workflow, "--base-url", origin, "--catalog", "catalog.json",
                   "--api-key", "test-only"]
    else:
        command = ([sys.executable, "-m", "nanoodle"] if runner == "python"
                   else [shutil.which("node"), JS / "bin/nanoodle.mjs"])
        command += ["run", workflow, "--video-models", "video-models.json", "--json", "--out", "out"]
        if runner == "python":
            command += ["--base-url", origin]
    result = subprocess.run(command, cwd=folder, env=env, timeout=60, capture_output=True, text=True)
    assert result.returncode == (0 if slug == "owl" else 1), (runner, slug, result.stderr)
    assert json.loads(result.stdout)["cost" if runner == "rust" else "costUsd"] == 0, (runner, slug)
    assert all(route in (CHAT, DECISION, IMAGE, VIDEO, SONG) for route, _ in server.calls)
    return server.calls


def check(slug, requests):
    media = [(route, body) for route, body in requests if route in (VIDEO, IMAGE)]
    expected = {"model-casting": 3, "gingerbread-train": 2, "fox-beach": 2}.get(slug, 1)
    assert len(media) == expected, (slug, len(media))
    [(_, first), *rest] = media
    if slug == "gingerbread-train":
        assert first["imageDataUrl"] == MEDIA + "01-frame.png"
        shot = rest[0][1]
        assert shot["videoUrl"] == MEDIA + "01-clip.mp4"
        assert shot["keyframes"] == [{"time": 3, "image_url": "data:image/png;base64," + PIXEL}]
    elif slug == "vibemv-kid":
        assert first["audioUrl"] == MEDIA + "02-song.wav" and first["style"] == "Woolen Felt"
        assert first["resolution"] == "720p" and first["aspect_ratio"] == "16:9"
        assert "imageDataUrl" not in first
    elif slug == "fox-beach":
        by_model = {body["model"]: body for _, body in media}
        swap = by_model["video-background-remover-pro"]
        assert swap["background_image"] == MEDIA + "11-background.png"
        assert swap["videoUrl"] == MEDIA + "11-clip.mp4"
        matte = by_model["lightricks/ltx-2.5/upscale"]
        assert matte["mode"] == "alpha-gen" and matte["videoUrl"] == MEDIA + "11-clip-clean.mp4"
    elif slug == "harvest-depth":
        assert first["reference_images"] == [MEDIA + "12-" + name + ".jpg"
                                              for name in ("sheet", "hero", "drone", "basket")]
    elif slug == "model-casting":
        assert sum(route == DECISION for route, _ in requests) == 3
        for _, clip in media:
            assert clip["model"] == "kandinsky6-lite"
            assert clip["resolution"] == "480p" and str(clip["duration"]) == "5"
            assert "fish darts" in clip["prompt"]
    elif slug == "owl":
        assert len(requests) == 1
        assert first["imageDataUrl"] == [MEDIA + "51-" + name + ".webp"
                                         for name in ("owl", "scarf", "book", "window")]
    # Concurrent branches may reach the server in a different order.
    return sorted(json.dumps(body, sort_keys=True) for _, body in media)


def main():
    fixture = json.loads((ROOT / "scripts/fixtures/example-catalogs.json").read_text())
    with TemporaryDirectory() as tmp, ThreadingHTTPServer(("127.0.0.1", 0), Provider) as server:
        folder = Path(tmp)
        (folder / "video-models.json").write_text(json.dumps({"data": fixture["video"]}))
        runners = ["javascript", "python"]
        if RS:
            (folder / "catalog.json").write_text(json.dumps({"video": fixture["video"]}))
            runners.append("rust")
        print("Comparing " + ", ".join(runners))
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            for slug in ("gingerbread-train", "vibemv-kid", "fox-beach", "harvest-depth", "model-casting", "owl"):
                reference = check(slug, capture(server, folder, slug, runners[0]))
                for runner in runners[1:]:
                    actual = check(slug, capture(server, folder, slug, runner))
                    assert actual == reference, f"{slug} {runner} image or video requests differ"
                print(slug + " model inputs match")
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
