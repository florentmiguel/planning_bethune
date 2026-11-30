// Planning Événements — fonctionnement sans réseau.
// Fichiers de l'appli : réseau d'abord (pour recevoir les mises à jour), copie en cache si le réseau manque.
// Les appels à Supabase ne passent pas par ici : l'appli gère elle-même la file d'attente hors ligne.
const CACHE = "ptg-v2";
const FICHIERS = ["./", "index.html", "config.js", "xlsx.js", "aide.js", "caisse.js", "manifest.webmanifest", "logo.png", "favicon.png", "apple-touch-icon.png", "icon-192.png", "icon-512.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => Promise.all(FICHIERS.map(f => c.add(f).catch(() => {})))).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  const cle = url.origin + url.pathname; // config.js?123 → même copie que config.js
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    try {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 6000);
      // no-cache : toujours redemander au serveur si le fichier a changé (sinon le navigateur garde l'ancien ~10 min)
      const r = await fetch(req, { signal: ctl.signal, cache: "no-cache" }); clearTimeout(t);
      if (r.ok) c.put(cle, r.clone());
      return r;
    } catch (x) {
      const m = await c.match(cle) || (req.mode === "navigate" ? await c.match(url.origin + url.pathname.replace(/[^/]*$/, "") + "index.html") || await c.match(url.origin + url.pathname.replace(/[^/]*$/, "")) : null);
      return m || new Response("Hors ligne", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
  })());
});
