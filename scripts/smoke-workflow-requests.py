"""Compare CLI requests at the provider boundary. No remote server, secrets or paid calls.

Use complete examples and a saved video catalog. Return local assets and
simulate the paper boat video jobs. Stop other video requests at submission.
"""

from base64 import b64decode, b64encode
import io
import json
import math
import struct
import os
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.parse import parse_qs, urlsplit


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
WRITERS = ("five-writers", "humanize-comment")
ROUTES = {
    "technical": ("How does a phone know which way is up?", "n4"),
    "playful": ("Tell a tiny story about a lost mitten.", "n6"),
    "direct": ("Make a grocery list for a picnic.", "n7"),
}
TRANSCRIPT = "/api/v1/audio/transcriptions"
SONGS = ("remix-song", "cover-version")
# Distinct PCM values survive trimming, so the two transcripts cannot be swapped.
TRACKS = {"original": 1100, "cover": -1500}
SCORE_HZ = 731
BOAT = "extend-a-shot"
SVG = b'<svg xmlns="http://www.w3.org/2000/svg"><circle r="2"/></svg>'
CONTENT = "/api/generate-video/content"
SECOND_CLIP = (ROOT / "scripts/fixtures/clipB.mp4").read_bytes()


def wav(sample=None):
    data = io.BytesIO()
    with wave.open(data, "wb") as dest:
        dest.setparams((1, 2, 16000, 0, "NONE", "not compressed"))
        if sample is None:
            tone = (int(6000 * math.sin(2 * math.pi * SCORE_HZ * i / 16000)) for i in range(16000))
            dest.writeframes(struct.pack("<16000h", *tone))
        else:
            dest.writeframes(sample.to_bytes(2, "little", signed=True) * 8000)
    return data.getvalue()


def example(slug):
    if slug in ROUTES:
        return ROOT / "examples/conditional-execution/noodle-graph.json"
    directory = "library" if slug in ("humanize-comment", "cover-version") else "field-notes"
    return ROOT / "examples" / directory / (slug + ".json")


