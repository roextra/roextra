// From page to page without an empty one in between: the browser keeps the old page's picture on the screen, and fades it out once the new page
// has drawn. Also on create.roblox.com. A browser that can't do this loads pages as before.
import type { Early } from "../../core";

export const early: Early = { pages: "*", create: true };

const MAX = 700, QUIET = 100; // ms: the longest wait for the new page, and how long nothing may change before it counts as drawn
export function run(): void {
  let y = 0;
  // Left by a step to the same address (again.feature.ts, accounts/window/frame.ts): the "#" is back before Roblox reads it. A step that was cancelled leaves it for another page: not used there
  try {
    const [at, hash, top] = JSON.parse(sessionStorage.getItem("rx.again") ?? "[]") as [string?, string?, number?];
    sessionStorage.removeItem("rx.again");
    if (at === location.pathname + location.search) { if (hash && !location.hash) history.replaceState(history.state, "", hash); y = top ?? 0; }
  } catch { /* storage is blocked */ }
  if (!("onpagereveal" in window)) return;
  const back = () => { if (y) scrollTo({ top: y, behavior: "instant" }); y = 0; }; // once: the Back button shows this page again
  const late = () => { if (document.readyState === "complete") back(); else addEventListener("load", back, { once: true }); };
  const el = document.createElement("style");
  el.textContent = "@media (prefers-reduced-motion:no-preference){@view-transition{navigation:auto}}::view-transition-group(*),::view-transition-old(*),::view-transition-new(*){animation-duration:.15s}";
  document.documentElement.append(el);
  addEventListener("pagereveal", ({ viewTransition: move }) => {
    if (!move) return late();
    move.ready.then(() => {
      const fades = document.getAnimations().filter((a) => (a.effect as KeyframeEffect).pseudoElement?.startsWith("::view-transition"));
      const go = () => { seen.disconnect(); clearTimeout(quiet); clearTimeout(end); back(); for (const a of fades) a.play(); };
      const calm = () => { clearTimeout(quiet); quiet = setTimeout(() => document.readyState === "loading" ? calm() : go(), QUIET); };
      const seen = new MutationObserver(calm), end = setTimeout(go, MAX);
      let quiet: ReturnType<typeof setTimeout> | undefined;
      for (const a of fades) a.pause();
      seen.observe(document, { childList: true, subtree: true });
      calm();
    }).catch(late); // skipped: the new page is simply there
  });
}
