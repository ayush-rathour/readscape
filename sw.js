/* change the version when you add or rename files */
const CACHE = "readscape-v1";
const LOCAL = [
  "./",
  "index.html",
  "style.css",
  "script.js",
  "library.js",
  "manifest.webmanifest",
  "icon.svg",
  "icon-192.png",
  "icon-512.png",
];
const CDN = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
const FONTS =
  "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=SUSE:wght@500&display=swap";

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then(async (c) => {
      await c.addAll([...LOCAL, CDN + "pdf.min.js", CDN + "pdf.worker.min.js"]);
      await c.add(FONTS).catch(() => {});
      await self.skipWaiting();
    }),
  );
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("readscape-") && k !== CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
async function keep(request, response) {
  if (response.ok) {
    const c = await caches.open(CACHE);
    await c.put(request, response.clone()).catch(() => {});
  }
  return response;
}
self.addEventListener("fetch", (e) => {
  const { request } = e;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin === location.origin) {
    /* own files: network first, so updates show; cache when offline */
    e.respondWith(
      fetch(request)
        .then((r) => keep(request, r))
        .catch(
          async () =>
            (await caches.match(request, { ignoreSearch: true })) ||
            Response.error(),
        ),
    );
  } else if (
    /(cdnjs\.cloudflare|cdn\.jsdelivr|fonts\.(googleapis|gstatic))/.test(
      url.host,
    )
  ) {
    /* versioned libraries and fonts: cache first */
    e.respondWith(
      caches
        .match(request)
        .then((hit) => hit || fetch(request).then((r) => keep(request, r))),
    );
  }
});
