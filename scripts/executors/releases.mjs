import { createHash } from "node:crypto";

const maxArchive = 32 * 1024 * 1024;
const sources = {
  js: ["https://registry.npmjs.org/nanoodle/latest", data => [data.name, data.version]],
  py: ["https://pypi.org/pypi/nanoodle/json", data => [data.info?.name, data.info?.version]],
  rs: ["https://crates.io/api/v1/crates/nanoodle", data => [data.crate?.name, data.crate?.max_stable_version]],
};

// Bound the decoded body even when the server omits Content-Length. Never
// unpack an archive or keep it on disk. Only the metadata needs buffering.
async function read(url, request, hash, limit = hash ? maxArchive : 2 * 1024 * 1024) {
  try {
    const response = await request(url, {
      redirect: "error", cache: "no-cache", signal: AbortSignal.timeout(30_000),
      headers: { "User-Agent": "nanoodle-executor-check (https://github.com/nanoodlecom/nanoodle)" },
    });
    if (response.status !== 200 || Number(response.headers.get("content-length")) > limit) {
      await response.body?.cancel();
      throw new Error(response.status !== 200 ? "HTTP " + response.status : "file too large");
    }
    if (!response.body) throw new Error("empty response");
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > limit) throw new Error("file too large");
      if (hash) hash.update(chunk);
      else chunks.push(chunk);
    }
    if (!size) throw new Error("empty response");
    return hash ? size : JSON.parse(Buffer.concat(chunks));
  } catch (error) {
    // fetch rejects a forbidden redirect before returning an HTTP response.
    const reason = error.cause?.code || error.cause?.message;
    throw new Error("Could not check " + url + " (" + error.message + (reason ? ", " + reason : "") + ")");
  }
}

export const readMetadata = (url, request = fetch) => read(url, request);
// Detailed chat rows include parameter constraints for individual routes.
export const readChatMetadata = (url, request = fetch) => read(url, request, null, 8 * 1024 * 1024);

async function metadata(request) {
  const releases = {}, data = {};
  for (const [key, [url, extract]] of Object.entries(sources)) {
    data[key] = await readMetadata(url, request);
    const [name, version] = extract(data[key]);
    if (name !== "nanoodle" || typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) {
      throw new Error("Expected a stable nanoodle release from " + url);
    }
    releases[key] = version;
  }
  return { releases, data };
}

export async function readReleases(request = fetch) {
  return (await metadata(request)).releases;
}

// Pin the file names and origins independently of the registry responses.
// PyPI's storage path uses BLAKE2b. Verify the actual bytes with SHA-256.
export async function readPublication({ download = false, check } = {}, request = fetch) {
  const { releases, data } = await metadata(request);
  const { js, py, rs } = releases, releaseFiles = {};
  const npm = "https://registry.npmjs.org/nanoodle/-/nanoodle-" + js + ".tgz";
  const { tarball, integrity } = data.js.dist || {};
  if (tarball !== npm || typeof integrity !== "string" || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(integrity)) {
    throw new Error("Expected " + npm + " with SHA-512 integrity");
  }
  releaseFiles.npm = { url: npm, sha512: integrity.slice(7) };
  const hex = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
  for (const [kind, type, suffix] of [["wheel", "bdist_wheel", "-py3-none-any.whl"], ["sdist", "sdist", ".tar.gz"]]) {
    const filename = "nanoodle-" + py + suffix;
    const matches = data.py.urls?.filter(f => f.filename === filename) || [];
    const file = matches[0], path = file?.digests?.blake2b_256;
    if (matches.length !== 1 || file.packagetype !== type || file.yanked !== false || !hex(path) ||
        !hex(file.digests.sha256) || file.url !== "https://files.pythonhosted.org/packages/" +
        path.slice(0, 2) + "/" + path.slice(2, 4) + "/" + path.slice(4) + "/" + filename) {
      throw new Error("Expected an active PyPI file " + filename + " with its official URL and SHA-256");
    }
    releaseFiles[kind] = { url: file.url, sha256: file.digests.sha256, size: file.size };
  }
  const versions = data.rs.versions?.filter(v => v.num === rs) || [], crate = versions[0];
  if (versions.length !== 1 || crate.crate !== "nanoodle" || crate.yanked !== false || !hex(crate.checksum) ||
      crate.dl_path !== "/api/v1/crates/nanoodle/" + rs + "/download") {
    throw new Error("Expected an active nanoodle " + rs + " crate with its download path and SHA-256");
  }
  releaseFiles.crate = { url: "https://static.crates.io/crates/nanoodle/nanoodle-" + rs + ".crate",
    sha256: crate.checksum, size: crate.crate_size };
  for (const [name, { url, sha512, sha256, size }] of Object.entries(releaseFiles)) {
    if (!sha512 && (!Number.isSafeInteger(size) || size <= 0 || size > maxArchive)) {
      throw new Error("Invalid published size for " + url);
    }
    if (!download) continue;
    try {
      const hash = createHash(sha512 ? "sha512" : "sha256");
      const bytes = await read(url, request, hash);
      if (size && size !== bytes) throw new Error("Expected " + size + " bytes from " + url + ", received " + bytes);
      const actual = hash.digest(sha512 ? "base64" : "hex"), expected = sha512 || sha256;
      if (actual !== expected) throw new Error("Digest mismatch for " + url + " (expected " + expected + ", received " + actual + ")");
    } catch (error) {
      // A CDN can lag a newly published version. Fail the check, but still
      // check the remaining downloads and run the independent CLI tests.
      if (!check) throw error;
      check("archives." + name, "verified download", error.message);
    }
  }
  return { releases, releaseFiles };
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
