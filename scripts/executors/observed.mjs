// Keep structural evidence for every conformance case. The case checks its
// concrete values, counts and order. Repeated polls, independently scheduled
// requests and arrays of the same type should not produce extra shapes.
const keys = value => Object.keys(value || {}).sort();
const map = (obj, fn) => Object.fromEntries(keys(obj).map(k => [k, fn(obj[k])]));
const distinct = values => [...new Set(values.map(v => JSON.stringify(v)))].sort().map(s => JSON.parse(s));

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

export function observed(id, { exit, report, requests }, headerSize, check) {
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
  // SPEC-engine allows JPEG encoders near the byte limit to choose different
  // dimensions. Only a change of dimensions warrants this warning.
  let warnings = report.warnings || [];
  if (id === "provider/size-limit#picture-beside-a-clip") {
    const chat = requests.find(r => r.body?.messages);
    const parts = chat?.body.messages[0]?.content;
    const image = Array.isArray(parts) && parts.find(p => p?.type === "image_url")?.image_url?.url;
    const data = /^data:image\/jpeg;base64,(.+)$/.exec(image);
    const size = data && headerSize(Buffer.from(data[1], "base64"));
    const resize = w => w.nodeId === "n" && w.code === "image-resized";
    check("sentJpeg", true, !!size);
    if (size) check("resizeWarnings", size.w === 1500 && size.h === 1000 ? 0 : 1, warnings.filter(resize).length);
    warnings = warnings.filter(w => !resize(w));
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
