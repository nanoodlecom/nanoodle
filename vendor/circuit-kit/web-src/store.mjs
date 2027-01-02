// What the parts search answered before, in the storage that a browser keeps for the files of a site. Where that is not allowed, in memory.
const NAME = "nanoodle-circuit-kit-1", MOST = 400;

export function browserStore() {
  const memory = new Map(), addressOf = (kind, id) => `https://kit.invalid/${kind}/${encodeURIComponent(id)}`;
  const open = (async () => { try { return await caches.open(NAME); } catch { return null; } })(); // a private window may refuse
  return {
    async get(kind, id) {
      const at = addressOf(kind, id); if (memory.has(at)) return memory.get(at);
      const cache = await open, hit = cache && await cache.match(at).catch(() => null);
      return hit ? hit.text() : null;
    },
    async set(kind, id, text) {
      const at = addressOf(kind, id), cache = await open; memory.set(at, text); if (!cache) return;
      await cache.put(at, new Response(text));
      const keys = await cache.keys(); for (const old of keys.slice(0, Math.max(0, keys.length - MOST))) await cache.delete(old); // the oldest go first
    },
  };
}
