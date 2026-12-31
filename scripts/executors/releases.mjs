// Read public release metadata only when requested. No installs, registry
// credentials or dependency resolution are needed to compare versions.
const sources = {
  js: ["https://registry.npmjs.org/nanoodle/latest", data => [data.name, data.version]],
  py: ["https://pypi.org/pypi/nanoodle/json", data => [data.info?.name, data.info?.version]],
  rs: ["https://crates.io/api/v1/crates/nanoodle", data => [data.crate?.name, data.crate?.max_stable_version]],
};

export async function readReleases(request = fetch) {
  const result = {};
  for (const [key, [url, extract]] of Object.entries(sources)) {
    const response = await request(url, {
      redirect: "error", signal: AbortSignal.timeout(30_000),
      headers: { "User-Agent": "nanoodle-executor-check (https://github.com/nanoodlecom/nanoodle)" },
    });
    if (!response.ok) throw new Error("Could not check " + url + " (HTTP " + response.status + ")");
    const [name, version] = extract(await response.json());
    if (name !== "nanoodle" || typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) {
      throw new Error("Expected a stable nanoodle release from " + url);
    }
    result[key] = version;
  }
  return result;
}

// Limit this check to the three copyable install commands. Minimum versions
// for historical features elsewhere in the guide should stay as written.
export function installPins(guide) {
  const setup = guide.split('id="current-runner"')[1]?.split("</section>")[0] || "";
  const commands = Array.from(setup.matchAll(/<pre><code>([\s\S]*?)<\/code><\/pre>/g), m => m[1].trim());
  const one = pattern => {
    const versions = commands.flatMap(line => line.match(pattern)?.[1] || []);
    return versions.length === 1 ? versions[0] : null;
  };
  return {
    js: one(/^npm install --no-save nanoodle@(\d+\.\d+\.\d+)$/),
    py: one(/^python -m pip install "nanoodle\[render3d\]==(\d+\.\d+\.\d+)"$/),
    rs: one(/^cargo install nanoodle --locked --version (\d+\.\d+\.\d+)$/),
  };
}

export function checkReleases(published, revisions, advertised, check, guide) {
  for (const name of Object.keys(sources)) {
    const { installed, version } = revisions[name];
    check(name, published[name], installed ? installed.version : version);
    if (guide) check("guide." + name, published[name], guide[name]);
  }
  for (const [source, pin] of Object.entries(advertised || {})) check("advertised." + source, published.js, pin);
}
