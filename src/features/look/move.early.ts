// From page to page without an empty one in between: the browser keeps the old page's picture on the screen, and fades it out once the new page
// has drawn. Also on create.roblox.com. A browser that can't do this loads pages as before.
import type { Early } from "../../core";

export const early: Early = { pages: "*", create: true };

const MAX = 700, QUIET = 100; // ms: the longest wait for the new page, and how long nothing may change before it counts as drawn
export function run(): void {
  let y = 0;
  // Left by step.ts, for one load of the same address. The "#" (the open tab) is back before Roblox reads it
  try {
    const left = sessionStorage.getItem("rx.back"); sessionStorage.removeItem("rx.back");
    const was = JSON.parse(left ?? "null") as { at: string; y: number; hash: string } | null;
    if (was?.at === location.origin + location.pathname + location.search) {
      y = Number(was.y) || 0;
      if (was.hash && !location.hash) history.replaceState(history.state, "", was.hash);
    }
  } catch { /* storage is blocked */ }
  if (!("onpagereveal" in window)) return;
  const back = () => { if (y) scrollTo({ top: y, behavior: "instant" }); y = 0; }; // once: a page kept for the Back button is revealed again
  const el = document.createElement("style");
  el.textContent = "@media (prefers-reduced-motion:no-preference){@view-transition{navigation:auto}}::view-transition-group(*),::view-transition-old(*),::view-transition-new(*){animation-duration:.15s}";
  document.documentElement.append(el);
  addEventListener("pagereveal", ({ viewTransition: move }) => {
    const settle = (fades: Animation[]) => {
      if (!fades.length && !y) return;
      const go = () => { seen.disconnect(); clearTimeout(quiet); clearTimeout(end); back(); for (const a of fades) a.play(); };
      const calm = () => { clearTimeout(quiet); quiet = setTimeout(() => document.readyState === "loading" ? calm() : go(), QUIET); };
      const seen = new MutationObserver(calm), end = setTimeout(go, MAX);
      let quiet: ReturnType<typeof setTimeout> | undefined;
      for (const a of fades) a.pause();
      seen.observe(document, { childList: true, subtree: true });
      calm();
    };
    const plain = () => settle([]); // no fade, or it was skipped: the new page is simply there, and still has to grow before it can scroll
    if (move) move.ready.then(() => settle(document.getAnimations().filter((a) => (a.effect as KeyframeEffect).pseudoElement?.startsWith("::view-transition"))), plain); else plain();
  });
}
