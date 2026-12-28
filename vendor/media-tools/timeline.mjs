// Local picker for Trim audio, Trim video and Video → frames. It only reads a
// file that the editor or form already holds. The exported app packs this file.
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const value = (x, fallback) => Number.isFinite(parseFloat(x)) ? parseFloat(x) : fallback;
const set = x => x != null && x !== "";
const millisecond = x => Math.round(x * 1000) / 1000;
const seconds = x => millisecond(x) + " s";
const FALLBACK = "Preview unavailable. You can still enter the times.";
const BYTE_LIMIT = 16 * 1024 * 1024;

// Blank length means the rest of a video but 30 seconds of audio. The actual
// selection stops at the end of the file. Merely opening it never edits a field.
export function clipRange(type, fields, duration) {
  const frames = type === "vframes", start = value(frames ? fields.startSec : fields.start, 0);
  const length = value(fields.length, 0);
  const end = frames ? value(fields.endSec, duration) : start + (length > 0 ? length : type === "trim" ? 30 : duration);
  return { start: clamp(start, 0, duration), end: clamp(end, 0, duration),
    invalid: start < 0 || end < start || start >= duration || (!frames && length < 0) };
}

// The MP4 reader shares its presentation order and exact selection with Run.
// Where Run uses native seeks, show those same times. A frame count cannot
// be inferred from a duration, so never approximate a stride with a fixed FPS.
export function frameTimes(fields, duration, index, webm = false) {
  const count = clamp(parseInt(fields.frames, 10) || 1, 1, 48), fromEnd = (fields.dir || "end") === "end";
  const byTime = ![fields.startSec, fields.endSec, fields.stride].some(set);
  const stride = set(fields.stride) ? Number(fields.stride) : undefined;
  const gap = Math.max(0, value(fields.gap, .5));
  const { start, end, invalid } = clipRange("vframes", fields, duration);
  if (invalid || stride !== undefined && !(Number.isSafeInteger(stride) && stride > 0)) return [];
  if (index) {
    try {
      const picks = index.choose({ start, end, gap, stride, count, fromEnd, byTime });
      if (picks) return picks.map(index.seconds);
    } catch { return []; }
  }
  if (!byTime && (!webm || stride || count > 1 && gap === 0)) return null;
  const last = Math.min(end, Math.max(0, duration - .001)), picks = [];
  for (let i = 0; i < count; i++) {
    const at = fromEnd ? last - i * gap : start + i * gap;
    if (!byTime && (at < start - 1e-9 || at > last + 1e-9)) break;
    picks.push(clamp(at, start, last));
  }
  return picks;
}

// Return only the fields that a drag owns. A wired length travels with the
// start. An open-ended video keeps following the end if the source changes.
export function moveEndpoint(type, fields, duration, side, time, lockedLength = false) {
  const { start, end } = clipRange(type, fields, duration), frames = type === "vframes";
  const left = side === "start", min = frames ? 0 : .1;
  const bound = lockedLength ? duration : end;
  const at = left ? clamp(millisecond(time), 0, Math.max(0, millisecond(bound - min)))
    : clamp(millisecond(time), millisecond(start + min), duration);
  if (frames) return left ? { startSec: at === 0 ? "" : at } : { endSec: millisecond(at) >= millisecond(duration) ? "" : at };
  const change = left ? { start: at } : {};
  if (!lockedLength) {
    const toEnd = type === "trimvideo" && (left ? !set(fields.length) : millisecond(at) >= millisecond(duration));
    change.length = toEnd ? "" : Math.max(min, millisecond(left ? end - at : at - start));
  }
  return change;
}

// Metadata and native playback are enough for a large file. Only copy a small
// file to build the waveform or read the MP4 index. CSP excludes fetch(data:).
async function smallFile(src, signal) {
  if (/^data:/i.test(src)) {
    if (src.length > BYTE_LIMIT * 4 / 3 + 256) return;
    const comma = src.indexOf(",");
    if (!/;base64$/i.test(src.slice(0, comma))) return;
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(src.slice(comma + 1));
    const data = atob(src.slice(comma + 1)), bytes = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i);
    return bytes;
  }
  if (!/^blob:/i.test(src)) return;
  const r = await fetch(src, { signal });
  if (!r.ok || !r.headers.has("content-length") || Number(r.headers.get("content-length")) > BYTE_LIMIT) {
    await r.body?.cancel();
    return;
  }
  return new Uint8Array(await r.arrayBuffer());
}

