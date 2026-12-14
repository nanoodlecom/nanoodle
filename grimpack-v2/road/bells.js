/* Three endings for the same victory condition. Count only the seven
   genuine forks. A boss or the starting gate cannot add a blessing. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports) module.exports = build();
  else root.RoadBells = build();
})(globalThis, function () {
  "use strict";
  const original = "assets/choir/judgement.webp";
  const diptych = "assets/road/lastbells.webp";
  const endings = {
    choir: {
      name: "The Full Choir",
      goal: "Take the blessing at all seven forks.",
      image: diptych,
      lower: true,
      art: "Pale mouths sing into the knight’s helm, lit from within.",
      line: "You lift your helm. The choir draws its next breath inside your chest.",
    },
    hand: {
      name: "The Last Hand",
      goal: "Ring early at least once and take at least one blessing.",
      image: original,
      lower: true,
      art: "The knight looks toward the light beyond the broken bell.",
      line: "The bell comes down. The clapper is a gauntlet, black with soot. Your right hand is bare.",
    },
    silence: {
      name: "The Silent Road",
      goal: "Ring early at all seven forks.",
      image: diptych,
      lower: false,
      art: "Across a frozen bridge, empty armour kneels beneath a silent bell.",
      line: "An empty suit of armour kneels beneath the last bell. As you turn to leave, you hear it getting to its feet.",
    },
  };
  const keys = Object.keys(endings);
  function tally(track, preview) {
    const actions = track.filter((e) => e.passed || e.called).map((e) => !!e.called);
    if (preview?.called || preview?.passed) actions.push(!!preview.called);
    const rings = actions.filter(Boolean).length;
    const gifts = actions.length - rings;
    const path = !actions.length ? null : !rings ? "choir" : !gifts ? "silence" : "hand";
    return { actions, rings, gifts, path, ending: actions.length === 7 ? path : null };
  }
  function win(s) {
    if (!s.road || s.phase !== "win") return;
    return tally(s.road.track).ending;
  }
  function mask(n) {
    return Number.isInteger(n) && n >= 0 && n <= 7 ? n : 0;
  }
  function unlock(record, key) {
    if (keys.includes(key)) record.endings = mask(record.endings) | (1 << keys.indexOf(key));
  }
  function gallery(records, subdued) {
    const vigil = mask(records.vigil?.endings),
      torment = mask(records.torment?.endings);
    let count = 0;
    const entries = keys.map((key, i) => {
      const e = endings[key];
      const marks = [];
      if (vigil & (1 << i)) marks.push("Vigil");
      if (torment & (1 << i)) marks.push("Torment");
      const seen = marks.length > 0;
      if (seen) count++;
      const painting =
        seen && !(subdued && key === "choir")
          ? '<div class="last-picture' +
            (e.lower ? " beneath" : "") +
            '"><img loading="lazy" alt="' +
            e.art +
            '" src="' +
            e.image +
            '"></div>'
          : "";
      return (
        '<div class="last-entry">' +
        painting +
        "<strong>" +
        e.name +
        "</strong><span>" +
        (marks.join(" · ") || "Unseen") +
        "</span><p>" +
        e.goal +
        "</p>" +
        (seen ? "<p><em>" + e.line + "</em></p>" : "") +
        "</div>"
      );
    });
    return (
      '<details class="leaves" id="last-pages"><summary>Endings · ' +
      count +
      " of 3</summary><p>Defeat Vesper to keep the ending you earned. Saving all four fires earns Unbroken on any road.</p>" +
      entries.join("") +
      "</details>"
    );
  }
  function progress(road, preview) {
    const { actions, rings, gifts, path, ending } = tally(road.track, preview);
    if (!path) return "";
    const legend = (preview ? "With this choice · " : "") + rings + " early · " + gifts + " blessed";
    const line = Array.from(
      { length: 7 },
      (_, i) =>
        '<i class="' +
        (i >= actions.length ? "empty" : actions[i] ? "early" : "gift") +
        (preview && i === actions.length - 1 ? " pending" : "") +
        '"></i>',
    ).join("");
    const choice =
      ending || path === "hand"
        ? "Victory leads to " + endings[path].name + "."
        : path === "silence"
          ? "Keep ringing for The Silent Road."
          : "Keep every blessing for The Full Choir.";
    return (
      '<div class="bell-tally"><div aria-hidden="true">' +
      line +
      "</div><span>" +
      legend +
      "</span><span>" +
      choice +
      "</span></div>"
    );
  }
  return { endings, tally, win, unlock, gallery, progress };
});
