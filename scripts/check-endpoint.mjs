#!/usr/bin/env node
// Offline guard for the Custom endpoint node: NanoGPT-shaped request bodies,
// mode→output-port wiring, URL required / allow-list, and the NanoGPT key
// must never ride a custom-URL fetch (no getKey / apiFetch / x-api-key).
//
// Lifts the SHIPPED helpers out of index.html and play.html (house extract
// pattern) and runs them in node:vm. No browser, no network, no API spend.

import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const IDX = readFileSync(join(ROOT, "index.html"), "utf8");
const PLAY = readFileSync(join(ROOT, "play.html"), "utf8");

function matchBrace(src, openIdx) {
  let depth = 0;
  const tmpl = [];
  let mode = "code";
  for (let i = openIdx; i < src.length; i++) {
    const c = src[i], n = src[i + 1];
    if (mode === "code") {
      if (c === "/" && n === "/") { mode = "line"; i++; }
      else if (c === "/" && n === "*") { mode = "block"; i++; }
      else if (c === "'") mode = "sq";
      else if (c === '"') mode = "dq";
      else if (c === "`") mode = "tpl";
      else if (c === "{") depth++;
      else if (c === "}") {
        depth--;
        if (tmpl.length && depth === tmpl[tmpl.length - 1]) { tmpl.pop(); mode = "tpl"; }
        else if (depth === 0) return i;
      }
    } else if (mode === "line") { if (c === "\n") mode = "code"; }
    else if (mode === "block") { if (c === "*" && n === "/") { mode = "code"; i++; } }
    else if (mode === "sq") { if (c === "\\") i++; else if (c === "'") mode = "code"; }
    else if (mode === "dq") { if (c === "\\") i++; else if (c === '"') mode = "code"; }
    else if (mode === "tpl") {
      if (c === "\\") i++;
      else if (c === "`") mode = "code";
      else if (c === "$" && n === "{") { mode = "code"; tmpl.push(depth); depth++; i++; }
    }
  }
  throw new Error("unbalanced braces from index " + openIdx);
}

function extractFn(src, name) {
  const sig = new RegExp("(?:async\\s+)?function\\s+" + name + "\\s*\\(");
  const m = sig.exec(src);
  if (!m) throw new Error("function " + name + "() not found");
  const open = src.indexOf("{", m.index);
  return src.slice(m.index, matchBrace(src, open) + 1);
}

function extractThrough(src, startNeedle, endNeedle) {
  const start = src.indexOf(startNeedle);
  if (start < 0) throw new Error("start not found: " + startNeedle);
  const end = src.indexOf(endNeedle, start);
  if (end < 0) throw new Error("end not found: " + endNeedle);
  return src.slice(start, end);
}

const HELPERS = extractThrough(
  IDX,
  "var ENDPOINT_DEF_URL",
  "\n/* ======================================================================\n   NODE TYPE REGISTRY",
);

function loadSurface(label, src) {
  const ctx = { URL, fetch() { throw new Error("fetch must be injected"); } };
  vm.createContext(ctx);
  vm.runInContext(HELPERS, ctx, { filename: label + "#endpoint" });
  return ctx;
}

const failures = [];
const ok = (c, m) => { if (c) console.log("  ✓ " + m); else { console.error("  ✗ " + m); failures.push(m); } };
const eq = (got, want, m) => ok(JSON.stringify(got) === JSON.stringify(want), m);

console.log("• index.html helpers");
const S = loadSurface("index.html", IDX);

// ---- URL required / allow-list ------------------------------------------------
ok(S.endpointUrlOk("") !== true, "empty URL is refused");
ok(/URL required/.test(S.endpointUrlOk("")), "empty URL names the required field");
ok(S.endpointUrlOk("http://127.0.0.1:8787/v1/chat/completions") === true, "127.0.0.1 http is allowed");
ok(S.endpointUrlOk("http://localhost:3000/v1/chat/completions") === true, "localhost http is allowed");
ok(S.endpointUrlOk("http://192.168.1.9:8787/v1") === true, "LAN http is allowed");
ok(S.endpointUrlOk("http://box.local/v1") === true, ".local http is allowed");
ok(S.endpointUrlOk("https://example.com/v1/chat/completions") === true, "https custom host is allowed");
ok(S.endpointUrlOk("http://example.com/v1") !== true, "public http host is refused");
ok(S.endpointUrlOk("javascript:alert(1)") !== true, "javascript: is refused");
ok(S.endpointUrlOk("http://user:pass@127.0.0.1:9/") !== true, "embedded credentials are refused");