class Provider(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def respond(self, data, mime, status=200):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        url = urlsplit(self.path)
        query = parse_qs(url.query)
        name = url.path[1:].removesuffix(".wav")
        if url.path.endswith((".wav", ".mp4")):
            self.server.downloads.append((url.path, self.headers.get("Authorization"), self.headers.get("x-api-key")))
        if name in TRACKS:
            self.respond(wav(TRACKS[name]), "audio/wav")
        elif url.path == "/score.wav":
            self.respond(wav(), "audio/wav")
        elif url.path == "/api/video/status":
            job, = query["requestId"]
            location = CONTENT + "?runId=" + job if job in ("boat1", "boat2") else self.server.origin + "/final.mp4"
            answer = {"status": "COMPLETED", "output": {"video": {"url": location}}}
            self.respond(json.dumps(answer).encode(), "application/json")
        elif url.path == CONTENT:
            # Return one redirect, then a small file. The next edit should
            # receive a signed URL in the first case and bytes in the second.
            job, = query["runId"]
            self.server.content.append((job, self.headers.get("Authorization"), self.headers.get("x-api-key")))
            if job == "boat1":
                self.send_response(307)
                self.send_header("Location", "/first.mp4?take=1")
                self.end_headers()
            else:
                self.respond(SECOND_CLIP, "video/mp4")
        elif url.path == "/final.mp4":
            self.respond((ROOT / "scripts/fixtures/clipC.mp4").read_bytes(), "video/mp4")
        else:
            self.send_error(404)

    def do_POST(self):
        raw = self.rfile.read(int(self.headers["Content-Length"]))
        if self.path == TRANSCRIPT:
            # Compare a sample inside the multipart WAV. PCM round trips
            # through floating point can change the last bit.
            with wave.open(io.BytesIO(raw[raw.index(b"RIFF"):])) as clip:
                assert (clip.getnchannels(), clip.getsampwidth(), clip.getframerate()) == (1, 2, 16000)
                clip.setpos(clip.getnframes() // 2)
                value = int.from_bytes(clip.readframes(1), "little", signed=True)
            tracks = [name for name, sample in TRACKS.items() if abs(value - sample) <= 1]
            body = {"tracks": tracks}
        else:
            body = json.loads(raw)
        self.server.calls.append((self.path, body))
        status = 200
        if self.path == CHAT:
            # Two voices can use the same model. Identify the reply by
            # its instructions regardless of which request arrived first.
            system = next((m["content"] for m in body["messages"] if m["role"] == "system"), "")
            text = self.server.replies.get(system, "A fish darts through a market")
            answer = {"choices": [{"message": {"content": text}}], "usage": {"cost": 0}}
        elif self.path == VIDEO and self.server.slug == BOAT:
            number = sum(route == VIDEO for route, _ in self.server.calls)
            answer = {"runId": "boat%d" % number, "cost": 0}
        elif self.path == SONG and self.server.slug == BOAT:
            answer = {"url": self.server.origin + "/score.wav", "cost": 0}
        elif self.path == SONG and self.server.slug in SONGS:
            track = "cover" if body["model"] == "minimax/music-cover" else "original"
            answer = {"url": "http://127.0.0.1:%d/%s.wav" % (self.server.server_port, track), "cost": 0}
        elif self.path == TRANSCRIPT:
            answer = {"text": "Heard " + ", ".join(tracks), "cost": 0}
        elif self.path == DECISION and self.server.slug in ROUTES:
            value = self.server.answers.pop(0)
            answer = {"answers": {"answer": {"type": "noul", "noul": value}}, "usage": {"cost": 0}}
        elif self.path == DECISION:
            winner = "lyrics survived" if self.server.slug == "cover-version" else "kandinsky6-lite"
            selected = {"type": "choice", "choice": winner, "confidence": 1,
                        "probabilities": {winner: 1}}
            answer = {"answers": {"answer": selected}, "usage": {"cost": 0}}
        elif self.path == IMAGE:
            value = b64encode(SVG).decode() if body["model"] == "ideogram/vector" else PIXEL
            answer = {"data": [{"b64_json": value}], "cost": 0}
        else:
            # The call itself is under test. Reject it without starting polling.
            status = 400
            answer = {"error": "Stopped by local request test"}
        self.respond(json.dumps(answer).encode(), "application/json", status)


def capture(server, folder, slug, runner):
    server.calls = []
    server.downloads = []
    server.content = []
    server.slug = slug
    server.replies = {}
    if slug in WRITERS:
        fields = {n["id"]: n["fields"] for n in json.loads(example(slug).read_text())["nodes"]}
        server.replies = {fields["w-" + c.lower()]["system"]: "Reply " + c for c in "ABCDE"}
        assert len(server.replies) == 5, (slug, "each writer needs a distinct voice")
    server.origin = origin = "http://127.0.0.1:%d" % server.server_port
    # A missing CLI output must not pass by reading the previous runner's copy.
    work = folder / slug / runner
    work.mkdir(parents=True)
    env = {"PATH": os.environ["PATH"], "HOME": str(folder), "NANOGPT_API_KEY": "test-only",
           "NANOGPT_BASE_URL": origin, "PYTHONPATH": str(PY / "src")}
    workflow = example(slug)
    if slug in ROUTES:
        request, writer = ROUTES[slug]
        graph = json.loads(workflow.read_text())
        nodes = {n["id"]: n for n in graph["nodes"]}
        route = next(c for c in graph["cases"] if c.get("output") == writer)
        server.answers = list(route["answers"])
        server.replies = {n["fields"]["system"]: n["id"] for n in graph["nodes"] if n["type"] == "llm"}
        if slug == "technical":
            assert nodes["n1"]["fields"]["text"] == request
        else:
            nodes["n1"]["fields"]["text"] = request
            workflow = work / "request.json"
            workflow.write_text(json.dumps(graph))
    if slug == "cover-version":
        server.replies = {n["fields"]["system"]: "Written lyrics" if n["id"] == "lyricist" else "Studio note"
                          for n in json.loads(workflow.read_text())["nodes"] if n["type"] == "llm"}
    keep = []
    if runner == "rust":
        command = [RS, "run", workflow, "--base-url", origin, "--catalog", folder / "catalog.json",
                   "--api-key", "test-only"]
    else:
        command = ([sys.executable, "-m", "nanoodle"] if runner == "python"
                   else [shutil.which("node"), JS / "bin/nanoodle.mjs"])
        command += ["run", workflow, "--video-models", folder / "video-models.json", "--json", "--out", "out"]
        if runner == "python":
            command += ["--base-url", origin]
        if slug in WRITERS:
            keep = ["w-" + letter for letter in "abcde"]
        elif slug in ROUTES:
            keep = [key for _, key in ROUTES.values()]
        elif slug == "cover-version":
            keep = ["original", "trimorig", "cover", "heardorig", "trimcover", "heardcover"]
        for key in keep:
            command += ["--save-step", key]
    result = subprocess.run(command, cwd=work, env=env, timeout=60, capture_output=True, text=True)
    expected = 0 if slug in ("owl", BOAT, "dragon-svg", *SONGS, *WRITERS, *ROUTES) else 1
    assert result.returncode == expected, (runner, slug, result.stderr, [x[0] for x in server.calls])
    output = json.loads(result.stdout)
    assert output["cost" if runner == "rust" else "costUsd"] == 0, (runner, slug)
    assert all(route in (CHAT, DECISION, IMAGE, VIDEO, SONG, TRANSCRIPT) for route, _ in server.calls)
    assert all(not (auth or key) for _, auth, key in server.downloads), (slug, runner, "credential on file download")
    if keep:
        check_step_files(slug, runner, work, keep, output["stepFiles"])
    if slug in ROUTES:
        assert not server.answers and not output["errors"], (slug, runner, output)
        assert output["outputs"]["Answer"] == writer, (slug, runner)
        for key, node in nodes.items():
            if node["type"] != "comment":
                status = "skipped" if key in route["skipped"] else "done"
                assert output["nodes"][key]["status"] == status, (slug, runner, key, status)
    elif slug == BOAT:
        # A finished result is fetched with Authorization alone, never with x-api-key.
        assert server.content == [(job, "Bearer test-only", None) for job in ("boat1", "boat2")], (runner, server.content)
        assert sorted(path for path, _, _ in server.downloads) == ["/final.mp4", "/score.wav"]
        shot = result_file(work, runner, workflow, output, "final", "video/mp4", ".mp4")
        check_soundtrack(shot)
    elif slug == "dragon-svg":
        trace = result_file(work, runner, workflow, output, "vec", "image/svg+xml", ".svg")
        assert trace.read_bytes() == SVG, (runner, "conversion lost the vector artwork")
    return server.calls


def check_step_files(slug, runner, work, keep, saved):
    # A reader comparing the drafts needs each step’s own result.
    expected = [ROUTES[slug][1]] if slug in ROUTES else keep
    assert set(saved) == set(expected), (slug, runner, saved)
    files = {}
    for key in expected:
        port = "audio" if key in ("original", "trimorig", "cover", "trimcover") else "text"
        path = work / saved[key][port]
        assert path == work / "out" / ("step-" + key + (".wav" if port == "audio" else ".txt")), (runner, path)
        files[key] = path
    assert set((work / "out").glob("step-*")) == set(files.values()), (slug, runner)
    if slug == "cover-version":
        for track, cut, transcript in [("original", "trimorig", "heardorig"), ("cover", "trimcover", "heardcover")]:
            for path in (files[track], files[cut]):
                with wave.open(str(path), "rb") as clip:
                    clip.setpos(clip.getnframes() // 2)
                    value = int.from_bytes(clip.readframes(1), "little", signed=True)
                    assert abs(value - TRACKS[track]) <= 1, (runner, path, value)
            assert files[transcript].read_text() == "Heard " + track
    elif slug in ROUTES:
        writer = ROUTES[slug][1]
        assert files[writer].read_text() == writer
    else:
        for key in keep:
            assert files[key].read_text() == "Reply " + key[-1].upper(), (runner, slug, key)


def result_file(work, runner, workflow, output, node_id, mime, suffix):
    node = next(n for n in json.loads(workflow.read_text())["nodes"] if n["id"] == node_id)
    value = output["outputs"][node["name"]]
    if runner == "rust":
        assert value == output["outputs"][node_id]
        header, payload = value.split(",", 1)
        assert header == "data:" + mime + ";base64", header
        path = work / ("result" + suffix)
        path.write_bytes(b64decode(payload, validate=True))
    else:
        if runner == "python":
            assert value["mime"] == mime
            value = value["file"]
        path = work / value
        assert path.resolve().is_relative_to(work.resolve()) and path.suffix == suffix, (runner, path)
    return path


def check_soundtrack(path):
    # The source already has audio. Check for the new score, not just any track.
    raw = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries",
                                   "stream=codec_type,width,height", "-of", "json", path], timeout=20)
    streams = json.loads(raw)["streams"]
    assert sorted(s["codec_type"] for s in streams) == ["audio", "video"]
    video = next(s for s in streams if s["codec_type"] == "video")
    assert (video["width"], video["height"]) == (192, 96), "Expected the final clip, not the middle one"
    audio = subprocess.check_output(["ffmpeg", "-v", "error", "-i", path, "-ss", "0.1", "-t", "0.4",
                                     "-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"], timeout=20)
    samples = [v for v, in struct.iter_unpack("<h", audio)]
    crossings = sum(a <= 0 < b for a, b in zip(samples, samples[1:]))
    assert len(samples) == 6400 and abs(crossings - SCORE_HZ * 0.4) < 4, (len(samples), crossings)


def check_boat(requests, origin):
    fields = {n["id"]: n["fields"] for n in json.loads(example(BOAT).read_text())["nodes"]}
    assert len(requests) == 4
    score, = (body for route, body in requests if route == SONG)
    assert score == {"model": "mureka-ai/mureka-v7.6/generate-bgm", "instrumental": True,
                     "prompt": fields["score"]["prompt"]}
    opening, step, puddle = (body for route, body in requests if route == VIDEO)
    for body, cue in zip((opening, step, puddle), ("shot", "beat1", "beat2")):
        assert body["prompt"] == fields[cue]["text"]
        assert body["duration"] == "5" and body["resolution"] == "480p"
    assert opening["model"] == "grok-imagine-video-1.5-lite" and opening["aspect_ratio"] == "16:9"
    for edit in (step, puddle):
        assert edit["model"] == "minimax/h3-max-turbo/extend-video" and edit["output"] == "extended"
    assert step["videoUrl"] == origin + "/first.mp4?take=1" and "videoDataUrl" not in step
    assert puddle["videoDataUrl"] == "data:video/mp4;base64," + b64encode(SECOND_CLIP).decode()
    assert "videoUrl" not in puddle
    return [opening, step, puddle, score]


def check_dragon(requests):
    assert [path for path, _ in requests] == [IMAGE, IMAGE]
    paint, trace = (body for _, body in requests)
    nodes = json.loads(example("dragon-svg").read_text())["nodes"]
    assert paint["model"] == "blackforestlabs/flux-3/klein/text-to-image"
    assert paint["prompt"] == next(n["fields"]["text"] for n in nodes if n["id"] == "concept")
    assert trace["model"] == "ideogram/vector" and trace["vector_operation"] == "convert"
    assert trace["mode"] == "default" and "prompt" not in trace
    assert trace["imageDataUrl"] == "data:image/png;base64," + PIXEL
    return [paint, trace]


def check_writers(slug, requests):
    assert len(requests) == 6 and all(path == CHAT for path, _ in requests), slug
    fields = {n["id"]: n["fields"] for n in json.loads(example(slug).read_text())["nodes"]}
    brief = (fields["context"]["text"] + "\n\n[GUIDANCE]\n" + fields["guidance"]["text"]
             + "\n\n[ORIGINAL]\n" + fields["draft"]["text"])
    compared = brief
    writers = []
    for letter in "ABCDE":
        writer = fields["w-" + letter.lower()]
        writers.append((writer["model"], writer["system"], brief))
        compared += "\n\n[" + letter + "]\nReply " + letter
    actual = []
    for _, body in requests:
        messages = {m["role"]: m["content"] for m in body["messages"]}
        actual.append((body["model"], messages["system"], messages["user"]))
    judge = fields["judge"]
    assert sorted(actual[:-1]) == sorted(writers), (slug, "writers received different instructions")
    assert actual[-1] == (judge["model"], judge["system"], compared), (slug, "missing, reordered or mislabeled reply")
    return sorted(actual)


def check_songs(slug, requests):
    songs = [body for route, body in requests if route == SONG]
    fields = {n["id"]: n["fields"] for n in json.loads(example(slug).read_text())["nodes"]}
    cover = songs[-1]
    assert "audio" not in cover and cover["model"] == "minimax/music-cover"
    if slug == "remix-song":
        assert len(requests) == 1 and cover["audio_url"] == MEDIA + "09-song.mp3"
        assert cover["input"] == fields["cover"]["prompt"]
    else:
        assert len(songs) == 2
        assert songs[0] == {"model": "minimax/music-3", "lyrics": "Written lyrics", "prompt": "Studio note"}
        assert cover["audio_url"].endswith("/original.wav") and cover["audio_url"].startswith("http://127.0.0.1:")
        assert cover["lyrics"] == "Written lyrics" and cover["input"] == fields["style"]["text"]
        transcribed = [b["tracks"] for path, b in requests if path == TRANSCRIPT]
        assert sorted(transcribed) == [["cover"], ["original"]], transcribed
        expected = "Written lyrics" + fields["j1"]["sep"] + "Heard original" + fields["j2"]["sep"] + "Heard cover"
        chats = [b for path, b in requests if path == CHAT]
        assert len(chats) == 3
        assert chats[-1]["messages"][-1]["content"] == expected
        audit, = [b for path, b in requests if path == DECISION]
        assert audit["state"] == expected, audit["state"]
    return songs


def check_route(slug, requests):
    request, writer = ROUTES[slug]
    graph = json.loads(example(slug).read_text())
    fields = {n["id"]: n["fields"] for n in graph["nodes"]}
    guide = (ROOT / "guide/graph-format.html").read_text().split('id="choose-a-writer"', 1)[1]
    name = next(n["name"] for n in graph["nodes"] if n["id"] == writer)
    assert any(request in item and name in item for item in guide.split("<h2", 1)[0].split("</li>")), (
        slug, "expected guide prompt and writer together", request, name)
    checks = ["n2"] if writer == "n4" else ["n2", "n5"]
    assert len(requests) == 2 + len(checks), (slug, "unexpected call")
    decisions = [body for route, body in requests if route == DECISION]
    assert len(decisions) == len(checks)
    for body, key in zip(decisions, checks):
        assert body["state"] == request and body["model"] == fields[key]["model"]
        assert body["questions"]["answer"] == {"type": "noul", "instructions": fields[key]["question"]}
    context, reply = [body for route, body in requests if route == CHAT]
    for body, key, text in [(context, "n3", request), (reply, writer, request + "\n\nPoint to cover\nn3")]:
        assert body["model"] == fields[key]["model"], slug
        assert body["messages"] == [{"role": "system", "content": fields[key]["system"]},
                                     {"role": "user", "content": text}], (slug, key, body["messages"])
    # Shared context and the first decision may arrive in either order.
    return decisions, context, reply


def check(slug, requests, origin):
    if slug in ROUTES:
        return check_route(slug, requests)
    if slug == BOAT:
        return check_boat(requests, origin)
    if slug == "dragon-svg":
        return check_dragon(requests)
    if slug in SONGS:
        return check_songs(slug, requests)
    if slug in WRITERS:
        return check_writers(slug, requests)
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
            for slug in (BOAT, "dragon-svg", *SONGS, "gingerbread-train", "vibemv-kid", "fox-beach", "harvest-depth",
                         "model-casting", "owl", *WRITERS, *ROUTES):
                reference = check(slug, capture(server, folder, slug, runners[0]), server.origin)
                for runner in runners[1:]:
                    actual = check(slug, capture(server, folder, slug, runner), server.origin)
                    assert actual == reference, f"{slug} {runner} model inputs differ"
                print(slug + " model inputs match")
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
