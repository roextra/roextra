// Our own page (pages/switcher.ts) in a frame on Roblox's page: in the window (window.ts) and in the creator site's picker (picker.ts).
// No account data here: the worker answers only that page.
import { tellWindow } from "../link";

type Say = { close?: boolean; again?: boolean; height?: number };
/** `loaded`: our page is in it. `close`: it asks to be closed, or something else was loaded into it. `beat` runs every frame. */
export function connect(frame: HTMLIFrameElement, signal: AbortSignal, on: { loaded?(): void; close(): void; height?(px: number): void; beat?(): void }) {
  const src = chrome.runtime.getURL("options/switcher.html"), own = new URL(chrome.runtime.getURL("/")), origin = `${own.protocol}//${own.host}`, o = { signal, capture: true };
  // A fresh secret per window. The worker answers only the frame that sends it back, so a page that frames our switcher by itself gets nothing.
  const token = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  let loads = 0;
  // Every frame. The secret is addressed to our page: Roblox's scripts never see it.
  const beat = () => {
    if (signal.aborted) return;
    requestAnimationFrame(beat);
    on.beat?.();
    if (loads) frame.contentWindow?.postMessage({ rxAcct: 1, token }, origin);
  };
  beat();
  frame.addEventListener("load", () => {
    if (!frame.getAttribute("src")) return; // the empty frame
    if (loads++) return on.close(); // something else was loaded into it, or the page moved it
    on.loaded?.();
  }, o);
  // Somebody else is signed in now. Not reload(): the browser fades over (look/move.early.ts) only for a real step, and a step to an address with a "#" would load nothing
  const again = () => {
    on.close();
    const at = location.pathname + location.search;
    try { sessionStorage.setItem("rx.again", JSON.stringify([at, location.hash])); } catch { /* storage is blocked: the first tab, then */ }
    location.replace(location.origin + at); // the origin too: a path can start with "//", which alone would be another site
  };
  addEventListener("message", (e) => {
    if (e.source !== frame.contentWindow || e.origin !== origin || e.data?.rxAcct !== 1) return;
    const d = e.data as Say;
    if (d.close === true) on.close(); else if (d.again === true) again(); else if (typeof d.height === "number") on.height?.(d.height);
  }, o);
  addEventListener("pagehide", () => on.close(), o); // coming back with the Back button must not show a window the worker forgot
  return {
    /** The worker answers the page inside only once it knows about this frame. false: it does not. `ink`: whose text colour tells dark from light. */
    async start(ink: Element, more = ""): Promise<boolean> {
      const known = await tellWindow(true, token);
      if (signal.aborted) return true;
      if (known === undefined) return false;
      const [r = 0, g = 0, b = 0] = getComputedStyle(ink).color.match(/[\d.]+/g)?.map(Number) ?? [];
      frame.src = `${src}?t=${r + g + b > 384 ? "dark" : "light"}${more}`;
      return true;
    },
  };
}
