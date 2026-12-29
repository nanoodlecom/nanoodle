// Compare the baked weights in the Game kit to an independent glTF player.
// The Three.js development dependency is needed only for this offline check.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { AnimationMixer, LoopOnce } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
const sdk = resolve(process.env.NANOODLE_JS || "../nanoodle-js");
const { stageKit } = await import(pathToFileURL(resolve(sdk, "src/stage-kit.mjs")));
const path = resolve(process.argv[2] || "face-runs");
const names = ["pip-auto", "pip-guided", "pip-speech", "toast-speech"];
globalThis.Image = class {};
globalThis.window = {};
stageKit();
const kit = window.kit3d;
delete globalThis.window;
for (const name of names) {
  const raw = readFileSync(resolve(path, name + ".glb"));
  const actor = kit.model(raw);
  const glb = await new GLTFLoader().parseAsync(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), "");
  const clip = glb.animations.find((a) => a.name === "Speech");
  assert(Math.abs(clip.duration - actor.face.seconds) < 1e-5);
  assert.equal(new Set(clip.tracks.map((t) => t.name)).size, clip.tracks.length, "A mesh received two weight tracks");
  const mixer = new AnimationMixer(glb.scene);
  const action = mixer.clipAction(clip);
  action.setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  const meshes = [];
  glb.scene.traverse((obj) => {
    if (!obj.isMesh || !obj.morphTargetInfluences) return;
    let n = obj,
      id;
    while (n && id == null) {
      id = glb.parser.associations.get(n)?.nodes;
      n = n.parent;
    }
    assert(Number.isInteger(id));
    meshes.push([id, obj]);
  });
  const targets = glb.parser.json.animations.find((a) => a.name === "Speech").channels.map((c) => c.target.node);
  assert.deepEqual(new Set(meshes.map(([i]) => i)), new Set(targets));
  let count = 0,
    maxError = 0,
    peak = 0;
  const times = [
    ...Array.from({ length: Math.ceil(clip.duration * 60) }, (_, i) => i / 60),
    clip.duration,
    0.27,
    1.992,
    0.03,
    clip.duration / 2,
  ];
  for (const t of times) {
    action.reset().play();
    mixer.setTime(t);
    const weights = kit.pose(actor, { speech: t }).morph;
    for (const [id, obj] of meshes) {
      const m = weights.get(id);
      assert.equal(m.length, obj.morphTargetInfluences.length);
      for (let i = 0; i < m.length; i++) {
        const diff = Math.abs(m[i] - obj.morphTargetInfluences[i]);
        assert(Number.isFinite(diff));
        if (diff > maxError) maxError = diff;
        peak = Math.max(peak, m[i]);
        count++;
      }
    }
  }
  console.log(name, {
    body: glb.animations[0].name,
    nodes: targets.length,
    meshes: meshes.length,
    sampled: times.length,
    count,
    maxError,
    peak,
  });
  assert(peak > 0.5 && count > 1000 && maxError < 0.000001);
}
