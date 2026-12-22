// Never cache personalized HTML, auth, API or server-function responses.
const SHELL = "htn-shell-v3";
const ASSETS = "htn-assets-v2";
const OFFLINE = "/offline.html";

self.addEventListener("install", (event) => {
  // Keep the last usable worker if the recovery document cannot be installed.
  // Do not take over a client in the middle of a punch or an evidence upload.
  event.waitUntil(
    caches.open(SHELL).then(async (cache) => {
      const res = await fetch(OFFLINE, { cache: "reload", credentials: "omit" });
      if (!res.ok || res.redirected || !res.headers.get("content-type")?.includes("text/html")) {
        throw new Error("Offline page unavailable");
      }
      await cache.put(OFFLINE, res);
    }),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) => /^htn-(shell|assets)-v\d+$/.test(key) && key !== SHELL && key !== ASSETS,
            )
            .map((key) => caches.delete(key)),
        ),
      ),
  );
});

async function navigate(req) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(req, { signal: controller.signal });
    if (![502, 503, 504].includes(response.status)) return response;
  } catch {
    // Only the static recovery page is safe on a shared device.
  } finally {
    clearTimeout(timer);
  }
  const offline = await caches.match(OFFLINE, { cacheName: SHELL }).catch(() => undefined);
  return (
    offline ??
    new Response("Offline · لا يوجد اتصال", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    })
  );
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (
    req.method !== "GET" ||
    url.origin !== self.location.origin ||
    /^\/(api|_server|auth)(\/|$)/.test(url.pathname)
  )
    return;
  if (req.mode === "navigate") {
    event.respondWith(navigate(req));
    return;
  }
  if (
    !url.pathname.startsWith("/assets/") ||
    url.search ||
    !["style", "script", "font", "image"].includes(req.destination)
  )
    return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(ASSETS).catch(() => undefined);
      const cached = await cache?.match(req).catch(() => undefined);
      if (cached) return cached;
      const res = await fetch(req);
      if (
        cache &&
        res.status === 200 &&
        !res.redirected &&
        !res.headers.get("content-type")?.includes("text/html") &&
        !/private|no-store/i.test(res.headers.get("cache-control") ?? "")
      ) {
        await cache.put(req, res.clone()).catch(() => undefined);
      }
      return res;
    })(),
  );
});

self.addEventListener("push", (event) => {
  let data = { title: "HiTechNour", body: "", url: "/" };
  try {
    data = { ...data, ...(event.data ? event.data.json() : {}) };
  } catch {
    /* ignore */
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: "/icon-192.png",
      badge: "/favicon-32.png",
      data: { url: data.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) return client.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});
