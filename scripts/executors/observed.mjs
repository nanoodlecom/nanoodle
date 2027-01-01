// Keep structural evidence for every conformance case. The case checks its
// concrete values, counts and order. Repeated polls, independently scheduled
// requests and arrays of the same type should not produce extra shapes.
const keys = value => Object.keys(value || {}).sort();
const map = (obj, fn) => Object.fromEntries(keys(obj).map(k => [k, fn(obj[k])]));
const distinct = values => [...new Set(values.map(v => JSON.stringify(v)))].sort().map(s => JSON.parse(s));

// Preserve the successful fit's reviewed control data when the basic
// request stops before generating poses. The kit checks the media types.
const fittedControls = JSON.stringify({
  version: 1, front: "+Z",
  controls: ["jawOpen", "mouthStretch", "mouthPucker", "mouthPress", "lipBite", "tongueUp", "upperLipRaise", "smile", "frown"],
  gestures: ["aa", "ee", "ih", "oh", "ou", "mbp", "fv", "ss", "sh", "l", "dd", "rr", "happy", "worried"],
});

function fields(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return distinct(value.map(fields));
  if (typeof value !== "object") return typeof value;
  if (value.formFile === true && value.bytes?.type === "Buffer") return { file: value.mime };
  return map(value, fields);
}