async function waveform(src, duration, canvas, signal) {
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (!Offline || duration > 300) return false;
  const data = await smallFile(src, signal);
  if (!data || signal.aborted) return false;
  // Keep a short sample at listening quality, with at most 2.4M values per
  // channel. Long files only need a low-rate envelope for the display.
  const rate = duration <= 60 ? 32000 : duration <= 150 ? 16000 : 8000;
  const audio = await new Offline(1, 1, rate).decodeAudioData(data.buffer);
  if (signal.aborted || !canvas.isConnected) return false;
  const peaks = new Float32Array(clamp(Math.floor(canvas.clientWidth / 3), 64, 320)), step = audio.length / peaks.length;
  canvas.width = peaks.length * 6;
  for (let c = 0; c < Math.min(2, audio.numberOfChannels); c++) {
    const samples = audio.getChannelData(c);
    for (let i = 0; i < peaks.length; i++)
      for (let j = Math.floor(i * step), stop = Math.floor((i + 1) * step); j < stop; j++)
        peaks[i] = Math.max(peaks[i], Math.abs(samples[j]));
  }
  const ctx = canvas.getContext("2d"), max = Math.max(.01, ...peaks);
  ctx.fillStyle = "#6ee7b7";
  peaks.forEach((peak, i) => {
    const half = Math.max(1, peak / max * 54);
    ctx.fillRect(i * 6, 60 - half, 4, half * 2);
  });
  return audio;
}

function release(media) {
  media.pause();
  media.removeAttribute("src");
  media.load();
}

// Only six native seeks, using a separate muted reader so scrubbing and
// playback never race with a seek that belongs to the strip.
async function filmstrip(src, duration, canvas, signal) {
  const video = document.createElement("video");
  video.muted = video.playsInline = true;
  const tile = clamp(Math.round(canvas.clientWidth / 6 * 120 / 46), 48, 480);
  canvas.width = tile * 6;
  const ctx = canvas.getContext("2d");
  const wait = (event, time) => new Promise((resolve, reject) => {
    let callback, fallback, sought, shown = false;
    const from = video.currentTime;
    const finish = e => {
      clearTimeout(timer);
      clearTimeout(fallback);
      if (callback != null) video.cancelVideoFrameCallback(callback);
      signal.removeEventListener("abort", finish);
      video.removeEventListener("error", finish);
      video.removeEventListener(event, ready);
      if (e?.type === event && canvas.isConnected) resolve(); else reject();
    };
    // The seek can finish while drawImage still sees the last tile. Wait for
    // this picture too, allowing for paused players that send no callback.
    const frame = (_, { mediaTime }) => {
      if (mediaTime <= from || mediaTime > time + 1e-6) {
        callback = video.requestVideoFrameCallback(frame);
        return;
      }
      shown = true;
      if (sought) finish(sought);
    };
    const ready = e => {
      if (time == null || shown) return finish(e);
      sought = e;
      fallback = setTimeout(() => finish(e), 200);
    };
    const timer = setTimeout(finish, 2500);
    signal.addEventListener("abort", finish, { once: true });
    video.addEventListener("error", finish);
    video.addEventListener(event, ready);
    if (time != null) {
      callback = video.requestVideoFrameCallback?.(frame);
      video.currentTime = time;
    }
  });
  try {
    // WebKit requires a rendered video to copy pixels onto a canvas.
    video.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;visibility:hidden;pointer-events:none";
    document.body.append(video);
    video.src = src;
    await wait("loadeddata");
    const scale = Math.max(tile / video.videoWidth, 120 / video.videoHeight);
    const w = tile / scale, h = 120 / scale;
    for (let i = 0; i < 6; i++) {
      if (signal.aborted) return false;
      await wait("seeked", duration * (i + .5) / 6);
      ctx.drawImage(video, (video.videoWidth - w) / 2, (video.videoHeight - h) / 2, w, h, i * tile, 0, tile - 1, 120);
    }
    return true;
  } finally { video.remove(); release(video); }
}

