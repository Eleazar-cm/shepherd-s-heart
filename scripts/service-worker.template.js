// Service worker template. vite.config.ts fills the two placeholders at build time.
// Only the app shell (HTML, JS, CSS, icons and manifest) is cached.
// API requests, cross-origin requests, non-GET requests and requests with an
// Authorization header are never intercepted, so they always go to the network.

const PRECACHE_URLS = __PRECACHE_URLS__;
const CACHE_PREFIX = "cbc-akotolante-shell-";
const CACHE_NAME = CACHE_PREFIX + "__CACHE_VERSION__";
const SHELL_URL = "/index.html";
const OFFLINE_URL = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        cache.addAll(PRECACHE_URLS.map((url) => new Request(url, { cache: "reload" })))
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isApiPath(url) {
  const path = url.pathname.toLowerCase();
  return path === "/api" || path.startsWith("/api/");
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  // Cross-origin requests include the API origin: let the browser handle them.
  if (url.origin !== self.location.origin) return;
  if (isApiPath(url)) return;
  if (request.headers.has("authorization")) return;

  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(request));
    return;
  }

  event.respondWith(cacheFirst(request));
});

async function handleNavigation(request) {
  try {
    return await fetch(request);
  } catch (_error) {
    const shell = await caches.match(SHELL_URL, { cacheName: CACHE_NAME });
    if (shell) return shell;
    const offline = await caches.match(OFFLINE_URL, { cacheName: CACHE_NAME });
    if (offline) return offline;
    return new Response(
      "<!doctype html><meta charset=\"utf-8\"><title>Offline</title><body style=\"font-family:system-ui;padding:24px\"><h1>You are offline</h1><p>Check your internet connection and try again.</p></body>",
      { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request, { cacheName: CACHE_NAME });
  if (cached) return cached;
  // Not part of the precached shell: fetch it, but do not store it.
  return fetch(request);
}
