// The gallery and its guides link to the same JSON sources. Include the
// sample and edition so downloads from different pages keep distinct names.
export function galleryFilename(file) {
  const path = file.replace(/^gallery\//, "");
  if (!/^[\w-]+(?:\/[\w-]+)+\.json$/.test(path)) throw Error("Invalid gallery workflow: " + file);
  return path.replace(/^([\w-]+)\/workflow\.json$/, "$1-sample")
    .replace(/\/workflow\.json$/, "")
    .replace(/\/graph\.json$/, "-original")
    .replace(/\.json$/, "")
    .replace("/alternates/", "/")
    .replaceAll("/", "-") + ".noodle";
}
