import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { directoryLink, playerLink } from "./shares.mjs";
import { replacement } from "./workflow.mjs";

// The helper serves files by name. Map the two public URLs the directory and
// player use to the HTML from the checkout, in the same fresh browser profile.
export function libraryPages(root) {
  if (!existsSync(join(root, "apps/index.html"))) return {};
  const html = file => ({ headers: { "Content-Type": "text/html" }, body: readFileSync(join(root, file)) });
  return { "/play": html("play.html"), "/apps/": html("apps/index.html") };
}

// Hand off the shared graph to the actual player. Give the directory a second
// entry and make that the last session. Opening the first link must select
// the specified app, with its own defaults. No stored ID belongs in the baseline.
export async function inspectLibrary({ run, open, until, framed }, workflow, check) {
  const link = "/play" + workflow.links.j;
  await open(link, 'document.querySelector("#appframe") && localStorage.noodle_apps');
  const origin = await run("location.origin");
  const offer = async options => {
    const toggle = 'document.getElementById("agentbtn").click()';
    await run(toggle);
    await until('document.getElementById("agentcopy")?.disabled === false && document.getElementById("agentraw").textContent');
    const text = await run('document.getElementById("agentraw").textContent');
    await run(toggle);
    return playerLink(text, origin, workflow.edited, options);
  };
  const player = await offer();
  workflow.links.a = player.fragment;
  workflow.advertised = { player: player.version };
  // Reopen the real command in the same disposable page without gzip.
  // The next navigation creates a fresh window with normal compression.
  await run("window.CompressionStream = undefined");
  const plain = await offer({ uncompressed: true });
  check("saved.fallbackVersion", player.version, plain.version);
  workflow.links.plainApp = plain.fragment;
  const slot = await run(`(() => {
    const [app] = JSON.parse(localStorage.noodle_apps);
    const other = { id: "app_other", title: "Earlier", graph: ${JSON.stringify(workflow.before.shared)} };
    localStorage.noodle_apps = JSON.stringify([other, app]);
    localStorage.noodle_app_state = JSON.stringify({ id: other.id, v: 1 });
    return { id: app.id, keys: Object.keys(app).sort() };
  })()`);
  if (typeof slot.id !== "string" || !/^[\w-]+$/.test(slot.id) || slot.id === "app_other") {
    throw new Error("Expected a new saved app ID");
  }
  const browse = () => open("/apps/#browse", 'document.querySelector("#cards a")');
  await browse();
  await until('document.getElementById("command")?.value');
  const patch = directoryLink(await run(`({
    text: document.getElementById("command").value, remix: document.getElementById("remix").getAttribute("href"),
    download: document.getElementById("graph").getAttribute("href")
  })`));
  workflow.links.patch = { fragment: patch.fragment, words: patch.words };
  workflow.advertised.directory = patch.version;
  const menu = await run(`({
    filters: Array.from(document.querySelectorAll("#filters button"), b => b.value),
    library: document.getElementById("saved")?.getAttribute("href"),
    links: Array.from(document.querySelectorAll("#cards a"), a => a.getAttribute("href")),
    saved: document.getElementById("mine") && Array.from(document.querySelectorAll("#mine a"), a => a.getAttribute("href"))
  })`);
  const { saved, ...directory } = menu;
  directory.slotFields = slot.keys;
  if (!saved) return directory; // Earlier directories only link to the library.
  directory.direct = saved[0]?.replace(slot.id, "{id}");
  check("saved.links", ["/play#mine={id}", "/play#mine=app_other"], saved.map(url => url?.replace(slot.id, "{id}")));
  if (saved[0] !== "/play#mine=" + slot.id) return directory;

  await run('document.querySelector("#mine a").click()');
  await until('document.querySelector("#appframe") && JSON.parse(localStorage.noodle_app_state)?.id === ' + JSON.stringify(slot.id));
  check("saved.consumed", "", await run("location.hash"));
  const graph = await run('JSON.parse(localStorage.noodle_apps).find(a => a.id === ' + JSON.stringify(slot.id) + ')?.graph');
  check("saved.graph", workflow.edited, graph);
  if (!isDeepStrictEqual(workflow.edited, graph)) return directory;

  const button = 'document.querySelector("#app-run:enabled")';
  const answer = 'document.querySelector("#app-output .nd-latest[data-node=finish] .text")?.textContent';
  await framed.until(button + ' && document.getElementById("in_0") && document.getElementById("set_0")');
  const values = await framed.run('[document.getElementById("in_0").value, document.getElementById("set_0").value]');
  await framed.run('document.getElementById("app-run").click()');
  await framed.until(button + " && " + answer);
  const original = await framed.run(answer);
  await framed.run(`for (const [id, value] of ${JSON.stringify([["in_0", replacement.text], ["set_0", replacement.sep]])}) {
    const field = document.getElementById(id);
    field.value = value;
    for (const type of ["input", "change"]) field.dispatchEvent(new Event(type, { bubbles: true }));
  }
  document.getElementById("app-run").click()`);
  await framed.until(button + " && " + answer + " && " + answer + " !== " + JSON.stringify(original));
  workflow.library = { values, results: [original, await framed.run(answer)] };

  // A link from a different browser must not silently run the last session.
  await browse();
  await open("/play#mine=unavailable", 'document.getElementById("linkerr")?.hidden === false');
  check("saved.missing", "/apps/#browse", await run('document.querySelector("#linkerr a")?.getAttribute("href")'));
  return directory;
}
