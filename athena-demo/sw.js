/* Athena 公開デモ (GitHub Pages) service worker.
   方針（指示）: キャッシュは端末に残し、消さない。再訪時は
   端末内のキャッシュから即表示し、ネットワークは裏側で
   新しい版を取りに行くだけ（stale-while-revalidate）。
   有効化時にキャッシュを消すことはしない。更新は取得した
   新しいコピーでその場で置き換える。
   対象は同一オリジンの GET のみ。学習データの送信
   （別オリジンへの POST）には一切触れない。 */
var CACHE_NAME = "athena-demo-cache";
var CORE = [
  "./",
  "./index.html",
  "./app/",
  "./app/index.html",
  "./app/app.js",
  "./app/engine.js",
  "./app/kb.js"
];

self.addEventListener("install", function(event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function(cache) {
      return cache.addAll(CORE);
    }).then(function() { return self.skipWaiting(); })
  );
});

/* 消さない: 古いキャッシュの削除はしない。制御だけ引き継ぐ。 */
self.addEventListener("activate", function(event) {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", function(event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    caches.open(CACHE_NAME).then(function(cache) {
      return cache.match(req, { ignoreSearch: true }).then(function(cached) {
        var network = fetch(req).then(function(res) {
          if (res && res.ok) cache.put(req, res.clone());
          return res;
        }).catch(function(err) {
          if (cached) return cached;
          throw err;
        });
        return cached || network;
      });
    })
  );
});
