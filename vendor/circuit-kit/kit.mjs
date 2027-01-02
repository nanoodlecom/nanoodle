#!/usr/bin/env node
/**
 * The Node edition of this kit: a program that reads one job as JSON from its input and writes one answer as JSON.
 *
 *   echo '{"do":"hello"}' | node kit.mjs
 *
 * README.md describes the jobs. It is a program and not a module on purpose: whoever uses it keeps its own process
 * clear of what a model wrote. That code runs in a Chromium page of this program, never in Node. web/kit.js is the same for a page.
 */
import { answer, errorOf, API } from "./engine/jobs.mjs";
import { nodeHost } from "./node/host.mjs";

for (const name of ["log", "info", "debug"]) console[name] = console.error; // one line goes to the output, the answer. Some libraries print

// Whoever started this is gone: nobody waits for the answer any more.
const parent = process.ppid;
setInterval(() => { if (process.ppid !== parent) process.exit(1); }, 1000).unref();

let text = "", said;
for await (const chunk of process.stdin.setEncoding("utf8")) { text += chunk; if (chunk.includes("\n")) break; }
const host = nodeHost();
// Told to stop. Playwright listens to these signals too, and then only the browser ends: our own router would go on without it.
for (const [name, n] of [["SIGHUP", 1], ["SIGINT", 2], ["SIGTERM", 15]]) process.once(name, () => { setTimeout(() => process.exit(128 + n), 3000); host.close().catch(() => {}).then(() => process.exit(128 + n)); });
try { said = await answer(JSON.parse(text), host); } catch (e) { said = { api: API, version: host.version, error: errorOf(e) }; }
await host.close();
process.stdout.write(JSON.stringify(said) + "\n", () => process.exit(said.error ? 1 : 0));
