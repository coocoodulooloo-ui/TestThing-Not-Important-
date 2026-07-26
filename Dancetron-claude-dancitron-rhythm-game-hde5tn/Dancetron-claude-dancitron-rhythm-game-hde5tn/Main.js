// sw.js — a deliberately minimal service worker. Its only real job is to
// exist and register: that's one of the two requirements a browser
// checks before it will let a page be "installed" as a standalone app
// (the other being manifest.webmanifest) -- installing is what makes
// Dancitron open in its own window with no address bar/tabs, instead of
// a normal browser tab.
//
// It also caches the app shell (the pages/scripts/styles, not the large
// video/model files) so the menu screens still load if you're offline --
// a small bonus in keeping with the "offline-capable" goal, not the main
// point of this file.

const CACHE_NAME = "dancitron-shell-v1";
const SHELL_FILES = [
  "index.html",
  "profiles.html",
  "songs.html",
  "game.html",
  "results.html",
  "css/style.css",
  "css/game.css",
  "css/results.css",
  "js/nav.js",
  "js/session.js",
  "js/profiles.js",
  "js/db.js",
  "js/song-loader.js",
  "js/scoring.js",
  "js/player-assignment.js",
  "js/audio-feedback.js",
  "js/profiles-page.js",
  "js/songs-page.js",
  "js/results-page.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_FILES)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Network-first for the app shell (so edits during development show up
// immediately), falling back to cache when offline. Everything else
// (video files, the MoveNet model fetch, etc.) is left untouched --
// intercepting those isn't this file's job.
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  const isShellFile = SHELL_FILES.some((f) => url.pathname.endsWith("/" + f) || url.pathname === "/" + f);
  if (event.request.method !== "GET" || !isShellFile) return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
