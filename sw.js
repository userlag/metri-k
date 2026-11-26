// Service worker: guarda la "cáscara" del panel para abrir rápido e instalarlo como app.
// Los datos de las máquinas NUNCA se guardan aquí: siempre se piden en vivo.
const VERSION = "metrik-panel-v19";
const ARCHIVOS = ["./", "index.html", "styles.css", "app.js", "config.js", "marca.js", "manifest.webmanifest",
  "icon-192.png", "icon-512.png", "apple-touch-icon.png", "favicon.svg"];

self.addEventListener("install", (e) => {
  // Archivo por archivo: si falta uno, el resto igual se guarda y la app se puede instalar
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(ARCHIVOS.map((f) => c.add(f).catch(() => {})))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;   // API de Supabase: directo a la red
  // Red primero (para recibir actualizaciones del panel); si no hay red, la copia guardada
  e.respondWith(fetch(e.request).then((r) => {
    const copia = r.clone();
    caches.open(VERSION).then((c) => c.put(e.request, copia));
    return r;
  }).catch(() => caches.match(e.request).then((r) => r || caches.match("index.html"))));
});
