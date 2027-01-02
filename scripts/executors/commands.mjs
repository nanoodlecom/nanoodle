import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { ROOT } from "../play-engine.mjs";

const run = promisify(execFile);
const read = file => readFileSync(file, "utf8");
export const json = path => JSON.parse(read(path));

export async function execute(argv, cwd, env = process.env, timeout = 120_000) {
  try {
    return await run(argv[0], argv.slice(1), { cwd, env, timeout, killSignal: "SIGKILL", maxBuffer: 24 * 1024 * 1024 });
  } catch (error) {
    if (error.code === "ENOENT" && existsSync(cwd)) {
      throw new Error("Could not start " + argv[0] + ". Check the executable and PATH.");
    }
    const detail = (error.stderr || error.stdout || error.message).trim().slice(-2200);
    throw new Error(argv.slice(0, 3).join(" ") + (error.killed ? " timed out" : " failed") + "\n" + detail);
  }
}

// Inspect output codecs in the selected fixture recipes. Input decoder
// options, stream copies and the kit's optional H.264 fallback are separate.
export async function fixtureMedia(entries, cwd, run = execute) {
  const needed = new Map();
  for (const { id, case: fixture } of entries) {
    const requireEncoder = name => {
      if (name && name !== "copy" && !needed.has(name)) needed.set(name, id);
    };
    for (const asset of Object.values(fixture?.assets || {})) {
      if (asset?.mp4?.audio) requireEncoder("aac");
      const args = asset?.ffmpeg;
      if (!Array.isArray(args)) continue;
      for (let i = args.lastIndexOf("-i") + 1; i < args.length - 1; i++) {
        if (/^-(?:[av]codec|(?:c|codec)(?::[av](?::\d+)?)?)$/.test(args[i])) requireEncoder(args[i + 1]);
      }
    }
  }
  const encoders = [...needed.keys()].sort();
  if (!encoders.length) return { encoders, missing: [] };
  await run(["ffprobe", "-version"], cwd);
  const { stdout } = await run(["ffmpeg", "-hide_banner", "-encoders"], cwd);
  const available = new Set([...stdout.matchAll(/^\s*[AV]\S*\s+(\S+)/gm)].map(match => match[1]));
  const missing = encoders.filter(name => !available.has(name)).map(name => ({ name, case: needed.get(name) }));
  return { encoders, missing };
}

// Git reports the same status if a developer edits an already modified
// source a second time. Include its size and change time without copying
// local filenames or file contents into the public report.
function localEdits(root, status) {
  const hash = createHash("sha256").update(status);
  for (const row of status.split("\0")) {
    const file = row.slice(3);
    if (!/\.(?:html|css|[cm]?js|json|py|rs|toml|lock|wasm)$/i.test(file)) continue;
    const info = lstatSync(join(root, file), { bigint: true, throwIfNoEntry: false });
    if (info) hash.update(info.size + "/" + info.ctimeNs + "\0");
  }
  return hash.digest("hex");
}

export function revision(cwd, report) {
  const git = (...args) => execFileSync("git", ["--no-optional-locks", "-C", cwd, ...args],
    { encoding: "utf8", maxBuffer: 16 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] }).trimEnd();
  let commit;
  try { commit = git("rev-parse", "HEAD"); } catch { return { commit: null }; }
  // --report reserves a new file with exclusive create before checking.
  // Ignore exactly that path. Brackets and stars in a filename are literal.
  const path = report && relative(cwd, resolve(report));
  const exclude = path && path !== ".." && !path.startsWith(".." + sep) ?
    [":(exclude,literal)" + path.split(sep).join("/")] : [];
  const status = git("status", "--porcelain", "-z", "--no-renames", "--untracked-files=all", "--", ".", ...exclude);
  return { commit, dirty: !!status, ...(status && { edits: localEdits(git("rev-parse", "--show-toplevel"), status) }) };
}

async function remoteHead(repo, ref) {
  const refs = ref === "HEAD" ? [ref] : ["refs/heads/" + ref, "refs/tags/" + ref + "^{}", "refs/tags/" + ref];
  const url = "https://github.com/nanoodlecom/" + repo + ".git";
  const { stdout } = await execute(["git", "ls-remote", url, ...refs], ROOT, { ...process.env, GIT_TERMINAL_PROMPT: "0" });
  const rows = new Map(stdout.trim().split("\n").map(line => line.split(/\s+/).reverse()));
  for (const name of refs) if (rows.has(name)) return rows.get(name);
  return null; // A deleted branch must not pass as current.
}

