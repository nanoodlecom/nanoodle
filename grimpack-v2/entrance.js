// The hosted game uses the Nanoodle cast. A local file can still play
// without a module server. Named gallery links keep their own checkpoints.
{
  const q = new URLSearchParams(location.search);
  const study = q.get("art") === "ashglass";
  if (study || (!q.has("art") && /^https?:$/.test(location.protocol))) {
    document.body.classList.add("ashglass");
    const style = document.createElement("link");
    style.rel = "stylesheet";
    style.href = "ashglass/night.css?v=25.1.1";
    document.head.append(style);
    if (study && q.get("impact") !== "0" && q.get("turn") !== "1" &&
        (q.get("night") === "1" || q.get("guide") === "knell") &&
        q.get("horde") !== "classic" && q.get("journey") !== "0" &&
        !["fight","cross","take","challenge","escape"].some(k => q.has(k)) && q.get("guide") !== "bell") {
      const scene = document.createElement("div");
      scene.id = "nave-entry";
      scene.setAttribute("role","status");
      scene.setAttribute("aria-label","Entering the Drowned Nave");
      document.body.append(scene);
      import("./ashglass/entrance-v2.mjs").then(m => m.approach(scene)).catch(() => {});
    }
  }
}