function timelineStyle() {
  if (document.querySelector("style[data-timeline-style]")) return;
  const style = document.createElement("style");
  style.dataset.timelineStyle = "";
  style.textContent = `
[data-media-timeline]{--edge:#63d5ed;color:var(--dim,#bcc5d8);font-size:.75rem;line-height:1.35;min-width:0;font-variant-numeric:tabular-nums}
[data-media-timeline][hidden],[data-media-timeline] [hidden]{display:none!important}
[data-media-timeline] video{width:100%;display:block;object-fit:contain;height:120px;border-radius:.45rem;background:#090d16;margin-bottom:.4rem}
[data-media-timeline] .clip-strip{margin:0 15px;position:relative;cursor:ew-resize;touch-action:none;user-select:none;background:#101928}
[data-media-timeline] canvas{width:100%;height:46px;display:block}
[data-media-timeline] .clip-span{position:absolute;inset-block:0;box-shadow:inset 0 2px var(--edge),inset 0 -2px var(--edge)}
[data-media-timeline] .clip-dim{position:absolute;inset-block:0;background:#060811b5}
[data-media-timeline] [role=slider]{display:grid;place-items:center;width:15px;position:absolute;inset-block:0;z-index:1;background:var(--edge);color:#102132;touch-action:none;cursor:ew-resize}
[data-media-timeline] [role=slider]:before{content:"";position:absolute;inset:0 -5px}
[data-media-timeline] [role=slider]:after{content:"";width:2px;height:15px;background:currentColor;border-radius:3px}
[data-media-timeline] [role=slider]:focus-visible{outline:2px solid #fff;outline-offset:1px;z-index:2}
[data-media-timeline] [role=slider][aria-disabled=true]{background:#9ea8b9;cursor:default}
[data-media-timeline] [data-edge=start]{right:100%;border-radius:6px 0 0 6px}
[data-media-timeline] [data-edge=end]{left:100%;border-radius:0 6px 6px 0}
[data-media-timeline] .clip-tick{position:absolute;top:6px;width:2px;height:9px;transform:translateX(-1px);background:#fff;box-shadow:0 0 2px #000}
[data-media-timeline] .clip-head{top:0;height:100%;background:#ffcf6b;box-shadow:0 0 3px #111}
[data-media-timeline] .clip-line{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.25rem;margin-top:.32rem}
[data-media-timeline] .clip-ends{font-size:.69rem;color:var(--dim,#bcc5d8);margin-top:.18rem}
[data-media-timeline] .clip-line button{padding:.32rem .5rem;min-height:32px;min-width:32px;cursor:pointer;font:inherit;font-weight:600;color:var(--ink,#eff3fc);border-radius:.45rem;border:1px solid var(--line,#363e50);background:var(--panel2,#1a2334)}
[data-media-timeline] .clip-line button:disabled{opacity:.48;cursor:default}
[data-media-timeline] .clip-line button:enabled:hover{border-color:var(--edge)}
[data-media-timeline] .clip-line strong{color:var(--ink,#eff3fc);font-weight:600}
[data-media-timeline] .clip-note:not(:empty){margin-top:.3rem}
@media(pointer:coarse){[data-media-timeline] .clip-line button{min-width:44px;min-height:44px}}
`;
  document.head.append(style);
}

