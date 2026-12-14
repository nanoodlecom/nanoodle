/* Same scouting report before a decision and during spectator play.
   RoadRaid reads commitments, never individual targets or future inputs. */
window.RoadTimetable = (() => {
  "use strict";
  // The scout, the map pins and the travelling figure share one sheet.
  // Keep the small version if the original is slow or unavailable.
  const sheet = "assets/road/wayfarers.webp";
  let figures;
  function wayfarers() {
    const sketch = window.RoadSketches?.[sheet];
    if (!sketch) return sheet;
    if (!figures) {
      const style = document.documentElement.style;
      style.setProperty("--wayfarers", 'url("' + sketch.url + '")');
      figures = new Image();
      figures.onload = () => style.removeProperty("--wayfarers");
      figures.src = sheet;
    }
    return figures.complete && figures.naturalWidth ? sheet : sketch.url;
  }
  const notes = [
    "The company comes first. Watch the gold path.",
    "The first company shields the thief at the same gate.",
    "Two neighbouring gates. Keep both approaches in reach.",
    "Opposite gates. Let the first company come to you.",
  ];
  // Only claim the enemy changed its mind when replaying the same
  // comparison without history actually picks a different attack.
  function tell(plan) {
    const decision = plan.strategy;
    if (!decision || decision.neutral === decision.pick || !Number.isInteger(decision.neutral)) return "";
    const index = decision.mix.indexOf(Math.max(...decision.mix));
    if (decision.mix[index] < 0.39) return "";
    return [
      "The thief expects you to cover both fronts.",
      "The thief expects your towers to stay put.",
      "The thief expects you to watch the crowd.",
      "The thief expects a guard at the fire.",
    ][index];
  }
  // A boss may call two groups of the same kind. The summary counts
  // enemies, while the timetable preserves every origin and arrival.
  function company(band) {
    const counts = new Map();
    for (const b of band) counts.set(b.name, (counts.get(b.name) || 0) + b.count);
    return [...counts].map(([name, n]) => n + " " + name.toLowerCase()).join(" · ");
  }
  const arrivals = new WeakMap();
  function returning(s) {
    const plan = s.road?.current;
    if (!plan?.chief || !plan.band.length) return "";
    if (!arrivals.has(plan))
      arrivals.set(
        plan,
        RoadRaid.events(plan).filter((e) => e.elite && e.home),
      );
    const next = arrivals.get(plan).find((e) => e.tick > s.tick);
    if (!next || next.tick - s.tick > 180) return "";
    return next.gate + " in " + Math.ceil((next.tick - s.tick) / 60) + "s · " + next.home;
  }
  function intent(plan) {
    if (plan.chief)
      return plan.band.length ? "The companies you passed return as elites." : "No company reached the bell.";
    if (!plan.raid) return "The thief follows the gold path. Meet it at the fire.";
    return [notes[plan.raid.form], tell(plan)].filter(Boolean).join(" ");
  }
  function show(plan, subdued = false) {
    const name = plan.chief ? "The great bell" : plan.raid ? RoadRaid.names[plan.raid.form] : "The thief";
    if (!subdued) wayfarers();
    const sigil = subdued ? "" : '<span aria-hidden="true" class="effigy ' + (plan.chief || "thief") + '"></span>';
    const rows = RoadRaid.events(plan).map(
      (o) =>
        '<li class="' +
        o.kind +
        '" data-tick="' +
        o.tick +
        '"><span>' +
        o.tick / 60 +
        "s</span><span>" +
        o.gate +
        "</span><div>" +
        o.name +
        (o.home && (plan.called || plan.chief) ? "<small>From " + o.home + "</small>" : "") +
        "</div></li>",
    );
    return (
      '<section class="timetable"><div>' +
      sigil +
      "<div><b>" +
      name +
      "</b><span>" +
      intent(plan) +
      '</span></div></div><ol aria-label="Key arrivals">' +
      rows.join("") +
      "</ol></section>"
    );
  }
  return { show, intent, tell, company, returning, wayfarers };
})();
