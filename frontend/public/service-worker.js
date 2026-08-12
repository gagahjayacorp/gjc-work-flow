/* Self-destructing Service Worker (kill-switch permanen).
   Memaksa unregister Service Worker lama + menghapus semua cache di HP pengguna,
   lalu me-reload semua tab. File ini TIDAK meng-cache apa pun. */

self.addEventListener("install", function () {
  self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    (async function () {
      // 1) Hapus SEMUA cache browser.
      try {
        var keys = await caches.keys();
        await Promise.all(keys.map(function (k) { return caches.delete(k); }));
      } catch (e) {}

      // 2) Unregister service worker ini secara paksa.
      try {
        await self.registration.unregister();
      } catch (e) {}

      // 3) Minta semua tab yang terbuka untuk reload -> langsung memakai versi bersih.
      try {
        var clients = await self.clients.matchAll({ type: "window" });
        clients.forEach(function (client) {
          try { client.navigate(client.url); } catch (e) {}
        });
      } catch (e) {}
    })()
  );
});

// Tidak pernah meng-intercept / meng-cache request apa pun.
self.addEventListener("fetch", function () {});