// The host supplies its existing controls and wire reader. All edits go back
// through the same input listeners as typing, including save and dirty checks.
export function mountMediaTimeline(box, node, { controls, t, wiredNumber, bareWord, watch, read, wire, beforeChange, indexVideo }) {
  const type = node.type;
  const audio = type === "trim", frames = type === "vframes", port = audio ? "audio" : "video";
  const keys = frames ? ["startSec", "endSec", "frames", "dir", "stride", "gap"] : ["start", "length"];
  const panel = box.closest("details.opt");
  let src, active, editing = false;
  timelineStyle();
  function refresh(edited = "") {
    if (editing || !box.isConnected) return;
    const input = read(port), next = (!panel || panel.open) && input.status === "ready" && /^(data|blob):/i.test(input.src) ? input.src : "";
    if (src !== next) {
      active?.close();
      active = null;
      src = next;
      box.hidden = !src;
      box.textContent = "";
      if (src) {
        if (/^data:/i.test(src) && src.length > 86 * 1024 * 1024) box.textContent = t(FALLBACK);
        else active = open(src);
      }
    }
    if (!src) {
      const hint = input.status === "stale" ? t("Run the connected step to refresh the preview.")
        : input.status === "pending" && /^(a|v)upload$/.test(input.source?.type) ? t("Choose a local file to see the timeline.") : "";
      box.hidden = !hint;
      box.textContent = hint;
    }
    active?.sync(false, edited === "length" ? "end" : "");
  }
  for (const key of keys) {
    const control = controls[key];
    control?.addEventListener(control.tagName === "SELECT" ? "change" : "input", () => refresh(key));
  }
  panel?.addEventListener("toggle", refresh);
  watch(frames ? [port] : [port, ...keys], refresh);

  function open(url) {
    const controller = new AbortController(), signal = controller.signal;
    const live = () => !signal.aborted && box.isConnected;
    const media = document.createElement(port);
    media.playsInline = true;
    media.preload = audio ? "metadata" : "auto";
    media.hidden = audio;
    media.setAttribute("aria-label", t("Preview"));
    box.style.setProperty("--edge", audio ? "#6ee7b7" : "#63d5ed");
    box.innerHTML = `<div class="clip-picker" hidden>
      <div class="clip-strip">
        <canvas width="960" height="120" aria-hidden="true"></canvas>
        <div class="clip-dim" style="left:0"></div><div class="clip-dim" style="right:0"></div>
        <div class="clip-span">
          <span role="slider" tabindex="0" data-edge="start"></span>
          <span role="slider" tabindex="0" data-edge="end"></span>
        </div>
        <div class="clip-marks"></div><span class="clip-tick clip-head" hidden></span>
      </div>
      <div class="clip-line clip-ends"><span>0 s</span><span></span></div>
      <div class="clip-line"><button type="button" data-listen></button><strong></strong></div>
      <div class="clip-line" data-picks hidden><button type="button">‹</button><span aria-live="polite"></span><button type="button">›</button></div>
    </div><div class="clip-note" role="status"></div>`;
    const find = sel => box.querySelector(sel);
    const picker = find(".clip-picker"), strip = find(".clip-strip"), span = find(".clip-span"), note = find(".clip-note");
    const [before, after] = box.querySelectorAll(".clip-dim"), [left, right] = box.querySelectorAll("[data-edge]");
    const play = find("[data-listen]"), head = find(".clip-head"), picks = find("[data-picks]");
    const [prev, next] = picks.querySelectorAll("button"), marks = find(".clip-marks");
    const endLabel = find(".clip-ends span:last-child"), range = find("strong"), canvas = find("canvas");
    let duration, current, times, index, last, drag, playing, timer, pulse, track, cue, buffer;
    let preview = 0, stripNote = "", webm = false;
    const pct = at => 100 * at / duration + "%";
    const seek = at => { media.currentTime = clamp(at, 0, Math.max(0, duration - .001)); };
    picker.prepend(media);
    left.setAttribute("aria-label", t("Selection start"));
    right.setAttribute("aria-label", t("Selection end"));
    prev.setAttribute("aria-label", t("Previous selected frame"));
    next.setAttribute("aria-label", t("Next selected frame"));
    note.textContent = t("Loading preview…");
    picker.addEventListener("pointerdown", e => e.stopPropagation());
    function showFrame(i) {
      preview = i;
      prev.disabled = i === 0;
      next.disabled = i === times.length - 1;
      picks.querySelector("span").textContent = t("Frame {i} of {n}").replace("{i}", i + 1).replace("{n}", times.length) + " · " + seconds(times[i]);
      head.hidden = false;
      head.style.left = pct(times[i]);
      // Avoid rounding a presentation timestamp to the preceding frame.
      seek(times[i] + .0001);
    }
    prev.onclick = () => showFrame(preview - 1);
    next.onclick = () => showFrame(preview + 1);
    function playLabel() {
      const label = t(playing ? "Stop preview" : "Play preview") + (!playing && current.end - current.start > 5 ? " · 5 s" : "");
      play.setAttribute("aria-label", label);
      play.textContent = (playing ? "■ " : "▶ ") + label;
    }
    function stop() {
      if (!playing) return;
      const { until, context, sound } = playing;
      playing = null;
      if (sound) { sound.onended = null; sound.disconnect(); }
      context?.close();
      media.pause();
      // The browser may deliver a cue or timer after the boundary. Leave the
      // poster on the selection's final frame, even in a busy tab.
      if (live() && !audio && media.currentTime >= until) seek(until - .001);
      clearTimeout(timer);
      clearTimeout(pulse);
      media.ontimeupdate = null;
      cue?.track?.removeCue(cue);
      cue = null;
      document.removeEventListener("visibilitychange", stop);
      head.hidden = true;
      playLabel();
    }
    play.onclick = async () => {
      if (playing) { stop(); return; }
      const { start, end } = current;
      const until = Math.min(end, start + 5);
      const ticket = playing = { until };
      const tick = () => {
        if (ticket !== playing) return;
        const now = ticket.context ? start + ticket.context.currentTime - ticket.began : media.currentTime;
        const left = until - now;
        if (!live() || !ticket.context && (left <= 0 || media.ended)) { stop(); return; }
        head.hidden = false;
        head.style.left = pct(Math.min(now, until));
        // An embedded app may not receive animation frames during playback.
        pulse = setTimeout(tick, clamp(left * 1000, 4, 32));
      };
      playLabel();
      document.addEventListener("visibilitychange", stop);
      // The wall clock releases a stalled reader. The media clock controls the cut.
      timer = setTimeout(stop, 8000);
      // A busy iframe may receive timeupdate late. Schedule both ends in the
      // audio engine itself when the waveform already supplied a short buffer.
      const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (buffer && Context) {
        try {
          const context = ticket.context = new Context();
          await context.resume();
          if (playing !== ticket) return;
          const sound = ticket.sound = context.createBufferSource();
          sound.buffer = buffer;
          sound.connect(context.destination);
          sound.onended = stop;
          ticket.began = context.currentTime;
          sound.start(ticket.began, start, until - start);
          tick();
          return;
        } catch {
          if (playing !== ticket) return;
          ticket.context?.close();
          ticket.context = null;
        }
      }
      seek(start);
      // Schedule the cut on the browser's media clock, even in a throttled
      // iframe. The playhead timer also checks it for players without cues.
      if (globalThis.VTTCue && media.addTextTrack) {
        try {
          track ??= media.addTextTrack("metadata");
          track.mode = "hidden";
          cue = new VTTCue(0, until, "");
          cue.pauseOnExit = true;
          track.addCue(cue);
        } catch { cue = null; } // Some media backends lack metadata tracks.
      }
      try {
        await media.play();
        if (playing !== ticket) return;
        media.ontimeupdate = () => { if (media.currentTime >= until) stop(); };
        tick();
      } catch {
        if (playing === ticket) { stop(); note.textContent = t(FALLBACK); }
      }
    };
    media.onpause = media.onended = () => { if (media.paused && !playing?.context) stop(); };
    function readFields() {
      const data = { ...node.fields }, locks = {};
      for (const key of keys) {
        const text = frames ? null : wire(key);
        const wired = text == null ? null : Math.max(0, wiredNumber(bareWord(String(text)), true) ?? NaN);
        locks[key] = wired != null || !controls[key] || controls[key].disabled;
        if (wired != null) data[key] = wired;
        else if (controls[key]) data[key] = controls[key].value;
      }
      return { data, locks };
    }
    function sync(force = false, edge = "") {
      if (!live() || !duration) return;
      const { data, locks } = readFields();
      const signature = JSON.stringify(keys.map(k => [data[k], locks[k]]));
      if (!force && signature === last) return;
      last = signature;
      stop();
      current = clipRange(type, data, duration);
      const { start, end, invalid } = current;
      const unknown = keys.some(k => Number.isNaN(data[k]));
      picker.hidden = unknown;
      if (unknown) { note.textContent = t("Waiting for the connected time."); return; }
      span.style.left = before.style.width = pct(start);
      span.style.right = after.style.width = pct(duration - end);
      range.textContent = millisecond(start) + " – " + seconds(end);
      const min = frames ? 0 : .1;
      for (const [handle, at, low, high, locked] of [[left, start, 0, (locks.length ? duration : end) - min, locks[frames ? "startSec" : "start"]],
        [right, end, start + min, duration, locks[frames ? "endSec" : "length"]]]) {
        handle.setAttribute("aria-valuenow", millisecond(at));
        handle.setAttribute("aria-valuetext", seconds(at));
        handle.setAttribute("aria-valuemin", millisecond(Math.min(low, at)));
        handle.setAttribute("aria-valuemax", millisecond(Math.max(at, high)));
        handle.setAttribute("aria-disabled", String(locked));
        handle.tabIndex = locked ? -1 : 0;
      }
      head.hidden = true;
      play.hidden = frames;
      play.disabled = invalid;
      playLabel();
      play.title = t("Play up to 5 seconds from the start of the selection.");
      note.textContent = invalid ? t("Choose a range within this clip.") : stripNote;
      if (frames) {
        times = frameTimes(data, duration, index, webm);
        marks.replaceChildren();
        picks.hidden = !times?.length;
        media.style.visibility = invalid || times?.length === 0 ? "hidden" : "";
        if (times?.length) {
          for (const at of new Set(times)) {
            const mark = document.createElement("span");
            mark.className = "clip-tick";
            mark.style.left = pct(at);
            marks.append(mark);
          }
          showFrame(0);
          return;
        }
        if (!invalid) note.textContent = t(times ? "No frames in this range." : index === undefined
          ? "Loading preview…" : "Frame timing unavailable. Try an H.264 MP4.");
      }
      if (!audio) seek(edge === "end" ? end - .001 : start);
    }

    function change(side, at, first) {
      const { data, locks } = readFields();
      const key = frames ? side + "Sec" : side === "start" ? "start" : "length";
      if (locks[key]) return;
      const changes = moveEndpoint(type, data, duration, side, at, locks.length);
      const different = Object.keys(changes).filter(k => !locks[k] && String(changes[k]) !== controls[k].value);
      if (!different.length) return;
      if (first) beforeChange?.();
      editing = true;
      try {
        for (const k of different) controls[k].value = changes[k];
        for (const k of different) controls[k].dispatchEvent(new Event("input", { bubbles: true }));
      } finally { editing = false; }
      sync(true, side);
      return true;
    }
    strip.onpointerdown = e => {
      if (e.button !== 0 || drag || !current) return;
      const rect = strip.getBoundingClientRect();
      const at = (e.clientX - rect.left) * duration / rect.width;
      const handle = e.target.closest("[data-edge]");
      const side = handle?.dataset.edge || (at < (current.start + current.end) / 2 ? "start" : "end");
      const knob = side === "start" ? left : right;
      if (knob.tabIndex < 0) return;
      e.preventDefault();
      stop();
      knob.focus({ preventScroll: true });
      strip.setPointerCapture(e.pointerId);
      drag = { side, id: e.pointerId, offset: handle ? current[side] - at : 0 };
      if (!handle) drag.edited = change(side, at, true);
    };
    strip.onpointermove = e => {
      if (e.pointerId !== drag?.id) return;
      const rect = strip.getBoundingClientRect(), at = (e.clientX - rect.left) * duration / rect.width;
      if (change(drag.side, at + drag.offset, !drag.edited)) drag.edited = true;
    };
    strip.onlostpointercapture = () => { drag = null; };
    for (const handle of [left, right]) handle.onkeydown = e => {
      const side = handle.dataset.edge, step = e.shiftKey ? 1 : e.altKey ? .001 : .1;
      const amount = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step, Home: -duration, End: duration }[e.key];
      if (typeof amount !== "number") return;
      e.preventDefault(); e.stopPropagation();
      change(side, current[side] + amount, !e.repeat);
    };

    const timeout = setTimeout(fail, 8000);
    function close() {
      clearTimeout(timeout);
      controller.abort();
      stop();
      media.onerror = media.onloadedmetadata = media.ondurationchange = null;
      release(media);
    }
    function fail() {
      if (!live()) return;
      close();
      box.textContent = t(FALLBACK);
    }
    media.onerror = fail;
    media.onloadedmetadata = media.ondurationchange = () => {
      if (duration || !live() || media.readyState < 1) return;
      if (!Number.isFinite(media.duration)) { if (!media.seeking) media.currentTime = 1e7; return; }
      if (!(media.duration > 0)) return;
      clearTimeout(timeout);
      duration = media.duration;
      endLabel.textContent = seconds(duration);
      sync(true);
      const draw = audio ? waveform(url, duration, canvas, signal) : filmstrip(url, duration, canvas, signal);
      draw.catch(() => false).then(ok => {
        if (!live()) return;
        if (audio && ok && ok.sampleRate >= 16000 && ok.length <= 2400000 && ok.numberOfChannels <= 2) buffer = ok;
        if (ok) return;
        stripNote = t(audio ? "Waveform unavailable." : "Filmstrip unavailable.");
        if (!note.textContent) note.textContent = stripNote;
      });
      if (frames) smallFile(url, signal).then(bytes => {
        if (!bytes || !live()) return null;
        webm = bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
        return !webm && globalThis.VideoDecoder ? indexVideo(bytes) : null;
      }).catch(() => null).then(plan => {
        if (live()) { index = plan; sync(true); }
      });
    };
    media.src = url;
    return { close, sync };
  }
}