// ---- mode → output port -------------------------------------------------------
eq(S.endpointOutPort({ fields: { mode: "chat" } }), { name: "text", type: "text" }, "chat → text port");
eq(S.endpointOutPort({ fields: { mode: "image" } }), { name: "image", type: "image" }, "image → image port");
eq(S.endpointOutPort({ fields: { mode: "video" } }), { name: "video", type: "video" }, "video → video port");
eq(S.endpointOutPort({ fields: { mode: "audio" } }), { name: "audio", type: "audio" }, "audio → audio port");
eq(S.endpointOutPort({ fields: { mode: "json" } }), { name: "text", type: "text" }, "json → text port");
eq(S.endpointOutPort({ fields: {} }), { name: "text", type: "text" }, "default mode is chat → text");

// ---- request body shapes (NanoGPT keys) --------------------------------------
const n = { fields: { model: "local", prompt: "hello", system: "be brief", size: "1024x1024" } };
const chat = S.endpointRequestBody("chat", n, {});
ok(chat.model === "local" && Array.isArray(chat.messages) && chat.temperature === 0.8,
  "chat body has model + messages + temperature");
ok(chat.messages[0].role === "system" && chat.messages[1].role === "user" && chat.messages[1].content === "hello",
  "chat messages: system then user text");

const chatImg = S.endpointRequestBody("chat", n, { image: "data:image/png;base64,xx" });
ok(Array.isArray(chatImg.messages[1].content) && chatImg.messages[1].content.some((p) => p.type === "image_url"),
  "wired image becomes an image_url part (NanoGPT chat shape)");

const img = S.endpointRequestBody("image", n, {});
ok(img.model === "local" && img.prompt === "hello" && img.size === "1024x1024" && img.response_format === "b64_json" && img.n === 1,
  "image body matches NanoGPT generations keys");

const vid = S.endpointRequestBody("video", n, { image: "data:image/png;base64,xx" });
ok(vid.model === "local" && vid.prompt === "hello" && vid.imageDataUrl === "data:image/png;base64,xx",
  "video body matches NanoGPT generate-video keys");

const aud = S.endpointRequestBody("audio", n, {});
ok(aud.model === "local" && aud.input === "hello", "audio body uses input (speech/music shape)");

const js = S.endpointRequestBody("json", n, { text: "hi", image: "data:x" });
ok(js.text === "hi" && js.image === "data:x" && js.model == null, "json mode POSTs wired inputs only");

const chatFromText = S.endpointRequestBody("chat", n, { text: "wired receipt" });
ok(chatFromText.messages.some((m) => m.role === "user" && m.content === "wired receipt"),
  "chat mode uses wired text as the user prompt when prompt is unset");

// ---- route-shaped Choice strings (mode · url (label)) --------------------------------
eq(S.endpointParseRoute("json · https://httpbingo.org/post ($0 public echo)"),
  { mode: "json", url: "https://httpbingo.org/post" },
  "parses gallery json echo option");
eq(S.endpointParseRoute("chat · http://127.0.0.1:8787/v1/chat/completions (localhost mock)"),
  { mode: "chat", url: "http://127.0.0.1:8787/v1/chat/completions" },
  "parses gallery localhost chat option");
eq(S.endpointParseRoute("https://httpbingo.org/post"),
  { url: "https://httpbingo.org/post" },
  "bare URL stays a URL");
eq(S.endpointParseRoute("chat"), { mode: "chat" }, "bare mode stays a mode");
eq(S.endpointParseRoute(""), {}, "empty route is empty");
eq(S.endpointParseRoute("/post"), { path: "/post" }, "bare path segment");
eq(S.endpointParseRoute("/anything"), { path: "/anything" }, "bare /anything path");
eq(S.endpointParseRoute("json · /post"), { mode: "json", path: "/post" }, "mode plus path segment");
eq(S.endpointIsPath("/post"), true, "/post is a path");
eq(S.endpointIsPath("chat"), false, "bare mode is not a path");
eq(S.endpointIsPath("https://httpbingo.org/post"), false, "absolute URL is not a path");
eq(S.endpointJoinPath("https://httpbingo.org/post", "/anything"),
  "https://httpbingo.org/anything",
  "path join replaces the pathname");
