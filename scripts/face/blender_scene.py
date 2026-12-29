"""Build and test editable Blender copies of the two example performances.

Use a fresh Python process with bpy 4.5.3. This never runs in an open document.
The GLBs contain the original data. The saved scenes need no add-on or script.
"""

import argparse
import json
import math
import tempfile
import wave
from contextlib import chdir
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

FPS = 60
CAST = {"pip": "Pip", "toast": "Toast Flip"}
MOUTH = "aa ee ih oh ou mbp fv ss sh l dd rr".split()
MIXER = "01  Gesture mixer"
VOICE = "02  Voice curves"
WORDS = dict(zip(MOUTH, "father bed see boat moon map fuel sun ship light day red".split()))


def load(path):
    return json.loads(path.read_text())


def read_glb(path):
    b = path.read_bytes()
    assert b[:4] == b"glTF" and b[16:20] == b"JSON"
    size = int.from_bytes(b[12:16], "little")
    g = json.loads(b[20 : 20 + size])
    payload = b[size + 28 :]
    face = g["asset"]["extras"]["nanoodleFace"]

    def column(k):
        a = g["accessors"][k]
        view = g["bufferViews"][a["bufferView"]]
        assert a["type"] == "SCALAR" and a["componentType"] == 5126 and "byteStride" not in view
        return np.frombuffer(payload, "<f4", a["count"], view.get("byteOffset", 0) + a.get("byteOffset", 0))

    curves = {}
    clip = next(c for c in g["animations"] if c["name"] == face["clip"])
    labels = dict(face["bindings"])
    for channel in clip["channels"]:
        keys = labels[channel["target"]["node"]]
        s = clip["samplers"][channel["sampler"]]
        assert s["interpolation"] == "LINEAR"
        t = column(s["input"])
        values = column(s["output"]).reshape(len(t), len(keys))
        for key, values_for_key in zip(keys, values.T):
            if key in curves:
                assert np.array_equal(curves[key][0], t)
                assert np.array_equal(curves[key][1], values_for_key)
            curves[key] = t, values_for_key
    return face, curves, g["animations"][0]["name"]


def import_and_check(path, face, curves, body):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.fps = FPS
    s.render.fps_base = 1
    assert bpy.ops.import_scene.gltf(filepath=str(path)) == {"FINISHED"}
    # Check Blender's own imported tracks before making a more convenient
    # central action. All shapes with the same name must read the same curve.
    original = bpy.data.actions.get(face["clip"])
    assert original and body in bpy.data.actions and len(original.slots) == len(face["bindings"])
    count, error = 0, 0.0
    for slot in original.slots:
        for fc in original.layers[0].strips[0].channelbag(slot).fcurves:
            name = json.loads(fc.data_path.removeprefix("key_blocks[").removesuffix("].value"))
            t, val = curves[name]
            frames = np.arange(round(face["seconds"] * FPS) + 1)
            actual = [fc.evaluate(float(i)) for i in frames]
            error = max(error, float(np.max(np.abs(actual - np.interp(frames / FPS, t, val)))))
            count += 1
    assert count == sum(len(labels) for _, labels in face["bindings"])
    print("Original import", path.name, count, "tracks, peak error", error, flush=True)
    assert error < 0.0001
    original.use_fake_user = True
    original.name = "Speech | imported tracks"
    s.frame_start = 1
    s.frame_end = round(face["seconds"] * FPS)
    for obj in bpy.data.objects:
        a = obj.animation_data
        if not a or not a.action:
            continue
        assert a.action.name == body
        a.action = None
        track = a.nla_tracks[body]
        track.mute = False
        strip = track.strips[0]
        if body == "Kickflip":
            # Finish on the plate. Keep the first sentence still for lip inspection.
            strip.extrapolation = "HOLD"
            strip.frame_start = 211
            strip.frame_end = 355
        else:
            strip.frame_start = 1
            strip.repeat = math.ceil(s.frame_end / (strip.action_frame_end - strip.action_frame_start))
    return s


def collection(scene, name):
    group = bpy.data.collections.new(name)
    scene.collection.children.link(group)
    return group


def create(group, name, data=None):
    obj = bpy.data.objects.new(name, data)
    group.objects.link(obj)
    return obj


def value(obj, name, hint, default=0.0):
    obj[name] = float(default)
    obj.id_properties_ui(name).update(
        default=default, min=0, max=1, soft_min=0, soft_max=1, precision=3, description=hint
    )