function request(id, r) {
  const [path, query] = r.path.split("?");
  // The routing fixture explicitly allows either one or two leading slashes.
  const route = id === "endpoint/routing#wired-path-stays-on-the-host" ? path.replace(/^\/\//, "/") : path;
  return {
    method: r.method, origin: r.origin || "base", route,
    query: [...new URLSearchParams(query).keys()].sort(), auth: r.auth,
    headers: map(r.headers, v => v),
    body: fields(r.body), form: fields(r.form), text: typeof r.bodyText,
  };
}

const games = ["media/game#large-picture", "media/makers-files#linked-picture"];
const besideClip = "provider/size-limit#picture-beside-a-clip";
const picture = { png: [2600, 2000, "opaque-noise"] };

// Game prepares each picture on its own first. It then generates a small
// preview for the model. Only the first operation can trigger image-resized.
// Measure that operation using the identical deterministic PNG, with no other
// media sharing the request. This works for installed executors too.
export function pictureProbe(entries, check) {
  for (const id of [...games, besideClip]) {
    const original = entries.find(e => e.id === id)?.case?.assets?.big;
    check(id + ".source", id === besideClip ? { png: [1500, 1000, "opaque-noise"] } : picture, original);
  }
  return {
    name: "before-preview", assets: { big: picture },
    graph: {
      nodes: [{ id: "u", type: "upload", fields: {} },
        { id: "n", type: "llm", fields: { model: "m", prompt: "see", system: " " } }],
      links: [{ id: "1", from: { node: "u", port: "image" }, to: { node: "n", port: "img1" } }],
    },
    inputs: { "u.image": "@{{file:big}}" },
    routes: [{ method: "POST", path: "^/api/v1/chat/completions$", json: { choices: [{ message: { content: "ok" } }] } }],
    expect: { statuses: { n: "done" }, requests: [{ method: "POST", bodyText: { $len: { max: 4613734 } } }] },
  };
}

function sentSize(requests, headerSize, check) {
  const chat = requests.find(r => Array.isArray(r.body?.messages));
  const images = (chat?.body.messages || []).flatMap(m => Array.isArray(m?.content) ? m.content : [])
    .filter(part => part?.type === "image_url");
  check("imageCount", 1, images.length);
  const data = /^data:image\/jpeg;base64,(.+)$/.exec(images[0]?.image_url?.url);
  const bytes = data && Buffer.from(data[1], "base64");
  const size = bytes?.[0] === 0xff && bytes[1] === 0xd8 ? headerSize(bytes) : null;
  check("sentJpeg", true, !!size);
  return size;
}

// The encoders may choose different dimensions near a byte limit. Verify
// exactly one warning when resized, and none when only the encoding changed.
function verifyResize(warnings, nodeId, size, [w, h], check) {
  const resize = warning => warning.nodeId === nodeId && warning.code === "image-resized";
  check("measured", true, !!size);
  if (size) {
    const widths = [w, 2048, 1448, 1024, 724, 512].filter(side => side <= w);
    if (!widths.includes(size.w) || Math.abs(size.h - size.w * h / w) > 1) {
      check("shape", "width " + widths.join(" or ") + " with aspect " + w + "/" + h, size);
    }
    check("resizeWarnings", size.w === w && size.h === h ? 0 : 1, warnings.filter(resize).length);
  }
  return warnings.filter(warning => !resize(warning));
}

export function beforePreview({ report, requests }, headerSize, check) {
  const size = sentSize(requests, headerSize, check);
  check("otherWarnings", [], verifyResize(report.warnings, "n", size, picture.png, check));
  return size;
}

export function observed(id, { exit, report, requests }, headerSize, check, upload) {
  // record:false is how a fixture excludes incidental fetches such as downloads.
  const result = { exit, requests: distinct(requests.filter(r => r.record !== false).map(r => request(id, r))) };
  // A second interrupt permits an immediate exit with no report. If a report
  // is present the shared kit has already checked it in full.
  if (!report || typeof report !== "object" || id === "run/interrupt#a-second-ctrl-c") return result;
  // The mock proxy blocks these destinations. One transport gets the proxy's
  // HTTP reply while another sees a connection failure.
  const codeOf = code => id === "endpoint/url-rules#local-network-over-http" && code === "http" ? "network" : code;
  result.runError = codeOf(report.runError?.code) ?? null;
  result.errors = distinct((report.errors || []).map(({ code, nodeId }) => ({ code: codeOf(code), nodeId })));
  let warnings = report.warnings || [];
  if (id === besideClip) {
    warnings = verifyResize(warnings, "n", sentSize(requests, headerSize, check), [1500, 1000], check);
  } else if (games.includes(id)) {
    // The shared Game survey fits the original into a 640 px square.
    check("preview", { w: 640, h: 492 }, sentSize(requests, headerSize, check));
    warnings = verifyResize(warnings, "g", upload, picture.png, check);
  }
  result.warnings = distinct(warnings.map(({ code, nodeId }) => ({ code, nodeId })));
  if (exit !== 0) return result;
  result.report = keys(report);
  if (Array.isArray(report.nodes)) {
    for (const list of ["inputs", "settings", "nodes", "outputs"]) {
      if (!Array.isArray(report[list])) continue;
      result[list] = report[list].map(({ id, type, nodeId, key, field, kind, optional, locked, ports }) =>
        ({ id, type, nodeId, key, field, kind, optional, locked, ports }));
    }
  } else if (report.nodes && typeof report.nodes === "object") {
    result.nodes = map(report.nodes, n => n.status);
    // A file can be a path or a Python file record. Keep an absent port
    // distinct from a null result. Empty text is a result.
    const present = value => value != null;
    result.outputs = map(report.outputs, present);
    result.extra = map(report.extraOutputs, ports => map(ports, present));
    if (id === "media/face#fit-only") {
      const fit = report.extraOutputs?.r;
      check("controls", fittedControls, fit?.controls);
      result.fitReport = fit?.report;
    }
    result.steps = map(report.stepFiles, ports => map(ports, present));
    result.frames = map(report.frameFiles, frames => frames.map(present));
    result.gated = distinct((report.gated || []).map(({ nodeId, yes, skipped }) => ({ nodeId, yes, skipped })));
    result.trims = distinct((report.promptTrims || []).map(({ nodeId, from, to, cap }) => ({ nodeId, from, to, cap })));
    result.costUsd = report.costUsd;
    result.costExact = report.costExact;
  }
  return result;
}

export function checkObserved(cases, check) {
  let http = 0, reports = 0;
  for (const { id, results } of cases) {
    if (results.js?.status !== "pass") continue;
    const expected = results.js.observed;
    if (!expected) {
      check("js." + id, "observed", "absent");
      continue;
    }
    if (expected.requests.length) http++;
    if (expected.report) reports++;
    for (const name of ["py", "rs"]) {
      if (results[name]?.status !== "pass") continue;
      const actual = results[name].observed;
      // Different orders of addition in a multi-step graph can leave rounding
      // noise. Use the kit's dollar tolerance only on numeric totals.
      const near = Number.isFinite(expected.costUsd) && Number.isFinite(actual?.costUsd) &&
        Math.abs(expected.costUsd - actual.costUsd) <= 1e-9;
      check(name + "." + id, expected, near ? { ...actual, costUsd: expected.costUsd } : actual);
    }
  }
  return { http, reports };
}