eq(S.endpointJoinPath("https://httpbingo.org", "/post"),
  "https://httpbingo.org/post",
  "path join onto a host-only base");

eq(S.endpointResolveTarget({ fields: { url: "https://httpbingo.org/post", mode: "json" } }, {}),
  { url: "https://httpbingo.org/post", mode: "json" },
  "typed url+mode pass through");
eq(S.endpointResolveTarget(
  { fields: { url: "chat · http://127.0.0.1:8787/v1/chat/completions (localhost mock)", mode: "json" } },
  {},
), { url: "http://127.0.0.1:8787/v1/chat/completions", mode: "chat" },
  "route-shaped url wins over a leftover typed json mode");
eq(S.endpointResolveTarget({ fields: { mode: "json" } }, { url: "json · https://httpbingo.org/post ($0 public echo)" }),
  { url: "https://httpbingo.org/post", mode: "json" },
  "inp.url route string sets both");
eq(S.endpointResolveTarget({ fields: { url: "https://httpbingo.org/post", mode: "json" } }, { mode: "chat" }),
  { url: "https://httpbingo.org/post", mode: "chat" },
  "bare wired mode overrides typed mode without changing the URL");
eq(S.endpointResolveTarget({ fields: { url: "https://httpbingo.org", mode: "json" } }, { url: "/post" }),
  { url: "https://httpbingo.org/post", mode: "json" },
  "wired /post joins onto the typed host");
eq(S.endpointResolveTarget({ fields: { url: "https://httpbingo.org", mode: "json" } }, { url: "/anything", mode: "/anything" }),
  { url: "https://httpbingo.org/anything", mode: "json" },
  "gallery Path options retarget the path without changing json mode");
eq(S.endpointResolveTarget({ fields: { url: "https://httpbingo.org/post", mode: "json" } }, { url: "json · /anything" }),
  { url: "https://httpbingo.org/anything", mode: "json" },
  "mode · /path keeps json and joins the path");

// runGroup must pass endpoint url/mode wires via inp — NOT fieldOverrides.
// Stomping fields.url with "/post" loses the typed host; refreshEndpointUI still
// looks fine (it builds inp without stomping), then Run throws "URL isn't allowed".
{
  const stomped = S.endpointResolveTarget({ fields: { url: "/post", mode: "/post" } }, {});
  ok(S.endpointUrlOk(stomped.url) !== true,
    "stomped fields.url=/post alone is rejected (the gallery echo bug if runGroup overrides)");
  const viaInp = S.endpointResolveTarget(
    { fields: { url: "https://httpbingo.org", mode: "json" } },
    { url: "/post", mode: "/post" },
  );
  eq(viaInp, { url: "https://httpbingo.org/post", mode: "json" },
    "runGroup-correct: path wires ride inp; typed host stays in fields");
  ok(S.endpointUrlOk(viaInp.url) === true, "joined httpbingo echo URL is allowed");
}