// A long green run on yesterday's revisions is useful for reproducing a
// result, but a check against a moving branch must catch intervening merges.
export async function checkHeads(options, revisions, check, lookup = remoteHead) {
  const watch = {};
  const ref = options["site-ref"];
  if (ref && !/^[0-9a-f]{40}$/.test(ref)) watch.site = ["nanoodle", ref];
  if (options.latest || options["check-heads"]) {
    for (const name of ["js", "py", "rs"]) watch[name] = ["nanoodle-" + name, "HEAD"];
  }
  const current = {};
  for (const [name, target] of Object.entries(watch)) {
    current[name] = await lookup(...target);
    check(name + ".commit", revisions[name].commit, current[name]);
    check(name + ".clean", true, revisions[name].dirty === false && !!revisions[name].commit);
  }
  return current;
}

export function manifestIndex(text) {
  const files = {};
  for (const line of text.trimEnd().split("\n")) {
    const entry = /^([0-9a-f]{64}) {2}(.+)$/.exec(line);
    if (!entry || Object.hasOwn(files, entry[2])) throw new Error("Malformed conformance manifest entry");
    files[entry[2]] = entry[1];
  }
  return files;
}

// sync.mjs verifies the bytes in all three checkouts. Keep the canonical
// names so a lockstep upgrade of a renderer or model still gets reviewed.
export function runtimeAssets(manifest) {
  return Object.fromEntries(Object.entries(manifest).filter(([path]) =>
    path.startsWith("src/") && !path.endsWith(".md") && !/\/(?:LICENSE(?:\..+)?|OFL\.txt)$/.test(path)));
}

// The checker and reviewed baseline stay in this checkout even if the branch
// being tested predates the checker. Never switch, reset or stash another tree.
export async function siteCheckout(options, temp, log, build) {
  const ref = build ? "HEAD" : options["site-ref"];
  const site = ref ? join(temp, "site") : options.site ? resolve(options.site) : ROOT;
  if (ref) {
    log("Checking out the Nanoodle site at " + (build || ref));
    const commit = /^[0-9a-f]{40}$/.test(ref) && ref;
    const branch = ref === "HEAD" || commit ? [] : ["--branch", ref];
    if (branch.length) await execute(["git", "check-ref-format", "--branch", ref], ROOT);
    const gitEnv = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
    // Skip unrelated example videos and release media when checking a remote site.
    await execute(["git", "clone", "--quiet", "--depth=1", "--no-tags", "--single-branch",
      "--filter=blob:none", "--sparse", "--reference-if-able", ROOT,
      ...branch, "https://github.com/nanoodlecom/nanoodle.git", site], temp, gitEnv, 900_000);
    // Directory apps need their graph files, without the large recordings next to them.
    await execute(["git", "sparse-checkout", "set", "--no-cone", "/*", "!/*/", "/scripts/", "/vendor/",
      "/i18n/", "/media/", "/apps/", "/guide/run-headless.html", "/examples/**/*.json"], site, gitEnv, 900_000);
    const git = async (...args) => (await execute(["git", ...args], site, gitEnv, 900_000)).stdout.trim();
    if (commit && await git("rev-parse", "HEAD") !== commit) {
      await git("fetch", "--quiet", "--depth=1", "--no-tags", "--filter=blob:none", "origin", commit);
      await git("checkout", "--quiet", "--detach", commit);
    }
    // During a rollout HEAD can be newer than the site visitors get.
    // Resolve the short public stamp against the upstream history alone.
    if (build && !(await git("rev-parse", "HEAD")).startsWith(build)) {
      await git("fetch", "--quiet", "--unshallow", "--no-tags", "--filter=tree:0", "origin", "HEAD");
      const history = await git("rev-list", "FETCH_HEAD");
      const choices = history.split("\n").filter(sha => sha.startsWith(build));
      if (choices.length !== 1) throw new Error("Could not uniquely identify deployed commit " + build + " in Nanoodle history");
      await git("checkout", "--quiet", "--detach", choices[0]);
    }
  }
  for (const file of ["index.html", "play.html"]) {
    if (!existsSync(join(site, file))) throw new Error("Missing Nanoodle site file " + join(site, file));
  }
  return site;
}

