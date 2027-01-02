// A browser as a visitor has it, for the tests of the web edition.
import playwright from "playwright-core";
import { findBrowser } from "../node/browser.mjs";

/** name: "chromium", "firefox" or "webkit". → { page, close }. page: the stand-in for the editor, with ask() of the kit as globalThis.ask */
export async function visitor(url, name = "chromium", { args = [] } = {}) {
  const browser = await playwright[name].launch(name === "chromium" ? { executablePath: findBrowser(), args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", ...args] } : { firefoxUserPrefs: { "webgl.force-enabled": true } });
  const context = await browser.newContext(), page = await context.newPage(), said = [];
  page.on("console", (m) => said.push(`${m.type()}: ${m.text()}`)); page.on("pageerror", (e) => said.push(`error: ${e.message}`));
  await page.goto(url); await open(page);
  return { browser, context, page, said, close: () => browser.close() };
}
/** The editor loads the kit when a run needs it. */
export const open = (page) => page.evaluate(async () => { const { ask } = await import("/kit/kit.js"); globalThis.ask = ask; globalThis.kitAsk = (job) => ask(job).then(JSON.stringify); });
/** One job in the page. → its answer */
export const askIn = async (page, job) => JSON.parse(await page.evaluate((j) => globalThis.kitAsk(j), job));
