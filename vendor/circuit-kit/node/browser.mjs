// The Chromium in which the code of a model runs. There is one way to start it, for both engines and for the pictures.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

/** An error that the program in front of this kit can tell apart by its code. */
export const missingTool = (message) => Object.assign(Error(message), { code: "missing-tool" });

const isProgram = (file) => { try { fs.accessSync(file, fs.constants.X_OK); return fs.statSync(file).isFile(); } catch { return false; } };
const INSIDE = ["chrome-headless-shell-linux64/chrome-headless-shell", "chrome-linux64/chrome", "chrome-mac/Chromium.app/Contents/MacOS/Chromium"];

/** NANOODLE_CHROME, CHROME_PATH, an installed Chrome, then what Playwright has downloaded: the order of nanoodle itself. */
export function findBrowser() {
  const named = process.env.NANOODLE_CHROME;
  if (named) { if (isProgram(named)) return named; throw missingTool("NANOODLE_CHROME does not name a program"); }
  const cache = path.join(os.homedir(), ".cache/ms-playwright"), downloaded = fs.existsSync(cache) ? fs.readdirSync(cache).sort().reverse() : [];
  const names = ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable"];
  const found = [process.env.CHROME_PATH, "/opt/google/chrome/chrome", "/usr/bin/google-chrome", ...downloaded.flatMap((d) => INSIDE.map((f) => path.join(cache, d, f))),
    ...names.flatMap((n) => (process.env.PATH || "").split(path.delimiter).map((d) => path.join(d, n)))].find((f) => f && isProgram(f));
  if (!found) throw missingTool("the circuit kit needs a Chromium (not found). Set NANOODLE_CHROME to one");
  return found;
}

/** What Chromium gets to know of the environment: nothing that looks like a key. */
const withoutKeys = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => !/key|token|secret|passw|credential/i.test(name)));

/**
 * The browser itself can find no machine at all. Its process sandbox stays on: without it a hole in Chromium would let the
 * code of a model out. Only NANOODLE_CHROME_NO_SANDBOX=1 turns it off, for a kit that runs in a container of its own.
 */
export async function launchBrowser({ memoryMb = 2048, draw3d = false } = {}) {
  const unsandboxed = process.env.NANOODLE_CHROME_NO_SANDBOX === "1";
  try {
    return await chromium.launch({
      executablePath: findBrowser(), chromiumSandbox: !unsandboxed, env: withoutKeys(),
      args: [
        "--host-resolver-rules=MAP * ~NOTFOUND", "--proxy-server=http://127.0.0.1:9", "--proxy-bypass-list=<-loopback>",
        "--webrtc-ip-handling-policy=disable_non_proxied_udp", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
        `--js-flags=--max-old-space-size=${memoryMb}`, ...(draw3d ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : []),
      ],
    });
  } catch (e) {
    if (e.code === "missing-tool") throw e;
    if (!unsandboxed && /sandbox/i.test(e.message)) {
      throw missingTool("Chromium could not start its sandbox on this computer. It runs code that a model wrote, so it is not started without one. "
        + "Allow unprivileged user namespaces, or set NANOODLE_CHROME_NO_SANDBOX=1 if this already runs in a container of its own.");
    }
    throw missingTool("could not start Chromium: " + e.message.split("\n")[0].slice(0, 300));
  }
}
