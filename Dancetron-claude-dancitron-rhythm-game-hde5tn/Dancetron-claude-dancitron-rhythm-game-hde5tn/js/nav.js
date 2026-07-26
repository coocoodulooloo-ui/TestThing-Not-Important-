// Shared header behavior: every page includes the same <header> markup
// (copy-pasted, since this is a plain multi-page site with no templating
// step) and this tiny script just highlights whichever nav link matches
// the current page. Kept deliberately dumb — no routing, no framework.
export function markActiveNavLink() {
  const here = location.pathname.split("/").pop() || "index.html";
  document.querySelectorAll(".site-nav a").forEach((a) => {
    const target = a.getAttribute("href");
    if (target === here) a.classList.add("active");
  });
}

markActiveNavLink();
