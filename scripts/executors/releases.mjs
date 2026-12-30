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

export function checkReleases(published, revisions, advertised, check) {
  for (const name of Object.keys(sources)) {
    const { installed, version } = revisions[name];
    check(name, published[name], installed ? installed.version : version);
  }
  for (const [source, pin] of Object.entries(advertised || {})) check("advertised." + source, published.js, pin);
}
