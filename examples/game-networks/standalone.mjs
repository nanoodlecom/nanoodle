// Use the same self-contained source for the downloadable game and the CLI test.
// Fetch only these fixed site assets when a visitor asks for an offline copy.
export async function standalone(graph, read) {
  const [page, css, art, game, license] = await Promise.all(
    ["./", "reef.css", "art.js", "reef.js", "../../LICENSE"].map(name => read(name)),
  );
  const inline = js => "<script>\n" + js.replace(/<\/script/gi, "<\\/script") + "</script>";
  const json = JSON.stringify(graph).replaceAll("<", "\\u003c");
  const notice = license.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
  const html = page
    .replace('<link rel="stylesheet" href="reef.css">', () => "<style>\n" + css + "</style>")
    .replace('<script src="../../vendor/njs-engine.js"></script>', "")
    .replace('<script src="connect.js"></script>', "")
    .replace('<script src="art.js"></script>', () => inline(art))
    .replace('<script src="reef.js"></script>', () => inline(game))
    .replace(/(<script id="workflow" type="application\/json">)[\s\S]*?<\/script>/, (_, tag) => tag + json + "</script>")
    .replace("</body>", () => '<pre hidden id="license">' + notice + "</pre>\n</body>");
  if (!html.includes(json) || /<script[^>]* src=|<link[^>]* href=/.test(html)) throw Error("Incomplete game.");
  return html;
}