def animation(voice, curves):
    for name, (t, val) in curves.items():
        value(voice, name, "Edit the recorded " + name + " in the Graph Editor.")
        data_path = '["' + name + '"]'
        voice.keyframe_insert(data_path=data_path, frame=1, group="Voice")
        action = voice.animation_data.action
        action.name = "Voice | edit these curves"
        fc = action.fcurves.find(data_path)
        fc.keyframe_points.add(len(t) - 1)
        fc.keyframe_points.foreach_set("co", np.column_stack((1 + FPS * t, val)).astype(np.float32).ravel())
        for point in fc.keyframe_points:
            point.interpolation = "LINEAR"
        fc.update()


def drive(key, mixer, voice, poses):
    # Use only Blender's built-in simple expressions. The unedited file follows
    # the voice. Sliders fade in a new pose on the corresponding part of the face.
    d = key.driver_add("value").driver
    d.type = "SCRIPTED"

    def var(symbol, obj, prop):
        v = d.variables.new()
        v.name = symbol
        v.type = "SINGLE_PROP"
        v.targets[0].id = obj
        v.targets[0].data_path = '["' + prop + '"]'
        return symbol

    var("v", voice, key.name)
    var("w", mixer, "voice")
    lips = key.name in poses["aa"]
    special = "mbp" if lips else "blink"
    parts = [p for p in poses if (p in MOUTH) == lips and p != special]
    symbols, terms = [], []
    for i, p in enumerate(parts):
        letter = var("abcdefghijk"[i], mixer, p)
        symbols.append(letter)
        k = poses[p].get(key.name, 0)
        if k:
            terms.append(f"{letter}*{k}")
    total = "(" + "+".join(symbols) + ")"
    partial = "(" + ("+".join(terms) or "0") + ")"
    priority = poses[special].get(key.name, 0)
    if lips:
        var("z", mixer, special)
        expr = f"v*w*max(0,1-z-{total})+{partial}*min(1,(1-z)/max(.000001,{total}))+z*{priority}"
    else:
        expr = f"v*w*max(0,1-{total})+{partial}/max(1,{total})"
        if priority:
            var("z", mixer, special)
            expr = f"max({expr},z*{priority})"
    d.expression = expr
    assert d.expression == expr and d.is_simple_expression, (key.name, expr)


def controllers(scene, face, curves):
    group = collection(scene, "01  Face controls")
    mixer, voice = (create(group, name) for name in (MIXER, VOICE))
    for ob in (voice, mixer):
        ob.empty_display_size = 0.16
        ob.hide_render = True
        ob.show_name = True
    mixer.location = (-1.5, 0, 0.3)
    voice.location = (-1.5, 0, 0.08)
    value(mixer, "voice", "Strength of the original facial performance. The sound keeps playing.", 1.0)
    for k in face["poses"]:
        description = "Mouth shape in “" + WORDS[k] + "”" if k in WORDS else "Expression • " + k
        value(mixer, k, description + ". Zero releases this gesture.")
    animation(voice, curves)
    for keys in bpy.data.shape_keys:
        keys.animation_data_clear()
        for key in list(keys.key_blocks)[1:]:
            drive(key, mixer, voice, face["poses"])
    for ob in bpy.context.selected_objects:
        ob.select_set(False)
    mixer.select_set(True)
    bpy.context.view_layer.objects.active = mixer
    return mixer


def voice_track(scene, base):
    with chdir(base.parent):
        sound = scene.sequence_editor_create().strips.new_sound(
            "Pip" if base.name == "pip" else "Pop quiz", base.name + ".wav", 1, 1
        )
        sound.sound.pack()
    assert sound.frame_duration == scene.frame_end
    assert sound.sound.packed_file
    sound.sound.filepath = "//" + base.name + ".wav"
    sound.show_waveform = True
    scene.sync_mode = "AUDIO_SYNC"
    scene.use_audio_scrub = True
    scene.render.use_sequencer = False
    cues = load(base.with_name(base.name + "-speech.cues.json"))
    for entry in cues["mouthCues"] + cues.get("expressions", []):
        if entry["value"] in MOUTH + ["rest"] and entry["value"] != "mbp":
            continue
        scene.timeline_markers.new(entry["value"].upper(), frame=1 + round(entry["start"] * FPS))
    bpy.data.texts.new("Mouth and expression cues.json").write(json.dumps(cues, indent=2))