// ---- response parse -----------------------------------------------------------
eq(S.endpointParseChat({ choices: [{ message: { content: "ok" } }] }), { text: "ok" }, "chat completions parse");
eq(S.endpointParseImage({ data: [{ b64_json: "abc" }] }), { image: "data:image/png;base64,abc", images: ["data:image/png;base64,abc"] },
  "image generations parse");
{
  let chatMiss = "";
  try { S.endpointParseChat({}); } catch (e) { chatMiss = e.message; }
  ok(/return/.test(chatMiss) && /choices/.test(chatMiss) && !/^\s*[{\[]/.test(chatMiss),
    "chat parse miss says what JSON to return");
  let imgMiss = "";
  try { S.endpointParseImage({}); } catch (e) { imgMiss = e.message; }
  ok(/b64_json/.test(imgMiss) && /return/.test(imgMiss),
    "image parse miss says what JSON to return");
}

// ---- HTTP / empty / non-JSON errors stay actionable (no raw dump) ------------
ok(S.endpointApiMessage('{"error":{"message":"model not found"}}') === "model not found",
  "endpointApiMessage peels error.message");
ok(S.endpointApiMessage('{"error":"no such route"}') === "no such route",
  "endpointApiMessage peels a string error");
ok(S.endpointHttpError(404, '{"error":{"message":"not found"}}') === "not found — check the custom endpoint URL",
  "404 JSON names the URL, not the raw body");
ok(S.endpointHttpError(401, '{"error":"unauthorized"}') === "unauthorized — check the Authorization field",
  "401 JSON names the Authorization field");
ok(!/\{/.test(S.endpointHttpError(500, '{"error":{"code":"x","request_id":"abc"},"headers":{"a":1}}')),
  "JSON wall without a message is not dumped");
ok(/web page/.test(S.endpointHttpError(404, "<!DOCTYPE html><html><body>nope</body></html>")),
  "HTML 404 says it was a web page");
ok(/no body/.test(S.endpointHttpError(502, "   ")),
  "empty error body says so");
ok(S.endpointHttpError(418, "I'm a teapot") === "418: I'm a teapot",
  "plain-text error body is kept");
eq(S.endpointParseVideo({ url: "https://x/v.mp4" }), { video: "https://x/v.mp4" }, "video {url} parse");
eq(S.endpointParseJsonMode({ text: "hi" }), { text: "hi" }, "json {text} parse");
eq(S.endpointParseJsonMode({ data: { a: 1 } }), { text: "{\n  \"a\": 1\n}" }, "json {data} pretty excerpt");
eq(S.endpointParseJsonMode({ data: { text: "receipt" } }), { text: "receipt" }, "json {data:{text}} peels the line");
eq(S.endpointParseJsonMode({ data: "{\"text\":\"echo me\"}" }), { text: "echo me" }, "json data string unwraps {text}");
{
  const bingo = {
    args: {},
    headers: { Host: ["httpbingo.org"], "Content-Type": ["application/json"], "X-Forwarded-For": ["1.2.3.4"] },
    method: "POST",
    origin: "1.2.3.4",
    url: "https://httpbingo.org/post",
    data: "{\"text\":\"The graph is the product.\"}",
    files: {},
    form: {},
    json: { text: "The graph is the product." },
  };
  eq(S.endpointParseJsonMode(bingo), { text: "The graph is the product." },
    "httpbingo echo shows the posted line, not the wrapper");
  ok(!/Host|Content-Type|X-Forwarded|httpbingo\.org\/post/i.test(S.endpointParseJsonMode(bingo).text),
    "httpbingo result is not a header wall");
  const dataOnly = Object.assign({}, bingo, { json: null, data: "{\"text\":\"joke from data\"}" });
  eq(S.endpointParseJsonMode(dataOnly), { text: "joke from data" }, "httpbingo with empty json still peels data");
  const jsonOnly = Object.assign({}, bingo, { data: "", json: { text: "joke from json" } });
  eq(S.endpointParseJsonMode(jsonOnly), { text: "joke from json" }, "httpbingo empty data uses parsed json body");
  const noText = Object.assign({}, bingo, { data: "{\"foo\":2}", json: { foo: 2 } });
  eq(S.endpointParseJsonMode(noText), { text: "{\n  \"foo\": 2\n}" }, "echo body without text is a short pretty excerpt");
}

// ---- headers: custom auth only, never a NanoGPT key --------------------------
eq(S.endpointHeaders(""), { "Content-Type": "application/json" }, "no auth header when the field is empty");
eq(S.endpointHeaders("tok"), { "Content-Type": "application/json", Authorization: "Bearer tok" },
  "bare token becomes Bearer …");
eq(S.endpointHeaders("Basic abc"), { "Content-Type": "application/json", Authorization: "Basic abc" },
  "a full Authorization value is sent as-is");
ok(!Object.values(S.endpointHeaders("tok")).some((v) => /x-api-key/i.test(String(v))),
  "custom headers never include x-api-key");

// ---- runEndpoint: URL required, fetch mock, key must not leak ----------------
{
  const calls = [];
  S.fetch = (url, opts) => {
    calls.push({ url, opts });
    const payload = { choices: [{ message: { content: "from-local" } }] };
    return Promise.resolve({
      ok: true,
      status: 200,
      headers: { get: () => "application/json" },
      json: async () => payload,
      text: async () => JSON.stringify(payload),
    });
  };
  const leaked = [];
  S.getKey = () => { leaked.push("getKey"); return "sk-nano-SECRET"; };
  S.authHeaders = () => { leaked.push("authHeaders"); return { Authorization: "Bearer sk-nano-SECRET", "x-api-key": "sk-nano-SECRET" }; };
  S.apiFetch = () => { leaked.push("apiFetch"); };

  const out = await S.runEndpoint(
    { fields: { url: "http://127.0.0.1:8787/v1/chat/completions", mode: "chat", prompt: "hi", auth: "user-tok" } },
    {},
  );
  ok(out && out.text === "from-local", "runEndpoint returns parsed chat text");
  ok(calls.length === 1 && calls[0].url === "http://127.0.0.1:8787/v1/chat/completions", "fetch goes to the typed URL");
  ok(calls[0].opts.method === "POST", "POST");
  const hdrs = calls[0].opts.headers;
  ok(hdrs.Authorization === "Bearer user-tok", "only the user-typed Authorization is sent");
  ok(!hdrs["x-api-key"], "NanoGPT x-api-key is not attached");
  ok(!String(calls[0].opts.body).includes("sk-nano-SECRET"), "NanoGPT key is not in the body");
  ok(leaked.length === 0, "getKey / authHeaders / apiFetch were never called");

  let refused = "";
  try { await S.runEndpoint({ fields: { url: "", mode: "chat", prompt: "hi" } }, {}); }
  catch (e) { refused = e.message; }
  ok(/URL required/.test(refused), "runEndpoint refuses a missing URL");

  calls.length = 0;
  const fromDef = await S.runEndpoint(
    { fields: { mode: "chat", prompt: "hi" } },
    {},
  );
  ok(fromDef && fromDef.text === "from-local", "runEndpoint uses the default URL when the field is omitted");
  ok(calls[0] && calls[0].url === S.ENDPOINT_DEF_URL, "omitted URL field POSTs to ENDPOINT_DEF_URL");

  calls.length = 0;
  S.fetch = (url, opts) => {
    calls.push({ url, opts });
    const payload = {
      headers: { Host: ["httpbingo.org"], "Content-Type": ["application/json"] },
      method: "POST",
      origin: "1.2.3.4",
      url: "https://httpbingo.org/post",
      data: opts.body,
      json: JSON.parse(opts.body),
    };
    return Promise.resolve({
      ok: true,
      status: 200,
      headers: { get: () => "application/json" },
      json: async () => payload,
      text: async () => JSON.stringify(payload),
    });
  };
  const echo = await S.runEndpoint(
    { fields: { url: "https://httpbingo.org/post", mode: "json", prompt: "The graph is the product." } },
    {},
  );
  ok(echo && echo.text === "The graph is the product.", "runEndpoint json mode shows httpbingo posted text");
  ok(!/Host|Content-Type|X-Forwarded/i.test(echo.text), "runEndpoint json mode does not dump echo headers");

  calls.length = 0;
  const routed = await S.runEndpoint(
    { fields: { url: "json · https://httpbingo.org/post ($0 public echo)", mode: "chat", prompt: "receipt" } },
    {},
  );
  ok(calls[0] && calls[0].url === "https://httpbingo.org/post",
    "runEndpoint POSTs a route-shaped url field to the parsed host, not the leftover mode");
  ok(routed && routed.text === "receipt", "runEndpoint route-shaped json option still echoes the body");
  const posted = JSON.parse(calls[0].opts.body);
  ok(posted.text === "receipt" && !posted.messages, "route-shaped json option uses json body, not chat messages");

  S.fetch = () => Promise.reject(Object.assign(new TypeError("Failed to fetch"), { name: "TypeError" }));
  let opaque = "";
  try { await S.runEndpoint({ fields: { url: "http://127.0.0.1:1/v1/chat/completions", mode: "chat", prompt: "hi" } }, {}); }
  catch (e) { opaque = e.message; }
  ok(/CORS/.test(opaque) && /local-network/.test(opaque),
    "runEndpoint TypeError on localhost names CORS and Chrome LNA");

  S.navigator = { permissions: { query: async () => ({ state: "denied" }) } };
  let denied = "";
  try { await S.runEndpoint({ fields: { url: "http://127.0.0.1:1/v1/chat/completions", mode: "chat", prompt: "hi" } }, {}); }
  catch (e) { denied = e.message; }
  ok(/Chrome local-network permission/.test(denied) && !/^blocked by CORS/.test(denied),
    "runEndpoint + denied LNA is the Chrome local-network one-liner");

  S.navigator = { permissions: { query: async () => ({ state: "granted" }) } };
  let granted = "";
  try { await S.runEndpoint({ fields: { url: "http://127.0.0.1:1/v1/chat/completions", mode: "chat", prompt: "hi" } }, {}); }
  catch (e) { granted = e.message; }
  ok(granted === "blocked by CORS — your server needs Access-Control-Allow-Origin",
    "runEndpoint + granted LNA is the CORS one-liner");
  delete S.navigator;

  S.fetch = () => Promise.resolve({
    ok: false, status: 404, headers: { get: () => "application/json" },
    text: async () => JSON.stringify({ error: { message: "no such route" } }),
  });
  let http404 = "";
  try { await S.runEndpoint({ fields: { url: "https://example.com/v1/chat/completions", mode: "chat", prompt: "hi" } }, {}); }
  catch (e) { http404 = e.message; }
  ok(/no such route/.test(http404) && /URL/.test(http404) && !/\{/.test(http404),
    "runEndpoint 404 JSON is the message + URL hint, not a raw dump");

  S.fetch = () => Promise.resolve({
    ok: true, status: 200, headers: { get: () => "text/html" },
    text: async () => "<!DOCTYPE html><html><body>nginx</body></html>",
  });
  let html200 = "";
  try { await S.runEndpoint({ fields: { url: "https://example.com/v1/chat/completions", mode: "chat", prompt: "hi" } }, {}); }
  catch (e) { html200 = e.message; }
  ok(/web page/.test(html200) && /choices/.test(html200) && !/Unexpected token/.test(html200),
    "runEndpoint HTML 200 says check the URL, not a JSON parse stack");

  S.fetch = () => Promise.resolve({
    ok: true, status: 200, headers: { get: () => "application/json" },
    text: async () => "",
  });
  let empty200 = "";
  try { await S.runEndpoint({ fields: { url: "https://example.com/v1/chat/completions", mode: "chat", prompt: "hi" } }, {}); }
  catch (e) { empty200 = e.message; }
  ok(/empty response/.test(empty200) && /URL/.test(empty200),
    "runEndpoint empty 200 says the body was missing");
}

// ---- CORS / Chrome LNA error lines -------------------------------------------
ok(S.endpointFetchError({ message: "Failed to fetch" }) === "blocked by CORS — your server needs Access-Control-Allow-Origin",
  "Failed to fetch with no URL becomes the CORS one-liner");
ok(S.endpointFetchError({ message: "Failed to fetch" }, "https://example.com/v1") === "blocked by CORS — your server needs Access-Control-Allow-Origin",
  "Failed to fetch to a public https URL is CORS (LNA does not apply)");
ok(S.endpointFetchError({ message: "Failed to fetch" }, "http://127.0.0.1:8787/v1/chat/completions") ===
  "blocked — CORS (Access-Control-Allow-Origin + OPTIONS) or Chrome local-network permission",
  "localhost Failed to fetch names CORS or Chrome LNA when permission is unknown");
ok(S.endpointFetchError({ message: "TypeError: Failed to fetch" }, "http://localhost:3000/v1") ===
  "blocked — CORS (Access-Control-Allow-Origin + OPTIONS) or Chrome local-network permission",
  "TypeError: Failed to fetch on localhost names both");
ok(S.endpointFetchError({ name: "TypeError", message: "Load failed" }, "http://192.168.1.9:8787/v1") ===
  "blocked — CORS (Access-Control-Allow-Origin + OPTIONS) or Chrome local-network permission",
  "LAN Load failed names CORS or Chrome LNA");
ok(S.endpointFetchError({ message: "Failed to fetch" }, "http://127.0.0.1:9/", "denied") ===
  "blocked by Chrome local-network permission — allow this site to access your local network, then run again",
  "denied LNA is the Chrome local-network one-liner");
ok(S.endpointFetchError({ message: "Failed to fetch" }, "http://127.0.0.1:9/", "granted") ===
  "blocked by CORS — your server needs Access-Control-Allow-Origin",
  "granted LNA + Failed to fetch is CORS");
ok(S.endpointFetchError({ message: "no text in response — return OpenAI chat JSON" }) === "no text in response — return OpenAI chat JSON",
  "non-network errors pass through");
ok(S.endpointUrlIsLocal("http://127.0.0.1:8787/v1") === true, "127.0.0.1 is local");
ok(S.endpointUrlIsLocal("http://localhost:3000/") === true, "localhost is local");
ok(S.endpointUrlIsLocal("http://box.local/v1") === true, ".local is local");
ok(S.endpointUrlIsLocal("https://example.com/v1") === false, "public https is not local");
eq(await S.endpointQueryLocalNetwork("http://127.0.0.1:9/"), "", "no Permissions API → empty LNA state");

// ---- share-card redaction -----------------------------------------------------
{
  const start = IDX.indexOf("function shareableGraph");
  const fn = extractFn(IDX, "shareableGraph");
  const ctx = {
    serializeGraph: () => ({ nodes: [{ type: "endpoint", fields: { url: "http://127.0.0.1:9", auth: "secret-tok", prompt: "hi" } }] }),
    UPLOAD_FIELD: { upload: "image", aupload: "audio", vupload: "video" },
  };
  vm.createContext(ctx);
  vm.runInContext(fn + "\n;this.shareableGraph=shareableGraph;", ctx);
  const g = ctx.shareableGraph();
  ok(g.nodes[0].fields.auth === "", "shareableGraph blanks endpoint auth");
  ok(g.nodes[0].fields.prompt === "hi", "shareableGraph keeps the prompt");
}

// ---- play.html twin: same helpers, same leak rules ---------------------------
console.log("• play.html helpers");
ok(PLAY.includes("function runEndpoint("), "play.html RUNTIME_JS carries runEndpoint");
ok(PLAY.includes('title:"Custom endpoint"') || PLAY.includes("title:\"Custom endpoint\""),
  "play.html NODE_TYPES includes endpoint");
const playHelpers = extractThrough(PLAY, "var ENDPOINT_DEF_URL", "  /* =====================================================================\n     NODE_TYPES run map");
const idxNorm = HELPERS.replace(/^\s+/gm, "").trim();
const playNorm = playHelpers.replace(/^\s+/gm, "").trim();
ok(idxNorm === playNorm, "endpoint helpers are twin-identical after whitespace strip");

ok(!/getKey\s*\(/.test(extractFn(IDX, "runEndpoint")), "index runEndpoint source never calls getKey");
ok(!/apiFetch\s*\(/.test(extractFn(IDX, "runEndpoint")), "index runEndpoint source never calls apiFetch");
ok(!/x-api-key/.test(extractFn(IDX, "runEndpoint") + extractFn(IDX, "endpointHeaders")),
  "index endpoint send path never mentions x-api-key");
ok(!/authHeaders\s*\(/.test(extractFn(IDX, "runEndpoint")), "index runEndpoint source never calls authHeaders");

// ---- live localhost server (zero NanoGPT spend) --------------------------------
console.log("• live localhost chat server");
{
  const seen = [];
  const srv = createServer((req, res) => {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "content-type,authorization",
      "Access-Control-Allow-Methods": "POST,OPTIONS",
    };
    if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
    let b = "";
    req.on("data", (c) => { b += c; });
    req.on("end", () => {
      seen.push({ url: req.url, auth: req.headers.authorization, body: b });
      const j = JSON.parse(b || "{}");
      const last = (j.messages || []).at(-1);
      const text = typeof last?.content === "string" ? last.content : "ok";
      res.writeHead(200, { ...cors, "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content: "echo: " + text } }] }));
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  const url = `http://127.0.0.1:${port}/v1/chat/completions`;
  S.fetch = fetch;
  const live = await S.runEndpoint(
    { fields: { url, mode: "chat", prompt: "hello local", auth: "user-tok" } },
    {},
  );
  ok(live && live.text === "echo: hello local", "live localhost chat completions lights the text result");
  ok(seen.length === 1 && seen[0].url === "/v1/chat/completions", "POST path is the typed URL path");
  ok(seen[0].auth === "Bearer user-tok", "live request carries only the user Authorization");
  ok(!String(seen[0].body).includes("sk-nano"), "live body has no NanoGPT key");
  srv.close();

  const seenChat = [];
  const chatSrv = createServer((req, res) => {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "content-type,authorization",
      "Access-Control-Allow-Methods": "POST,OPTIONS",
    };
    if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
    let b = "";
    req.on("data", (c) => { b += c; });
    req.on("end", () => {
      seenChat.push({ url: req.url, body: b });
      res.writeHead(200, { ...cors, "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content: "from-route" } }] }));
    });
  });
  await new Promise((r) => chatSrv.listen(0, "127.0.0.1", r));
  const chatPort = chatSrv.address().port;
  const chatUrl = `http://127.0.0.1:${chatPort}/v1/chat/completions`;
  const fromRoute = await S.runEndpoint(
    { fields: { url: `chat · ${chatUrl} (localhost mock)`, mode: "json", prompt: "hello local" } },
    {},
  );
  ok(fromRoute && fromRoute.text === "from-route",
    "runEndpoint route-shaped chat option uses chat parse even when fields.mode is json");
  ok(seenChat.length === 1 && seenChat[0].url === "/v1/chat/completions",
    "route-shaped chat option POSTs to the parsed localhost URL");
  ok(JSON.parse(seenChat[0].body).messages, "route-shaped chat option sends a chat body");
  chatSrv.close();
}

// ---- video poll object errors (no [object Object]) ---------------------------
{
  const fn = extractFn(IDX, "videoFailText");
  const playFn = extractFn(PLAY, "videoFailText");
  ok(fn.replace(/^\s+/gm, "").trim() === playFn.replace(/^\s+/gm, "").trim(), "videoFailText is twin-identical");
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(fn + "\n;this.videoFailText=videoFailText;", ctx);
  ok(ctx.videoFailText({ data: { error: { message: "NSFW filter" } } }, "FAILED") === "NSFW filter",
    "videoFailText peels error.message (no [object Object])");
  ok(ctx.videoFailText({ data: { error: "canceled" } }, "FAILED") === "canceled",
    "videoFailText keeps a string error");
  ok(ctx.videoFailText({ data: { error: { code: 1 } } }, "CANCELED") === "CANCELED",
    "videoFailText falls back when error is a mute object");
}

// ---- Create-app preview CSP must allow Custom endpoint hosts -----------------
// withPreamble seals the sandboxed srcdoc connect-src. It MUST read APP_STATE.graph
// (builder chrome). RUNTIME STATE is only mounted inside the iframe — typeof STATE
// in the parent is always undefined, so a STATE read never adds https://httpbingo.org
// and Create-app Run CSP-blocks the $0 echo.
{
  const fn = extractFn(PLAY, "previewCspForGraph");
  const preamble = extractFn(PLAY, "withPreamble");
  ok(/APP_STATE\s*&&\s*APP_STATE\.graph/.test(preamble),
    "withPreamble seals preview CSP from APP_STATE.graph (not RUNTIME STATE)");
  ok(!/typeof STATE!==\"undefined\"\s*&&\s*STATE\s*&&\s*STATE\.graph/.test(preamble),
    "withPreamble must not read undeclared RUNTIME STATE for preview CSP");
  const ctx = { URL };
  vm.createContext(ctx);
  vm.runInContext(fn + "\n;this.previewCspForGraph=previewCspForGraph;", ctx);
  const empty = ctx.previewCspForGraph(null);
  ok(/127\.0\.0\.1:\*/.test(empty) && /localhost:\*/.test(empty),
    "preview CSP always allows localhost wildcards");
  ok(!empty.includes("[::1]"), "the default preview uses valid CSP hosts even without a custom endpoint");
  ok(!/httpbingo/.test(empty), "null graph does not invent httpbingo");
  const withHost = ctx.previewCspForGraph({
    nodes: [{ type: "endpoint", fields: { url: "https://httpbingo.org", mode: "json" } }],
  });
  ok(/https:\/\/httpbingo\.org/.test(withHost),
    "preview CSP includes Custom endpoint origin from fields.url");
  const withFile = ctx.previewCspForGraph({ nodes: [{ type: "mupload", fields: { url: "https://files.example.test/fox.glb?sig=1" } }, { type: "mupload", fields: { url: "" } }, { type: "text", fields: { url: "https://other.example.test/" } }] });
  ok(/ https:\/\/files\.example\.test"/.test(withFile) && !/other\.example/.test(withFile), "an app may read the 3D file its 3D input links to, and no other host: " + withFile);
  ok(/connect-src 'self' blob: https:\/\/nano-gpt.com/.test(withHost),
    "preview CSP keeps the sealed nano-gpt baseline");
}

// The HTTP echo tutorial was retired from the curated gallery. Endpoint routing,
// including Choice-shaped url/mode values, remains covered by the runtime checks above.

if (failures.length) {
  console.error("✗ check-endpoint: " + failures.length + " assertion(s) failed.");
  process.exit(1);
}
console.log("✓ custom endpoint node: payload shape, mode→port, URL required, key does not leak");
