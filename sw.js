// Offline běh aplikace. Soubory jdou vždy napřed ze sítě, takže nová
// verze se projeví hned; z mezipaměti jen když síť není.
// Data ani GitHub se tu neřeší - ty si hlídá aplikace sama.

// Při publikování k názvu přibude verze (verze.js), takže každé vydání má vlastní mezipaměť.
const CACHE = 'penize-my8k46ph';
const SHELL = [
  './', 'index.html', 'styles.css', 'app.js', 'prehled.js', 'investice.js', 'conseq.js', 'pohyby.js', 'mesic.js', 'spolecne.js', 'obalky.js', 'animace.js', 'vypisy.js', 'trh.js', 'trh-vypocty.js', 'vypocty.js', 'ui.js',
  'podnikani.js', 'sifra.js', 'widget.js', 'dane.js', 'doklady.js', 'faktury.js', 'logo.js', 'qr.js', 'manifest.webmanifest',
  'favicon.svg', 'ikona-180.png', 'ikona-192.png', 'ikona-512.png',
  'fonts/schibsted-latin.woff2', 'fonts/schibsted-latin-ext.woff2',
  // věty v aplikaci a písma na fakturách
  'fonts/manrope-latin.woff2', 'fonts/manrope-latin-ext.woff2',
  'fonts/newsreader-latin.woff2', 'fonts/newsreader-latin-ext.woff2', 'fonts/newsreader-italic-latin.woff2', 'fonts/newsreader-italic-latin-ext.woff2',
];

self.addEventListener('install', (e) => {
  // „reload“ obejde mezipaměť prohlížeče, ať se nesmíchají soubory ze dvou verzí.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/api/')) return;

  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      // Napřed přesně stejná verze souboru, až pak kterákoli.
      .catch(() => caches.match(e.request).then((hit) => hit || caches.match(e.request, { ignoreSearch: true }))
        // Úvodní stránku vracet jen místo stránky. Místo chybějícího skriptu by
        // ji prohlížeč zkusil spustit a aplikace by zůstala prázdná.
        .then((hit) => hit || (e.request.mode === 'navigate' ? caches.match('index.html') : Response.error()))),
  );
});