def setup_view(scene, name):
    stage = collection(scene, "03  Stage")
    target = Vector((0.06, 0, 2.62) if name == "toast" else (0, 0, 1.6))

    def light(label, xyz, power, color, size):
        lamp = bpy.data.lights.new(label, "AREA")
        lamp.energy = power
        lamp.color = color
        lamp.shape = "DISK"
        lamp.size = size
        obj = create(stage, label, lamp)
        obj.location = xyz
        obj.rotation_euler = (target - obj.location).to_track_quat("-Z", "Y").to_euler()

    light("Key  |  silk", (-4.5, -5, 7), 690, (1.0, 0.84, 0.68), 4)
    light("Fill  |  sky", (4.2, -3.5, 4.1), 420, (0.6, 0.81, 1.0), 4)
    light("Rim  |  daylight", (1.1, 2.4, 5.7), 660, (0.52, 0.82, 1.0), 3.6)
    light("Bounce  |  front", (0.0, -3.2, 0.6), 105, (0.96, 0.69, 0.58), 2.0)
    scene.world = bpy.data.worlds.new("Night sky")
    scene.world.color = (0.065, 0.1, 0.16)
    mat = bpy.data.materials.new("Ink blue  |  seamless")
    mat.diffuse_color = (0.015, 0.036, 0.082, 1)
    mat.roughness = 0.84
    profile = (
        [(-18, -0.023)]
        + [(2 + 3 * math.sin(a), 2.977 - 3 * math.cos(a)) for a in np.linspace(0, np.pi / 2, 32)]
        + [(5, 25)]
    )
    mesh = bpy.data.meshes.new("Sweep")
    mesh.from_pydata(
        [(x, y, z) for y, z in profile for x in (-24, 24)],
        [],
        [(i, i + 1, i + 3, i + 2) for i in range(0, 2 * len(profile) - 2, 2)],
    )
    mesh.materials.append(mat)
    for poly in mesh.polygons:
        poly.use_smooth = True
    create(stage, "Cyclorama", mesh)
    cam = create(stage, "Camera  |  performance", bpy.data.cameras.new("Portrait"))
    cam.location = target + Vector((0.25, -13.5, 1.05) if name == "toast" else (0.34, -9.6, 0.55))
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = 89
    if name == "toast":
        # Open the framing just before the jump, then ease back to the face.
        for frame, height, lens in (
            (1, 1.67, 101),
            (215, 1.67, 101),
            (251, 2.43, 75),
            (278, 2.53, 72),
            (299, 2.47, 73),
            (335, 1.73, 99),
            (355, 1.67, 101),
        ):
            cam.location.z = height + 1.05
            cam.data.lens = lens
            cam.keyframe_insert(data_path="location", index=2, frame=frame)
            cam.data.keyframe_insert(data_path="lens", frame=frame)
    cam.data.passepartout_alpha = 1
    scene.camera = cam
    scene.render.resolution_x = scene.render.resolution_y = 1080
    scene.render.resolution_percentage = 100
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 48
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 5
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.render.filepath = "//frames/" + name + "-"
    for area in bpy.context.screen.areas:
        space = area.spaces.active
        if area.type == "VIEW_3D":
            space.region_3d.view_perspective = "CAMERA"
            space.region_3d.view_camera_zoom = 12
            space.overlay.show_overlays = False
            space.shading.type = "SOLID"
            space.shading.color_type = "MATERIAL"
            space.shading.studio_light = "paint.sl"
        elif area.type == "PROPERTIES":
            space.context = "OBJECT"
    for screen in bpy.data.screens:
        for area in screen.areas:
            for space in area.spaces:
                if space.type == "FILE_BROWSER" and space.params:
                    space.params.directory = b"//"
    scene.frame_set(1)


