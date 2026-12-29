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

export function observed(id, { exit, report, requests }) {
  // record:false is how a fixture excludes incidental fetches such as downloads.
  const result = { exit, requests: distinct(requests.filter(r => r.record !== false).map(r => request(id, r))) };
  if (exit !== 0 || !report || typeof report !== "object") return result;
  result.report = keys(report);
  if (Array.isArray(report.nodes)) {
    for (const list of ["inputs", "settings", "nodes", "outputs"]) {
      if (!Array.isArray(report[list])) continue;
      result[list] = report[list].map(({ id, type, nodeId, key, field, kind, optional, locked, ports }) =>
        ({ id, type, nodeId, key, field, kind, optional, locked, ports }));
    }
  } else if (report.nodes && typeof report.nodes === "object") {
    result.nodes = map(report.nodes, n => n.status);
    result.outputs = keys(report.outputs);
    result.extra = map(report.extraOutputs, keys);
    result.gated = distinct((report.gated || []).map(({ code, nodeId }) => ({ code, nodeId })));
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