export async function prepare(options, temp, log) {
  const remote = options.latest || options.pinned;
  const parent = remote ? join(temp, "companions") : resolve(options.companions || join(ROOT, ".."));
  if (remote) {
    log("Checking out " + (options.latest ? "upstream HEADs" : "pinned revisions") + " into a temporary directory");
    const args = ["scripts/ci-companions.mjs", "checkout", "replays", parent];
    if (options.latest) args.push("--latest");
    await execute([process.execPath, ...args], ROOT, process.env, 900_000);
  }
  // Explicit directories take precedence over a developer's other worktrees.
  const local = !remote && !options.companions;
  const js = resolve(local && process.env.NANOODLE_JS || join(parent, "nanoodle-js"));
  const py = resolve(local && process.env.NANOODLE_PY || join(parent, "nanoodle-py"));
  let binary = local && !options.installed && process.env.NANOODLE_RS && resolve(process.env.NANOODLE_RS);
  const rs = local && process.env.NANOODLE_RS_ROOT ? resolve(process.env.NANOODLE_RS_ROOT) :
    binary ? resolve(dirname(binary), "../..") : join(parent, "nanoodle-rs");
  const dirs = { js, py, rs };
  const version = file => read(file).match(/^version\s*=\s*"([^"]+)"/m)?.[1];
  const versions = {
    js: json(join(js, "package.json")).version, py: version(join(py, "pyproject.toml")), rs: version(join(rs, "Cargo.toml")),
  };
  if (remote) {
    log("Installing the locked JavaScript dependencies");
    await execute(["npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund"], js, process.env, 900_000);
  }
  if (!options.installed && !binary) {
    const args = ["cargo", "build", "--locked", "--bin", "nanoodle-rs", "--target-dir", join(rs, "target")];
    if (!remote) args.push("--offline");
    if (options.full) args.push("--release");
    log(args.join(" "));
    await execute(args, rs, process.env, 1800_000);
    binary = join(rs, "target", options.full ? "release" : "debug", "nanoodle-rs");
  }
  return { versions, dirs, cmds: commands(dirs, binary, options.installed) };
}

// PATH selects the packages under test. Never add a checkout to PYTHONPATH
// or fall back to an SDK binary in this mode.
export function commands({ js, py }, binary, installed) {
  const command = (name, argv, env = {}) => ({
    name, text: argv.join(" "), argv, env, lacks: new Set(name === "rs" ? ["x402", "estimate"] : []),
  });
  if (installed) return [
    command("js", ["nanoodle"]), command("py", ["nanoodle-py"]), command("rs", ["nanoodle-rs"]),
  ];
  return [
    command("js", [process.execPath, "--", join(js, "bin/nanoodle.mjs")]),
    command("py", ["python3", "-m", "nanoodle"], { PYTHONPATH: join(py, "src"), PYTHONDONTWRITEBYTECODE: "1" }),
    command("rs", [binary]),
  ];
}

// No token, account, ambient .env file, proxy or user configuration goes to a probe.
export async function invoke(cmd, temp, ...args) {
  const env = { PATH: process.env.PATH, HOME: temp, TMPDIR: temp, LANG: "C.UTF-8", NO_COLOR: "1", ...cmd.env };
  const { stdout } = await execute([...cmd.argv, ...args], temp, env);
  return stdout;
}

// JS and Rust have a commands section. Python's argparse lists the verbs in
// braces. Capture the public argument declarations, not prose or examples.
export function parseHelp(help) {
  const section = help.match(/^commands:\n((?: +[^\n]+\n?)+)/m)?.[1] || "";
  const verbs = Array.from(section.matchAll(/^ {2}([a-z][\w-]*)\b/gm), match => match[1]);
  const choices = help.match(/^ {2}\{([a-z][\w,-]*)\}/m)?.[1];
  const commands = [...new Set(choices ? choices.split(",") : verbs)].sort();
  const flags = [...new Set(help.match(/--[a-z][a-z0-9-]*/g))].filter(s => s !== "--flag").sort();
  const parameters = {};
  for (const row of help.split("\n")) {
    if (!/^ {2}--[a-z]/.test(row)) continue;
    const declaration = row.slice(2).split(/ {2,}/, 1)[0];
    // argparse 3.13+ prints the shared argument only after the last alias.
    const aliases = declaration.split(", ").map(part => part.split(" "));
    const shared = aliases.at(-1)[1] ?? null;
    for (const [flag, value] of aliases) {
      if (flags.includes(flag)) parameters[flag] = value ?? shared;
    }
  }
  const surface = { commands, flags, parameters };
  if (help.includes("nanoodle -- run") && help.includes("nanoodle -- inspect")) surface.launcherSeparator = "--";
  return surface;
}

async function cliVersion(cmd, temp) {
  const text = (await invoke(cmd, temp, "--version")).trim();
  return text.split(/\s+/).at(-1);
}

// A developer can switch branches, edit a clean checkout or upgrade a
// package while the media tests are running. Recheck before accepting it.
export async function checkLocal(dirs, revisions, cmds, temp, report, check) {
  const installed = {};
  for (const cmd of cmds) {
    const { name } = cmd;
    if (!revisions[name].installed) continue;
    installed[name] = await cliVersion(cmd, temp);
    check("installed." + name, revisions[name].installed.version, installed[name]);
  }
  for (const [name, dir] of Object.entries(dirs)) {
    const { commit, dirty, edits } = revisions[name];
    if (commit) check(name + ".checkout", { commit, dirty, ...(edits && { edits }) }, revision(dir, report));
  }
  return installed;
}

