/* Locations survive the end of a run. Remember a success, never award
   permanent stats. No markup, story text or thumbnails come from storage. */
window.RoadBook = (() => {
  "use strict";
  const J = BellRoad,
    G = GRIM;
  const key = "grimpack-road-places";
  const places = J.graph(0).flat();
  const lookup = new Map(places.map((p) => [p.id, p]));
  const inscriptions = [
    "You find four little handprints in the soot. One is still warm.",
    "A weight breaks the surface. It is a church door, barred from the outside.",
    "The last mould opens. Your name stands out in hot relief.",
    "The boatman lays a coin on your tongue. He knows you will be back.",
    "The branch above your head has been polished smooth by a rope.",
    "When you raise the torch, one shadow stays behind to mind the graves.",
    "He steps onto the far bank in your armour. You hear him call your horse.",
    "You press a gauntlet to the nearest print. Something squeezes back.",
    "The Abbot puts a finger to his lips. Behind him, the book of the living lies open at a single name.",
    "Halfway up, the prints become the tracks of your own boots.",
    "The hammers fall silent. The last one takes its time.",
    "A small tooth rises past your cheek and settles into an open mouth.",
    "When you hold your breath, a hundred voices falter.",
    "The bells are hollow. What you heard was the knocking of teeth.",
    "The lead seal splits. A woman inside whispers the number of fires you brought.",
    "A thin red thread runs from the rock into the seam of your glove.",
    "Your reflection takes off its helm. The water is very deep.",
    "The foam parts. A child’s copper bell turns slowly on its chain.",
    "There is one place left in the stalls. The wood is warm.",
    "You turn the stone over. On the other side is the date you set out.",
    "The bell wheel makes one last turn. Its whole circumference bears the marks of human teeth.",
  ];
  const held = new Map();
  let device = true;
  function read() {
    try {
      const stored = JSON.parse(localStorage.getItem(key) || "{}");
      for (const p of places) {
        const n = stored?.[p.id];
        if ([1, 2, 3].includes(n)) held.set(p.id, Math.max(held.get(p.id) || 0, n));
      }
    } catch {
      device = false;
    }
  }
  read();
  function record(s) {
    if (!s.road || !s.result) return;
    read();
    const { site } = s.road.current;
    delete s.road.discovery;
    const last = held.get(site.id) || 0;
    const next = s.result.perfect ? 3 : s.diff.vengeance ? 2 : 1;
    if (last >= next) return;
    held.set(site.id, next);
    if (!last) s.road.discovery = site.id;
    try {
      localStorage.setItem(key, JSON.stringify(Object.fromEntries(held)));
    } catch {
      device = false;
    }
  }
  function fragment(id) {
    return held.has(id) ? inscriptions[places.indexOf(lookup.get(id))] : "";
  }
  function register() {
    read();
    if (!held.size) return "";
    return (
      '<button id="read-living" class="action"><span>The Book of the Living</span><small>' +
      held.size +
      " of " +
      places.length +
      " places cleared</small></button>"
    );
  }
  function chronicle(s) {
    const road = s.road;
    if (!road) return "";
    return (
      '<details class="leaves"><summary>Your road · ' +
      s.stats.nights.length +
      " of 10 nights</summary>" +
      RoadBells.progress(road) +
      road.track
        .map((entry, i) => {
          const result = s.stats.nights[i];
          const site = lookup.get(entry.id);
          const blessing = entry.gift ? J.gifts[entry.gift].name : entry.called ? "Rang early" : "";
          const aside = entry.passed
            ? " · " + lookup.get(entry.passed).name + " joined " + J.bossName(i + 1)
            : "";
          return (
            '<div class="leaf lit"><span>' +
            (i + 1) +
            "</span><div><b>" +
            site.name +
            "</b>" +
            (result ? "<small>" + (result.perfect ? "Flawless" : result.kills + " slain") + "</small>" : "") +
            (blessing ? '<p class="fate">' + blessing + aside + "</p>" : "") +
            (result ? "<p>" + fragment(entry.id) + "</p>" : "") +
            "</div></div>"
          );
        })
        .join("") +
      "</details>"
    );
  }
  function page(s, n) {
    if (!s.road) return "";
    const step = s.road.track[n - 1],
      site = lookup.get(step.id);
    const stats = s.stats.nights[n - 1]?.volley || s.volley;
    if (!stats) return "";
    const { swaps, landed, launches, turns, cords, cut, silentTicks } = stats;
    const reply = cords
      ? "<br>Cut " +
        cut +
        " of " +
        cords +
        " red " +
        (cords === 1 ? "cord" : "cords") +
        (silentTicks
          ? " · Towers silent for " + (silentTicks / 60).toFixed(1) + "s in total"
          : " · No shots muted")
      : "";
    const hunting = stats.reads ? " · " + stats.reads + " towers assessed for binding" : "";
    return (
      '<div class="pack-report"><b>' +
      site.name +
      "</b> · " +
      landed +
      " of " +
      launches +
      " shots hit<br>" +
      swaps +
      " targets chosen over the nearest foe · " +
      turns +
      " course corrections" +
      reply +
      hunting +
      "</div>"
    );
  }
  function passage(s) {
    return (
      '<h3>At the fork</h3><div class="ledger">' +
      s.road.offers
        .map(({ site, gift, band, passed }) => {
          const count = band.reduce((a, b) => a + b.count, 0);
          return (
            "<b>" +
            site.name +
            "</b> · " +
            J.gifts[gift].short +
            "<br>" +
            (passed
              ? "Face " +
                count +
                " " +
                site.company.name.toLowerCase() +
                ". Leave " +
                passed.count +
                " " +
                passed.name.toLowerCase() +
                " to " +
                J.bossName(site.night) +
                "."
              : count
                ? count + " returning elites."
                : "You dispersed every company.")
          );
        })
        .join("<br><br>") +
      "</div>"
    );
  }
  function guide() {
    return (
      "<h3>The Bell Road</h3><p>Take one road and its blessing. The other company joins the next boss as elites. Or ring early with B to fight both here while they’re mortal. The blessing pays the toll. Tap the boss to see who’s waiting. Change roads or ring early to see who would join them.</p>" +
      "<p>Tap a future stop and choose Show routes here. Blue flags tell you which roads lead there. You still choose a road at each fork. A blessing can turn into a rest if you’re wounded, or ash if you’ve collected every card of its kind. Tap the little book by the night’s score to read the inscription you found.</p>" +
      "<p>Press C to compare two roads. A dashed red thread shows who will march to the boss. A solid thread means they’re on their way. Tap the battlefield to see who arrives, where and when.</p>" +
      "<h3>Break the red cord</h3><p>Each company tries to silence one tower. Walk across the red cord, or touch the tower, to cut it and ready another shot. You can do this before the bell closes. The spell from a returning company lasts longer.</p>" +
      "<h3>Read the signs</h3><p>Select a tower. A skull suggests a position for the crowd. A flame suggests a different position to catch the thief. A heart marks a healing spot. Tap Scout or press H to compare positions. Brighter marks promise more for the goal you picked. Try a spot to see the change, then confirm it or close the map. You can turn suggestions off in Settings.</p>" +
      "<p>Drag the dead through blue pools to slow them. Leave a red grate before the rim fills. Its fire burns both sides. A white seal speeds up a tower by 25% or increases a Font’s healing. The pack loses your trail in grave fog. Watch for ambushes as you leave.</p>" +
      "<p>Your towers travel with you. Move them for free before each night. Surviving barricades return as free stakes. A saved road resumes at the fork or before battle. Abandoning the run erases that save. After a run, choose Roads untaken to see how the Double fares at the forks you passed. Take control to try an alternate fight.</p>" +
      "<p>There are three endings. Take seven blessings for The Full Choir, ring early at every fork for The Silent Road, or do some of each for The Last Hand. See your tally by tapping the boss on the map. You can ask the Double to compare just the gifts or just the early bells.</p>" +
      "<p>After a defeat, choose Your shade on the map or press S. Choose Show routes here to find your way back. The shade keeps your old floor and towers for practice. Clear that place on a real journey to lay it to rest. A new defeat moves the shade. Vigil and Torment each keep their own.</p>" +
      "<p>Choose Practice after the last fight. Turn on suggestions to test a new post. Move one tower and see your own commands play out again. Gold marks the original. Blue shows what changed. If you outlive the recording, you can keep fighting. Practice never changes your save. Tap Pack sight to see where the hunters expected you to go. The red eye marks their guess. The white diamond marks your true position one second after the sighting.</p>"
    );
  }
  function approach() {
    return '<details class="leaves"><summary>How the hunt works</summary><p>Small networks trained with ParticleGAN run here on your device. The road draws eight plans for each place and weighs the approaches, your last fight and where a tower could stand. The thief compares four attacks against four ways to set towers. It remembers how you defended past fires. You see the chosen gates before you buy a card, and they stay fixed.</p><p>The pack forecasts movement from earlier sightings. From the second night it can order a flank, a rush or a feint. Its eyes brighten together. Follow the hint or break its line of sight. A company estimates which tower is about to hurt it most. Once a spell starts, its target stays fixed.</p><p>Towers consider the shots already on their way and look for lines or clusters. Bolts can correct by five degrees in total. Hold your aim to choose your own target.</p></details>';
  }
  return {
    held,
    get device() {
      return device;
    },
    read,
    record,
    fragment,
    chronicle,
    register,
    page,
    passage,
    guide,
    approach,
  };
})();
