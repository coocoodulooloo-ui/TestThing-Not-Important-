// Registers sw.js so the browser will treat Dancitron as installable
// (see manifest.webmanifest) -- once installed, launching it opens a
// standalone app window with no address bar or tabs, instead of a normal
// browser tab. Included on every page so the install prompt can appear
// no matter which screen someone starts from.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch((err) => {
      console.warn("Service worker registration failed (installability won't work, but the game still will):", err);
    });
  });
}
