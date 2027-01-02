// The geometry library, started from the bytes of its .wasm. A fresh one each time: its solids are only freed together with it.
import Module from "manifold-3d";
let compiled = null;
export async function geometry(bytes) {
  compiled ||= await WebAssembly.compile(bytes);
  const m = await Module({ instantiateWasm: (imports, done) => { WebAssembly.instantiate(compiled, imports).then((i) => done(i, compiled)); return {}; } });
  m.setup(); return m;
}
