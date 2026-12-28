#!/usr/bin/env node
// Run the mounted app runtime shared by /play and its HTML export, offline.
import assert from "node:assert/strict";
import { loadEngine } from "./play-engine.mjs";

function player(graph) {
  let ctx;
  const app = loadEngine(c => {
    ctx = c;
    c.localStorage.getItem = () => null;
    Object.assign(c, { NOODLE_GRAPH: graph, URLSearchParams, AbortController, setInterval() {}, clearInterval() {} });
  });
  const frames = [], keys = [], message = {};
  const button = { innerHTML: "Run", classList: { toggle() {} }, addEventListener(event, fn) { this[event] = fn; } };
  const elements = {
    "app-run": button,
    "app-msg": { querySelector: () => message },
    "app-prog": { querySelector: () => null, set innerHTML(html) { frames.push(html); } },
  };
  ctx.document = {
    documentElement: {},
    createElement: ctx.document.createElement, head: ctx.document.head, body: ctx.document.body,
    getElementById: id => elements[id], querySelector: () => null,
    addEventListener(type, fn) { if (type === "keydown") keys.push(fn); },
  };
  app.mount();
  assert.equal(ctx.document.documentElement.lang, "en");
  const shortcut = () => keys.forEach(fn => fn({ key: "Enter", ctrlKey: true, preventDefault() {} }));
  return { app, button, frames, message, shortcut };
}

const text = (id, text) => ({ id, type: "text", fields: { text } });
const note = id => ({ id, type: "comment", fields: { text: "A note" } });
const join = id => ({ id, type: "join", fields: {} });
const wire = (node, port, to = "join") => ({ from: { node, port: "text" }, to: { node: to, port } });

const joined = {
  nodes: [note("tip"), join("join"), text("second", "world"), note("more"), text("first", "hello")],
  links: [wire("first", "a"), wire("second", "b")],
};
for (const [graph, expected] of [
  [{ nodes: [note("note"), text("t", "One")], links: [] }, 1],
  [joined, 3],
  [{ nodes: [text("a", "A"), text("b", "B")], links: [] }, 2],
]) {
  const { button, frames } = player(graph);
  await button.click();
  const label = expected === 1 ? "1 step" : expected + " steps";
  assert.ok(frames.at(-1).includes("✓ Done · " + label + " · "), frames.at(-1));
  assert.equal((frames.at(-1).match(/class="seg done"/g) || []).length, expected);
  assert.ok(frames.at(-1).includes("⧉ " + label + " ›"));
  for (let i = 1; i <= expected; i++) {
    assert.ok(frames.some(html => html.includes("Step " + i + " / " + expected + "<")), "missing step " + i);
  }
}
{
  const { app } = player(joined);
  const graph = app.materialize(joined);
  let order;
  await app.runGraph(graph, { onStart(ids) { order = [...ids]; } });
  assert.deepEqual(order, ["tip", "second", "more", "first", "join"], "the engine still receives the full graph order");
  assert.equal(graph.byId("join").out.text, "hello world");
}
{
  const { button, frames } = player({
    nodes: [note("tip"), join("one"), join("two"), text("t", "independent")],
    links: [wire("one", "a", "two"), wire("two", "a", "one")],
  });
  await button.click();
  assert.match(frames.at(-1), /Finished · 2 errors · 3 steps/);
  assert.match(frames.at(-1), /⧉ 3 steps ›/);
}
{
  const { button, frames } = player({
    nodes: [note("tip"), text("gate", ""), join("join")],
    links: [wire("gate", "runIf")],
  });
  await button.click();
  assert.match(frames.at(-1), /class="seg skipped"/);
  assert.match(frames.at(-1), /✓ Done · 2 steps/);
  assert.match(frames.at(-1), /⧉ 2 steps ›/);
}
for (const nodes of [[], [note("x"), note("y")]]) {
  const { button, frames, message, shortcut } = player({ nodes, links: [] });
  assert.equal(button.disabled, true);
  assert.match(message.innerHTML, /No steps to run/);
  shortcut();
  assert.equal(frames.length, 0, "Ctrl+Enter cannot run an app with no steps");
}
console.log("✓ Run progress counts inputs, joins and cycle errors while keeping notes out of the bar and step totals.");
