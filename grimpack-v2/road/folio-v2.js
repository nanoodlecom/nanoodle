/* One sentence in the Abbot's hand for each night fully explored.
   Only an ink mark can cross from the book into the campaign. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports) module.exports = build(require("./pilgrimage.js"));
  else root.RoadFolio = build(root.BellRoad);
})(globalThis, function (J) {
  "use strict";
  const lines = [
    "I lit four candles at the gate. He held his hands to them a long while before I let him in.",
    "He offered me a penny for the bridge. It was still warm from under his tongue.",
    "He asked to hear his name. When I read it aloud, all the boats turned in the water.",
    "His voice crossed the ford ahead of him. It begged me to turn him back.",
    "I count the living at this bridge. For thirty winters I have written one.",
    "They beat a dent out of his breastplate at the quarry. It rose under my ribs.",
    "The hangman sent me the measure of the knight’s neck on a length of cord. It fits.",
    "He saw me writing under the ice. I felt him reading over my shoulder.",
    "I let the choir sing his name through once. On the second verse I heard my mother calling me in to supper.",
    "When he struck the bell I bit down hard. There was iron between my teeth.",
  ];
  const sites = J.graph(0);
  const count = sites.flat().length;
  function leaves(held) {
    return sites.map((row, i) => {
      const found = row.reduce((n, p) => n + Number(held.has(p.id)), 0);
      return { row, night: i + 1, found, line: found === row.length ? lines[i] : "" };
    });
  }
  // Count distinct places still to come after this stop, on one walk.
  // A union of reachable places would count mutually exclusive branches.
  // There are at most 128 walks. Ignore timing, enemies and gifts.
  function paths(road, held) {
    const visits = new Map();
    const walk = [];
    function visit(p, total) {
      if (p.exits.length === 0) {
        for (const site of walk) {
          let pair = visits.get(site.id);
          if (!pair) {
            pair = { site, via: new Map() };
            visits.set(site.id, pair);
          }
          const from = walk[0];
          pair.via.set(from, Math.max(pair.via.get(from) || 0, total));
        }
      }
      for (const idx of p.exits) {
        const next = road.sites[p.night][idx];
        walk.push(next);
        visit(next, total + Number(!held.has(next.id)));
        walk.pop();
      }
    }
    if (road?.current) visit(road.current.site, 0);
    return visits;
  }
  function route({ site, via }) {
    const [first, other] = [...via.entries()];
    const names = (n) => n + (n === 1 ? " new place" : " new places");
    const reach = via.has(site) ? "Next stop" : other ? "Either road" : "Via " + first[0].name;
    if (!other || other[1] === first[1]) return reach + " · Up to " + names(first[1]) + " by Night 10";
    return (
      "Either road · Up to " +
      names(first[1]) +
      " via " +
      first[0].name +
      " or " +
      other[1] +
      " via " +
      other[0].name
    );
  }
  function render(main, book, road, at, mark) {
    const { held } = book,
      pages = leaves(held);
    const visited = held.size;
    const complete = visited === count;
    const options = paths(road, held);
    const done = pages.filter((p) => p.line).length;
    const focus = pages.find((p) => p.row.some((site) => site.id === at));
    const next = pages.find((p) => p.row.some((site) => options.has(site.id) && !held.has(site.id)));
    const first = focus || next || pages.find((p) => !p.line && p.found) || pages[0];
    const html = pages
      .map(({ row, night, found }) => {
        const status = found === row.length ? "complete" : found ? "partial" : "empty";
        const dots = row.map((site) => '<i class="' + (held.has(site.id) ? "ink" : "") + '"></i>').join("");
        return (
          '<button class="' +
          status +
          '" aria-label="Night ' +
          night +
          ", " +
          found +
          " of " +
          row.length +
          ' places cleared" aria-controls="folio-entry"><b>' +
          night +
          '</b><span aria-hidden="true">' +
          dots +
          "</span></button>"
        );
      })
      .join("");
    main.innerHTML =
      '<div class="eyebrow">The Abbot’s hand · ' +
      done +
      " of 10</div>" +
      "<h2>The Book of the Living</h2>" +
      '<div id="folio-image"><img alt="Four candles burn beside a great book. A thumbprint stains the page." src="assets/road/folio.webp"></div>' +
      '<p id="folio-count">' +
      visited +
      " of " +
      count +
      " places cleared" +
      (book.device ? "" : " this visit") +
      "</p>" +
      '<div id="folio-tabs" role="group" aria-label="Read by night">' +
      html +
      "</div>" +
      '<div id="folio-entry" aria-live="polite"></div>' +
      (complete
        ? '<button class="action" id="folio-turn">Turn the last page</button>'
        : '<p id="folio-help">Clear every place on a night to reveal its line. Return by another road on your next journey.</p>');
    const tab = [...main.querySelectorAll("#folio-tabs button")];
    const entry = main.querySelector("#folio-entry");
    const image = main.querySelector("#folio-image img");
    const turn = main.querySelector("#folio-turn");
    function item(p) {
      const score = held.get(p.id);
      const path = options.get(p.id);
      const marked = road?.mark === p.id;
      const status = score
        ? ["", "Cleared", "Torment", "Flawless"][score]
        : !road
          ? "Unseen"
          : path
            ? ""
            : road.current.site.id === p.id
              ? "Here"
              : "Next journey";
      let line =
        '<div class="folio-place' + (at === p.id ? " here" : "") + '"><div><strong>' + p.name + "</strong>";
      if (status) line += "<small>" + status + "</small>";
      line += "</div>";
      if (score) line += "<p>" + book.fragment(p.id) + "</p>";
      else if (path) line += "<small>" + route(path) + "</small>";
      if (path && p.company && (!score || marked))
        line +=
          '<button class="text-btn" data-pin="' +
          p.id +
          '" aria-label="' +
          (marked ? "Hide routes to " : "Show routes to ") +
          p.name +
          '">' +
          (marked ? "Hide routes" : "Show routes here") +
          "</button>";
      return line + "</div>";
    }
    function show(p) {
      const last = !p;
      for (let j = 0; j < tab.length; j++) tab[j].setAttribute("aria-pressed", String(p === pages[j]));
      image.parentElement.classList.toggle("other", last);
      if (turn) turn.hidden = last;
      if (last) {
        image.alt =
          "A hand in a steel gauntlet holds the Abbot’s quill. A knight approaches across the bridge.";
        entry.innerHTML =
          '<h3>On the other side</h3><div class="folio-after"><p>You wake at the Abbot’s desk. The ink beneath your thumb is wet.</p><p>There, on the far bank, a torch.<br>You know the tear in that red cloak.</p><p>How many living souls crossed the bridge today?</p><p>One.</p></div>';
        return;
      }
      image.alt = "Four candles burn beside a great book. A thumbprint stains the page.";
      const missing = p.row.length - p.found;
      const voice = p.line
        ? "<blockquote>“" + p.line + "”</blockquote>"
        : "<small>" + missing + (missing === 1 ? " place missing" : " places missing") + "</small>";
      entry.innerHTML = "<h3>Night " + p.night + "</h3>" + voice + p.row.map(item).join("");
      for (const action of entry.querySelectorAll("button[data-pin]"))
        action.onclick = () => mark(action.dataset.pin);
    }
    tab.forEach((btn, i) => {
      btn.onclick = () => show(pages[i]);
    });
    if (turn)
      turn.onclick = () => {
        show(null);
        main.querySelector("#folio-tabs").querySelector("button").focus({ preventScroll: true });
        main.closest("dialog").scrollTop = 0;
      };
    show(first);
  }
  return { leaves, paths, route, render, count };
});
