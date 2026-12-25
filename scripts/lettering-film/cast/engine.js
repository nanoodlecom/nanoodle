// Draws words out of a finish. A finish (casts.js, filled by archive.js) names a typeface and two small shaders: what the
// strokes are made of, and what the loose particles do. The strokes take their colour from 32 strands that drift
// between stored colours (colours.js).
import { fineness, grains, plate, setPage, sheetOf } from './letters.js';
import { across, along, context, dye, seedOf, strands } from './colours.js';
import * as glsl from './glsl.js';
import { casts, defaults } from './casts.js';

const cells = 8, tall = 5, luma = (r, g, b) => (.25 * r + .59 * g + .16 * b) / 255;
export const castFor = (name) => ({ ...defaults, ...casts[name] });

// options.software: allow a graphics chip emulated by the processor (slow, fine for a film).
export function castPen(canvas, { software = false } = {}) {
  if (!canvas || typeof WebGL2RenderingContext === 'undefined') return null;
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false });
  if (!gl) return null;
  const dbg = gl.getExtension('WEBGL_debug_renderer_info'), slow = !!dbg && /swiftshader|llvmpipe|softpipe|basic render/i.test(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL));
  if (slow && !software) return null;
  const parallel = gl.getExtension('KHR_parallel_shader_compile'), bright = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  const voices = new Map(), pages = new Map(), colours = new Float32Array(8); // finishes, uploaded pages, the two colours of the place
  let stage, visible = false, failed = false, layers = null, stored = 0;
  gl.disable(gl.DITHER);

  function start(vertex, fragment) {
    const id = gl.createProgram(), places = new Map();
    const parts = [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]].map(([type, source]) => { const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s); gl.attachShader(id, s); return s; });
    gl.linkProgram(id);
    return {
      id,
      at(name) { if (!places.has(name)) places.set(name, gl.getUniformLocation(id, name)); return places.get(name); },
      error: () => [gl.getProgramInfoLog(id), ...parts.map((s) => gl.getShaderInfoLog(s))].filter(Boolean).join('\n'),
      destroy() { parts.forEach((s) => gl.deleteShader(s)); gl.deleteProgram(id); },
    };
  }
  function texture(filter) {
    const id = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, id);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return id;
  }
  function target(w, h, format) {
    const id = texture(gl.NEAREST), frame = gl.createFramebuffer();
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, id, 0);
    return { id, frame, w, h, drop() { gl.deleteFramebuffer(frame); gl.deleteTexture(id); } };
  }
  const layer = start(glsl.quad, glsl.lay), grid = gl.createVertexArray(), corners = [];
  gl.bindVertexArray(grid);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  for (let y = 0; y < tall; y++) for (let x = 0; x < cells; x++) for (const [i, j] of [[0, 0], [1, 0], [0, 1], [0, 1], [1, 0], [1, 1]]) corners.push((x + i) / cells, (y + j) / tall);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(corners), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  const emblems = texture(gl.NEAREST), nothing = texture(gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));

  const linked = (program) => {
    if (program.ok !== undefined) return program.ok;
    if (parallel && !gl.getProgramParameter(program.id, parallel.COMPLETION_STATUS_KHR)) return undefined;
    program.ok = !!gl.getProgramParameter(program.id, gl.LINK_STATUS);
    if (!program.ok) console.warn('A finish did not compile', program.name, program.error());
    return program.ok;
  };
  function voice(name) {
    let v = voices.get(name);
    if (v) { voices.delete(name); voices.set(name, v); return v; } // the last one used goes last
    if (voices.size > 3) { const [old, gone] = voices.entries().next().value; gone.destroy(); voices.delete(old); }
    const cast = castFor(name), letters = start(glsl.letterVertex(cast), glsl.letterFragment(cast)), motes = cast.motes ? start(glsl.moteVertex(cast), glsl.moteFragment(cast)) : null;
    letters.name = name + ' letters'; if (motes) motes.name = name + ' motes';
    const sheet = texture(gl.LINEAR);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, strands * across, along);
    v = { name, cast, letters, motes, sheet, destroy() { letters.destroy(); motes?.destroy(); gl.deleteTexture(sheet); } };
    voices.set(name, v);
    return v;
  }

  // The strands at this moment.
  function paint(v, time) {
    if (v.woven === time) return;
    v.woven = time;
    v.dye ??= dye(v.cast.colours, seedOf(v.name));
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, v.sheet);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, strands * across, along, gl.RGBA, gl.UNSIGNED_BYTE, v.dye.at(time));
  }

  // The words of one page. The browser takes the next typeface of the list for a single letter that the first one lacks.
  const spelled = (name, rows) => { const c = castFor(name); return setPage(rows.map((r) => (c.upper ? r.toUpperCase() : r).replaceAll('…', '...')), c.letters, c.spread, c.leading); };
  function drop(key) { const page = pages.get(key); pages.delete(key); stored -= page.texels ?? 0; forget(page); }
  function forget(page) { for (const id of [page.ink, page.table, page.picture]) if (id) gl.deleteTexture(id); if (page.vao) { gl.deleteVertexArray(page.vao); gl.deleteBuffer(page.buffer); } }

  // Everything needed to draw this page, ahead of time and in small steps. Null: not ready yet, ask again. A long song has more pages
  // than fit on the chip: the ones used longest ago go, and are made again when they are asked for.
  function prepare(name, rows, em, deadline) {
    if (failed || gl.isContextLost()) return null;
    const v = voice(name), key = [name, em, v.cast.letters, v.cast.spread, ...rows].join('\n');
    let page = pages.get(key);
    if (!page) {
      page = spelled(name, rows); page.res = fineness(page, em, 9e6); page.plates = new Map();
    } else pages.delete(key);
    pages.set(key, page);
    if (page.ready) return page;
    if (linked(layer) === undefined) return null;
    for (const m of page.marks) if (!page.plates.has(m.text)) { page.plates.set(m.text, plate(m.text, page.family, m.width, page.res)); if (performance.now() >= deadline) return null; }
    const states = [v.letters, v.motes].filter(Boolean).map(linked);
    if (states.includes(undefined)) return null;
    if (states.includes(false)) { failed = true; return null; }
    if (!page.sheet) {
      const most = gl.getParameter(gl.MAX_TEXTURE_SIZE), sheet = page.sheet = sheetOf(page, Math.min(most, 6144));
      if (sheet.h > most) { failed = true; return null; }
      stored += page.texels = sheet.w * sheet.h;
      while (stored > 40e6 && pages.size > 1) drop(pages.keys().next().value);
      page.ink = texture(gl.LINEAR); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, sheet.w, sheet.h); page.sent = 0;
      if (sheet.colours) { page.picture = texture(gl.LINEAR); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, sheet.colours.w, sheet.colours.h); }
      page.table = texture(gl.NEAREST); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, page.marks.length, 3, 0, gl.RGBA, gl.FLOAT, sheet.table);
    }
    while (page.sent < page.sheet.all.length) { // one letter at a time
      const { plate: p, x, y } = page.sheet.all[page.sent++];
      gl.bindTexture(gl.TEXTURE_2D, page.ink); gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, p.w, p.h, gl.RGBA, gl.FLOAT, p.data);
      if (p.colours) { gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.bindTexture(gl.TEXTURE_2D, page.picture); gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, new ImageData(p.colours, p.w, p.h)); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); }
      if (performance.now() >= deadline) return null;
    }
    if (v.cast.motes) {
      page.vao = gl.createVertexArray(); page.buffer = gl.createBuffer();
      gl.bindVertexArray(page.vao); gl.bindBuffer(gl.ARRAY_BUFFER, page.buffer); gl.bufferData(gl.ARRAY_BUFFER, grains(page, v.cast.motes), gl.STATIC_DRAW);
      for (let i = 0; i < 2; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, 16 * i); }
      gl.bindVertexArray(null);
    }
    page.plates = null; page.sheet.all = []; page.sent = 0; page.ready = true;
    return page;
  }

  function uniforms(program, v, page, spot, take, music) {
    gl.useProgram(program.id);
    const u = (name) => program.at(name);
    gl.uniform4f(u('uStage'), stage.width, stage.height, 1, spot.em);
    gl.uniform4f(u('uLine'), page.width, page.marks.length, page.sheet.total, page.rows.length);
    gl.uniform4f(u('uTake'), take.enter, take.exit, take.age, take.amount);
    gl.uniform4f(u('uSound'), music.bass, music.level, music.air, music.flash);
    gl.uniform4f(u('uWave'), take.wave, take.wave > 0 ? take.force : 0, spot.seed, take.held);
    gl.uniform1f(u('uTime'), music.clock);
    gl.uniform3fv(u('uTone'), v.cast.tone);
    gl.uniform3fv(u('uFlare'), v.cast.flare);
    gl.uniform3f(u('uLight'), ...[0, 1, 2].map((i) => .5 + .5 * colours[i]));
    gl.uniform3f(u('uBed'), ...[3, 4, 5].map((i) => .5 + .5 * colours[i]));
    gl.uniform2fv(u('uLamp'), spot.lamp);
    gl.uniform4fv(u('uVoice[0]'), music.voice);
    gl.uniform4fv(u('uPath[0]'), spot.path);
    gl.uniform1f(u('uRes'), page.res);
    gl.uniform1f(u('uGrain'), spot.grain);
    [['uInk', page.ink], ['uMarks', page.table], ['uSheet', v.sheet], ['uEmblem', emblems], ['uPicture', page.picture ?? nothing]].forEach(([name, id], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, id); gl.uniform1i(u(name), i); });
  }
  // Draws one page. On a dark place straight onto the canvas; else every pass into a layer of its own, for end().
  function show(name, page, spot, take, music) {
    const v = voice(name);
    if (!page?.ready) return;
    paint(v, music.time);
    visible = true;
    gl.enable(gl.BLEND);
    for (const pass of layers?.on && layers.light ? [0, 1, 2, 3] : [0, 1, 3]) { // under the ink, the ink, its plain shape, grains
      const p = pass === 3 ? v.motes : v.letters;
      if (!p) continue;
      if (layers?.on) gl.bindFramebuffer(gl.FRAMEBUFFER, layers.all[[0, 1, 3, 2][pass]].frame);
      if (pass === 2) { gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE); } else { gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); }
      uniforms(p, v, page, spot, take, music);
      if (pass === 3) { gl.bindVertexArray(page.vao); gl.drawArrays(gl.POINTS, 0, v.cast.motes); continue; }
      gl.uniform1f(p.at('uPass'), pass);
      gl.bindVertexArray(grid);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6 * cells * tall, page.marks.length);
    }
    gl.blendEquation(gl.FUNC_ADD);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  function lay(cast, { ground, edge = 0, paint = 0, shade = 0, thin = 0 }, stats = 0) {
    gl.disable(gl.BLEND);
    gl.useProgram(layer.id);
    gl.bindVertexArray(null);
    ['uUnder', 'uBody', 'uMotes', 'uShape'].forEach((name, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, layers.all[i].id); gl.uniform1i(layer.at(name), i); });
    gl.uniform2f(layer.at('uGround'), ground, edge); gl.uniform1f(layer.at('uHaze'), cast.haze ?? 1); gl.uniform3fv(layer.at('uDeep'), cast.deep); gl.uniform1f(layer.at('uPaint'), (cast.paint ?? 0) * paint); gl.uniform1f(layer.at('uShade'), shade); gl.uniform1f(layer.at('uThin'), thin); gl.uniform1f(layer.at('uStats'), stats);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  return {
    slow,
    canvas,
    prepare,
    show,
    // Width in ems of some rows.
    measure: (name, rows) => spelled(name, rows).width,
    resize(size) {
      stage = size;
      if (canvas.width !== size.width) canvas.width = size.width;
      if (canvas.height !== size.height) canvas.height = size.height;
      gl.viewport(0, 0, size.width, size.height);
    },
    // letters: the typefaces in order; spread: space between letters.
    wear(name, { letters, spread }) { Object.assign(casts[name], { letters, spread }); const v = voice(name); Object.assign(v.cast, { letters, spread }); v.woven = null; },
    // light: 32 x 18 dots of the place. layered: will this film ever need the treatment for light places? ground: how much of it now.
    begin({ light, motif, layered, ground = 0, shade = 0 }) {
      if (light !== this.light) { this.light = light; context(light.rgb, colours); voices.forEach((v) => (v.woven = null)); }
      if (motif !== this.motif) { this.motif = motif; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, emblems); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8_SNORM, 768, 1, 0, gl.RG, gl.BYTE, motif); }
      gl.clearColor(0, 0, 0, 0);
      const { width: w, height: h } = canvas;
      if (layered && (layers?.w !== w || layers?.h !== h)) { layers?.all.forEach((l) => l.drop()); layers = { w, h, all: [0, 1, 2, 3].map((i) => target(w, h, bright && i < 3 ? gl.RGBA16F : gl.RGBA8)) }; }
      if (layers) { layers.on = layered; layers.light = ground + shade > 0; }
      if (layered) for (const l of layers.all) { gl.bindFramebuffer(gl.FRAMEBUFFER, l.frame); gl.clear(gl.COLOR_BUFFER_BIT); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (visible) gl.clear(gl.COLOR_BUFFER_BIT);
      visible = false;
    },
    // ground: how light the place behind the words is, edge: how much of an edge the letters need there, paint: how much colour pale ones take on, shade: how much shadow, thin: how much of the finish's black haze goes. All 0..1.
    end(name, place) { if (layers?.on && visible) lay(voice(name).cast, place); },
    // How light the letters themselves are, 0..1, from the layers as they are now.
    lightness(name) {
      const n = Math.max(1, Math.ceil(Math.max(canvas.width, canvas.height) / 320)), w = Math.floor(canvas.width / n), h = Math.floor(canvas.height / n), out = target(w, h, gl.RGBA8), px = new Uint8Array(4 * w * h);
      gl.viewport(0, 0, w, h); lay(voice(name).cast, { ground: 1 }, n);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); out.drop(); gl.viewport(0, 0, canvas.width, canvas.height);
      let sum = 0, all = 0;
      for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 90) { sum += px[i + 3] * luma(px[i], px[i + 1], px[i + 2]); all += px[i + 3]; }
      return all ? sum / all : 0;
    },
    rest() { for (const key of [...pages.keys()]) drop(key); }, // a film is done: its letters needn't stay on the chip
    get failed() { return failed || gl.isContextLost(); },
    get lost() { return gl.isContextLost(); },
  };
}

// The words lie on a straight line: 33 points with their up vectors.
export function freePath(spot, width, out) {
  for (let i = 0; i <= 32; i++) out.set([spot.cx + (i / 16 - 1) * width * spot.em / 2, spot.cy, 0, -spot.em], 4 * i);
  return out;
}
