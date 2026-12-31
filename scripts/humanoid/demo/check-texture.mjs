#!/usr/bin/env node
// Keep glTF UVs upright in the editor's unrigged 3D input. Both a direct
// ImageBitmap upload and the power-of-two canvas resize must obey the same
// orientation. This synthetic GLB has a red top and a blue bottom.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const engine = process.env.NANOODLE_TEST_BROWSER || "chromium";
const sdk = process.env.NANOODLE_JS || resolve(import.meta.dirname, "../../../../nanoodle-js");
const { stageKitSource } = await import(pathToFileURL(resolve(sdk, "src/stage-kit.mjs")));
assert.ok(["chromium", "webkit", "firefox"].includes(engine));
const playwright = await import(
  process.env.NANOODLE_PLAYWRIGHT ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)) : "playwright"
);
const browser = await playwright[engine].launch({ executablePath: process.env["NANOODLE_" + engine.toUpperCase()] || undefined });

async function check(size) {
  const texture = document.createElement("canvas");
  texture.width = texture.height = size;
  const ctx = texture.getContext("2d");
  ctx.fillStyle = "red";
  ctx.fillRect(0, 0, size, size / 2);
  ctx.fillStyle = "blue";
  ctx.fillRect(0, size / 2, size, size / 2);
  const png = new Uint8Array(await (await new Promise((resolve) => texture.toBlob(resolve))).arrayBuffer());
  const vertices = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]);
  const uvs = new Float32Array([0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0]);
  const data = new Uint8Array((vertices.byteLength + uvs.byteLength + png.byteLength + 3) & ~3);
  data.set(new Uint8Array(vertices.buffer));
  data.set(new Uint8Array(uvs.buffer), vertices.byteLength);
  data.set(png, vertices.byteLength + uvs.byteLength);
  const gltf = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, material: 0 }] }],
    buffers: [{ byteLength: data.length }],
    bufferViews: [
      { buffer: 0, byteLength: vertices.byteLength },
      { buffer: 0, byteOffset: vertices.byteLength, byteLength: uvs.byteLength },
      { buffer: 0, byteOffset: vertices.byteLength + uvs.byteLength, byteLength: png.length },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 6, type: "VEC3", min: [-1, -1, 0], max: [1, 1, 0] },
      { bufferView: 1, componentType: 5126, count: 6, type: "VEC2" },
    ],
    images: [{ bufferView: 2, mimeType: "image/png" }],
    textures: [{ source: 0 }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
  };
  const json = new TextEncoder().encode(JSON.stringify(gltf));
  const len = (json.length + 3) & ~3;
  const file = new Uint8Array(28 + len + data.length);
  new Uint32Array(file.buffer, 0, 5).set([0x46546c67, 2, file.length, len, 0x4e4f534a]);
  file.fill(32, 20, 20 + len);
  file.set(json, 20);
  new Uint32Array(file.buffer, 20 + len, 2).set([data.length, 0x004e4942]);
  file.set(data, 28 + len);
  // The first single-frame preview must be as complete as the second.
  // Some drivers discard part of a multisampled pass if image decoding
  // or mipmap generation interrupts it. Test the order even on software renderers.
  const model = window.kit3d.model(file);
  const image = model.parts[0].look.picture;
  await image.decode();
  const stage = window.kit3d.view(96, 96);
  try {
    const gl = stage.canvas.getContext("webgl2");
    const events = [];
    for (const name of ["texImage2D", "clear", "drawElements", "flush"]) {
      const original = gl[name];
      gl[name] = function (...args) {
        if (name !== "texImage2D" || args.at(-1) === image || args.at(-1) === texture) events.push(name);
        return original.apply(this, args);
      };
    }
    const scene = { eye: [0, 0, 3], look: [0, 0, 0], flat: 2.5, things: [{ model }], shadows: false };
    const read = () => {
      stage.draw(scene);
      const pixels = new Uint8Array(96 * 96 * 4);
      gl.readPixels(0, 0, 96, 96, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return pixels;
    };
    const first = read();
    if (events[0] !== "texImage2D" || !events.includes("drawElements") || events.at(-1) !== "flush")
      throw Error("Incomplete first pass: " + events);
    const second = read();
    if (first.some((v, i) => Math.abs(v - second[i]) > 3)) throw Error("First frame differs from second");
    const top = (72 * 96 + 48) * 4;
    if (first[top] <= first[top + 2] + 30) throw Error("Missing red top in Game");
    events.length = 0;
    stage.draw({ ...scene, shadows: true, screens: [{ picture: texture }] });
    if (events[0] !== "texImage2D" || events.filter((e) => e === "texImage2D").length !== 1)
      throw Error("Expected one new canvas upload before both passes: " + events);
  } finally {
    stage.close();
  }
  const host = document.createElement("div");
  host.style.cssText = "position:relative;width:300px;height:300px";
  document.body.appendChild(host);
  const create = HTMLCanvasElement.prototype.getContext;
  // Keep the actual rendered pixels available for readback after a paint.
  HTMLCanvasElement.prototype.getContext = function (kind, options) {
    return create.call(this, kind, kind === "webgl" ? { ...options, preserveDrawingBuffer: true } : options);
  };
  let failure, viewer;
  try {
    viewer = NanoodleGlbViewer.mount(host, file, { onError: (e) => (failure = e) });
    const canvas = host.querySelector("canvas");
    const gl = canvas.getContext("webgl");
    for (let i = 0; i < 240; i++) {
      await new Promise(requestAnimationFrame);
      if (failure) throw Error(failure);
      const { width, height } = canvas;
      const a = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, a);
      let red = 0,
        blue = 0,
        redSum = 0,
        blueSum = 0;
      for (let j = 0; j < a.length; j += 4) {
        const y = Math.floor(j / (4 * width)); // GL readback starts at the bottom
        if (a[j] - a[j + 2] > 100) {
          red++;
          redSum += y;
        }
        if (a[j + 2] - a[j] > 100) {
          blue++;
          blueSum += y;
        }
      }
      if (red > 500 && blue > 500) return { size, redY: redSum / red, blueY: blueSum / blue };
    }
    throw Error("Expected both colors in the model preview");
  } finally {
    HTMLCanvasElement.prototype.getContext = create;
    viewer?.destroy();
    host.remove();
  }
}
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: stageKitSource() });
  await page.addScriptTag({ path: resolve(import.meta.dirname, "../../../vendor/glb-viewer.js") });
  for (const size of [64, 94]) {
    const result = await page.evaluate(check, size);
    assert.ok(result.redY > result.blueY + 25, JSON.stringify(result));
  }
  console.log(engine + " • GLB colors, first frame and canvas uploads verified");
} finally {
  await browser.close();
}
