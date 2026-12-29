// Static same-origin worker. Closing, changing the input or stopping a long
// render terminates the worker, including synchronous convolution in progress.
import { accelerate, generate, readMaterial, verifyMaterial } from "./material.mjs";
import { resource } from "../ui.mjs";

const bytesOf = data => Uint8Array.from(atob(data), c => c.charCodeAt(0)).buffer;
const models = new Map();
let fast;
const ids = {
  model: "60cea1f38c64c07f5a896cb43f18c99b3b50b04527adabff7911b6e988edbb61",
  relief: "e3233f4cac95a83780c196e1bf399224cafc1987c7c3b1047e7fcd37c2a796d1",
};

async function load(id) {
  if (!Object.hasOwn(ids, id)) throw new Error("Unknown surface");
  if (models.has(id)) return models.get(id);
  const base = "./materials/" + id + "/";
  const [spec, kernel] = await Promise.all([
    resource(base + "model.json"), resource("./materials/conv.json").catch(() => null)
  ]);
  if (spec.sha256 !== ids[id]) throw new Error("Mismatched surface model");
  const bytes = bytesOf(spec.f32le);
  let model = globalThis.crypto?.subtle
    ? await verifyMaterial(spec, bytes)
    : readMaterial(spec, bytes); // local development on non-secure LAN origins
  if (fast) model.fast = fast;
  else if (kernel) {
    try { model = await accelerate(model, bytesOf(kernel.wasm)); }
    catch { /* Pure JS still runs on browsers without WebAssembly SIMD. */ }
  }
  // The two models run serially and can share one SIMD scratch space.
  fast = model.fast;
  models.set(id, model);
  return model;
}

self.onmessage = async ({ data: { id, tile } }) => {
  try {
    const model = await load(id);
    const { normalGL, roughness, finish } = generate(model, tile, progress => self.postMessage({ progress }));
    self.postMessage({ normalGL, roughness, finish, weightsSHA256:ids[id], simd: !!model.fast }, [normalGL.buffer, roughness.buffer]);
  } catch (error) {
    console.warn("Surface worker", error);
    self.postMessage({ failed: true });
  }
};