export async function commandLine(cmd, version, temp, check) {
  const reported = await cliVersion(cmd, temp);
  check("version", version, reported);
  let help = await invoke(cmd, temp, "--help");
  if (cmd.name === "py") for (const action of ["run", "inspect"]) help += await invoke(cmd, temp, action, "--help");
  const surface = parseHelp(help);
  if (cmd.name === "js" && surface.launcherSeparator) {
    const separated = { ...cmd, argv: [...cmd.argv, surface.launcherSeparator] };
    check("launcherSeparator", reported, await cliVersion(separated, temp));
  }
  for (const action of ["run", "inspect"]) check("commands." + action, true, surface.commands.includes(action));
  for (const flag of ["--json", "--input", "--set", "--catalog", "--save-step", "--base-url"]) {
    check("flags." + flag, true, surface.flags.includes(flag));
    const argument = surface.parameters[flag];
    check("parameters." + flag, true, flag === "--json" ? argument === null : typeof argument === "string");
  }
  return { surface, reported };
}

// An older site's own checks may explicitly allow differences we now reject.
// Keep the probes here and give each one the selected runtime files.
export function siteChecks(site) {
  return [
    [ROOT, "scripts/sync-video-reference.mjs", "--check", "--site", site],
    [ROOT, "scripts/gen-js-engine.mjs", "--check", "--site", site],
    [ROOT, "scripts/check-js-parity.mjs", "--site", site],
    [ROOT, "scripts/check-njs-delegation.mjs", "--site", site],
    [ROOT, "scripts/check-njs-editor-delegation.mjs", "--site", site],
    [ROOT, "scripts/check-wired-ports.mjs", "--site", site],
    [ROOT, "scripts/check-chat-temperature.mjs", "--site", site],
    [ROOT, "scripts/check-default-models.mjs", "--site", site],
    [ROOT, "scripts/check-patchling-vendor.mjs", "--site", site],
    [ROOT, "scripts/check-motion-director.mjs", "--site", site],
    [ROOT, "scripts/check-hardware-contract.mjs", "--site", site],
    [ROOT, "scripts/check-trained-inputs.mjs", "--site", site],
    [ROOT, "scripts/check-video-modes.mjs", "--site", site],
    [ROOT, "scripts/check-video-modalities.mjs", "--site", site],
    [ROOT, "scripts/check-h3-lora-server-estimate.mjs", "--site", site],
  ];
}

export async function checkBundleExports(js, site, check) {
  const { stdout } = await execute([process.execPath, "--experimental-vm-modules",
    "scripts/executors/bundle-exports.mjs", js, site], ROOT);
  const result = JSON.parse(stdout), counts = {};
  for (const bundle of ["maker", "browser"]) {
    const { modules, exports, differences } = result[bundle];
    counts[bundle + "Modules"] = modules;
    counts[bundle + "Exports"] = exports;
    for (const { name, expected, found } of differences) check(bundle + "." + name, expected, found);
  }
  return counts;
}

export async function synchronized(dirs, check, site = ROOT) {
  const { js, py, rs } = dirs;
  const checks = [
    [js, "conformance/gen-nodes.mjs", "--check"],
    [js, "scripts/makers-page.mjs", "--check"],
    [js, "conformance/sync.mjs", "--check", "--to", py, "--to", rs],
    [js, "scripts/page-assets.mjs", "--check", site],
    [js, "scripts/browser-assets.mjs", "--check", site],
    ...siteChecks(site),
  ];
  for (const [dir, script, ...args] of checks) {
    try {
      const { stdout } = await execute([process.execPath, script, ...args], dir, { ...process.env, NANOODLE_JS: js });
      if (/^⊘/m.test(stdout)) check(script, "ran", stdout.trim());
    } catch (error) {
      check(script, "pass", error.message);
    }
  }
  let bundles;
  try {
    bundles = await checkBundleExports(js, site, (name, a, b) => check("exports." + name, a, b));
  } catch (error) {
    check("exports", "pass", error.message);
  }
  const manifest = repo => manifestIndex(read(join(repo, "conformance/MANIFEST.sha256")));
  const master = manifest(js);
  for (const name of ["py", "rs"]) {
    check(name + ".manifest", master, manifest(dirs[name]));
    check(name + ".table", json(join(js, "conformance/nodes.json")), json(join(dirs[name], "conformance/nodes.json")));
  }
  return { sharedFiles: Object.keys(master).length, sharedAssets: runtimeAssets(master), bundles };
}
