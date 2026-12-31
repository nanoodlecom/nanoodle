#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { render3d } from "../vendor/rotoscope-local.mjs";

// Validate saved numbers before reading any model bytes. Prefixes are valid
// JavaScript number syntax, units are not.
await assert.rejects(render3d("unused", { width: "0x900" }, {}), /dimensions must be/);
await assert.rejects(render3d("unused", { width: "2049px", mode: "video", fps: 0 }, {}), /video needs/);

execFileSync(process.execPath, [fileURLToPath(new URL("./gen-rotoscope-player.mjs", import.meta.url)), "--check"], { stdio: "inherit" });
console.log("✓ player local media bundles match their sources");
