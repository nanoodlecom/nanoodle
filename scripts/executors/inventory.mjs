import { createHash } from "node:crypto";

// Complement the executed traces with the HTTP fields and error codes exercised
// anywhere in the shared kit. Never include tokens, fixture bodies or media bytes.
const object = value => value && typeof value === "object" && !Array.isArray(value);
const ordered = set => [...set].sort();

function fields(value, set, prefix = "") {
  if (Array.isArray(value)) {
    for (const item of value) fields(item, set, prefix + "[]");
  } else if (object(value)) {
    if (Object.keys(value).some(k => k.startsWith("$"))) {
      // A media matcher's width and height describe the file, not the request.
      for (const key of ["$contains", "$oneOf", "$unordered"]) if (key in value) fields(value[key], set, prefix);
      return;
    }
    for (const [key, child] of Object.entries(value)) {
      const path = prefix ? prefix + "." + key : key;
      set.add(path);
      fields(child, set, path);
    }
  }
}

function endpoint(path) {
  const pattern = typeof path === "string" ? path : path?.$re;
  // Keep the route and parameter names, not particular mock job IDs or signatures.
  if (!pattern) return;
  const route = pattern.replace(/^\^|\$$/g, "").replaceAll("\\?", "?").replaceAll("\\.", ".");
  const start = route.search(/\?[a-zA-Z_][\w-]*=/);
  if (start < 0) return route;
  const names = route.slice(start + 1).split("&").map(pair => pair.split("=")[0]).filter(Boolean);
  return route.slice(0, start) + "?" + names.sort().join("&");
}

function codes(value, target) {
  if (typeof value === "string") target.add(value);
  else if (Array.isArray(value)) for (const item of value) codes(item, target);
  else if (object(value)) for (const k of ["code", "$contains", "$oneOf", "$unordered"]) codes(value[k], target);
}

// Ignore explanatory text and scheduling. Argument order can matter.
export function caseDigest({ name, note, slow, serial, killAfterMs, ...scenario }) {
  return createHash("sha256").update(JSON.stringify(scenario)).digest("base64url");
}

export function inventory(entries, check) {
  const routes = new Map(), failures = new Set(), warnings = new Set(), groups = new Map(), cases = new Map();
  function route(key) {
    if (!routes.has(key)) routes.set(key, { method: new Set(), request: new Set(), reply: new Set(),
      headers: new Set(), replyHeaders: new Set(), status: new Set(), forbidden: new Set() });
    return routes.get(key);
  }
  for (const { id, problems, case: c } of entries) {
    if (problems.length) {
      check(id, [], problems);
      continue;
    }
    const group = id.split("#")[0];
    if (cases.has(id)) check("duplicate." + id, "unique case ID", "duplicate");
    // A field union cannot see one case change a value, drop an assertion or
    // reuse a route from another case. Pin each expanded scenario by stable ID.
    cases.set(id, caseDigest(c));
    groups.set(group, (groups.get(group) || 0) + 1);
    for (const mock of c.routes || []) {
      const record = route(endpoint(mock.path) || "case/" + group);
      for (const r of [mock, ...(mock.turns || [])]) {
        if (!object(r)) continue;
        if (r.method) record.method.add(r.method);
        fields(r.header, record.headers);
        fields(r.headers, record.replyHeaders);
        fields(r.body, record.request);
        fields(r.json, record.reply);
        fields(r.events, record.reply, "event");
        if (r.status != null) record.status.add(r.status);
      }
    }
    for (const e of [c.expect, c.then].filter(Boolean)) {
      for (const row of [e, e.report].filter(Boolean)) {
        codes(row.runError, failures);
        codes(row.errors, failures);
        codes(row.warnings, warnings);
      }
      for (const r of [...e.requests || [], ...e.forbidden || []]) {
        const record = route(endpoint(r.path) || "case/" + group);
        if (e.forbidden?.includes(r)) {
          fields(r, record.forbidden);
          continue;
        }
        if (r.method) record.method.add(r.method);
        fields(r.headers, record.headers);
        fields(r.body, record.request);
        fields(r.bodyExact, record.request);
        fields(r.form, record.request, "form");
      }
    }
  }
  const http = {};
  for (const key of [...routes.keys()].sort()) {
    const parts = Object.entries(routes.get(key)).filter(([, set]) => set.size);
    if (parts.length) http[key] = Object.fromEntries(parts.map(([name, set]) => [name, ordered(set)]));
  }
  return { groups: Object.fromEntries(groups), cases: Object.fromEntries(cases),
    http, failures: ordered(failures), warnings: ordered(warnings) };
}