def check_audio(scene, original):
    # Read back the mix from the saved file with no external WAV beside it.
    def read(path):
        with wave.open(str(path)) as wav:
            assert wav.getsampwidth() == 2
            samples = np.frombuffer(wav.readframes(wav.getnframes()), "<i2").reshape(-1, wav.getnchannels())
            return samples.mean(1), wav.getframerate()

    with tempfile.TemporaryDirectory() as d:
        out = Path(d) / "mix.wav"
        result = bpy.ops.sound.mixdown(filepath=str(out), container="WAV", codec="PCM", format="S16", accuracy=256)
        assert result == {"FINISHED"}
        ref, rate = read(original)
        mix, target_rate = read(out)
    assert target_rate % rate == 0 and len(mix) >= len(ref) * target_rate // rate
    at_zero = np.corrcoef(ref, mix[:: target_rate // rate][: len(ref)])[0, 1]
    assert abs(len(mix) / target_rate - len(ref) / rate) < 1 / FPS and at_zero > 0.998
    print("Audio correlation at zero offset", round(float(at_zero), 6))


def build(root, out, name):
    path = root / (name + "-speech.glb")
    face, curves, body = read_glb(path)
    scene = import_and_check(path, face, curves, body)
    scene.name = CAST[name] + "  |  Voice studio"
    group = collection(scene, "02  Character")
    for obj in list(scene.collection.objects):
        scene.collection.objects.unlink(obj)
        group.objects.link(obj)
    controllers(scene, face, curves)
    voice_track(scene, root / name)
    setup_view(scene, name)
    bpy.data.texts.new("Start here").write(
        CAST[name] + " in Nanoodle\n\n"
        "Press Space to play the line. Audio is packed. Use the camera view for the whole motion.\n"
        "Select 01  Gesture mixer in the Outliner. Open Object Properties, then Custom Properties.\n"
        "Set voice to 0 to pose in silence on the face. The sound has its own strip in the Sequencer.\n"
        "Set a gesture to 1 to hold it or keyframe it. Return it to zero to release it.\n"
        "Select 02  Voice curves to edit the individual controls in the Graph Editor.\n"
        "Timeline markers label M/B/P closures and expressions. See the second text block for all timings.\n"
        "The original Speech action is also stored for reference. The body has its own NLA strip.\n"
        "This scene is an editable copy. Return to Voice Studio to update the game or export a GLB.\n"
    )
    dest = out / (CAST[name] + ".blend")
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(dest), compress=True, relative_remap=False)
    print("Saved", dest.name, dest.stat().st_size, flush=True)


def check(root, out, name, render=False):
    face, curves, body = read_glb(root / (name + "-speech.glb"))
    path = out / (CAST[name] + ".blend")
    bpy.ops.wm.open_mainfile(filepath=str(path), use_scripts=False)
    s = bpy.context.scene
    assert s.sequence_editor.strips[0].sound.packed_file
    assert bpy.data.objects[MIXER] == bpy.context.view_layer.objects.active
    assert body in bpy.data.actions
    check_audio(s, root / (name + ".wav"))
    if name == "toast":
        top = bpy.data.objects["Toast"]
        s.frame_set(1)
        first = top.matrix_world.translation.z
        s.frame_set(281)
        assert top.matrix_world.translation.z > first + 1.5
        s.frame_set(360)
        assert abs(top.matrix_world.translation.z - first) < 1e-4
    mixer = bpy.data.objects[MIXER]
    parts = [(k.name, k) for keys in bpy.data.shape_keys for k in list(keys.key_blocks)[1:]]
    assert len(parts) == sum(len(keys) for _, keys in face["bindings"])
    assert {p[0] for p in parts} == set(curves)

    def read(frame):
        s.frame_set(frame)
        return np.array([k.value for _, k in parts])

    sample = np.arange(s.frame_end) / FPS
    expected = np.stack([np.interp(sample, *curves[n]) for n, k in parts], 1)
    got = np.stack([read(i + 1) for i in range(s.frame_end)])
    error = np.abs(expected - got)
    print("Playback", name, got.shape, float(error.max()), flush=True)
    assert error.max() < 0.00015
    assert all(
        f.driver.is_valid and f.driver.is_simple_expression
        for k in bpy.data.shape_keys
        for f in k.animation_data.drivers
    )
    mixer["voice"] = 0.0
    for pose, values in face["poses"].items():
        mixer[pose] = 1.0
        mixer.update_tag()
        expected = np.array([values.get(n, 0.0) for n, k in parts])
        got = read(26)
        assert np.max(np.abs(got - expected)) < 0.00001, (pose, got, expected)
        mixer[pose] = 0.0
    mixer["aa"] = mixer["mbp"] = 1.0
    mixer.update_tag()
    assert all(abs(x) < 1e-6 for (key, _), x in zip(parts, read(24)) if key == "jawOpen")
    print("Poses checked", len(face["poses"]), "and M/B/P override", flush=True)
    if render:
        mixer["aa"] = mixer["mbp"] = 0.0
        mixer["voice"] = 1.0
        mixer.update_tag()
        s.frame_set(46 if name == "pip" else 123)
        s.render.filepath = str(out / (name + "-preview.png"))
        s.render.resolution_percentage = 100
        s.cycles.samples = 28
        s.render.threads_mode = "FIXED"
        s.render.threads = 3
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    if not bpy.app.background or not bpy.app.module:
        raise SystemExit("Use the bpy module in a fresh Python process.")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("work", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--only", choices=list(CAST))
    parser.add_argument("--check-only", action="store_true")
    parser.add_argument("--render", action="store_true")
    args = parser.parse_args()
    root, dest = args.work.resolve(), args.out.resolve()
    dest.mkdir(exist_ok=True, parents=True)
    for name in [args.only] if args.only else CAST:
        if not args.check_only:
            build(root, dest, name)
        check(root, dest, name, args.render)
