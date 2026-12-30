import type { Mount, PageCss } from "./api";
import { wrote } from "../core";
import { h } from "./dom";
import { later } from "./guard";
import { still } from "./motion/engine";
import { BASE, TOKENS } from "./tokens";

// One parsed sheet per CSS text, shared by every root on the page: 100 cards cost one parse.
const parsed = new Map<string, CSSStyleSheet>();
const kit: string[] = [];
const roots = new Set<WeakRef<ShadowRoot>>();
const closed = new WeakMap<Element, ShadowRoot>();
const fallback = new WeakMap<ShadowRoot, HTMLStyleElement>();

/** Only the kit knows which control has focus inside its own closed mounts. */
export function deepActive(): Element | null {
  let at = document.activeElement;
  while (at) {
    const next: Element | null | undefined = (at.shadowRoot ?? closed.get(at))?.activeElement;
    if (!next) break;
    at = next;
  }
  return at;
}

// A sealed root shares no name with the page. Page CSS can set or @property any --name it knows, so there every --name gets a random one.
const sealed = new WeakSet<ShadowRoot>(), KEY = `--k${crypto.getRandomValues(new Uint32Array(2)).join("")}-`;
const OWN = TOKENS.replace(":where(body){", ".rx{direction:ltr;").replace(":where(body.dark-theme){", ".rx.k-dark{").replace("html[data-rx-still] body{", ".rx.k-still{").replace("reduce){body{", "reduce){.rx{").replace(/--rx-font:[^;]+/, (own) => (globalThis.location?.protocol.endsWith("extension:") ? own : "--rx-font:system-ui,sans-serif")); // a page could swap its font to fake a price

function adopt(root: ShadowRoot, css: string, local = false): void {
  if (sealed.has(root)) css = css.replace(/--(?=[a-z])/g, KEY);
  const style = fallback.get(root);
  if (style) {
    if (local) root.append(h("style", null, css)); // local CSS stays last as more kit parts load
    else style.append(css);
    return;
  }
  try {
    let s = parsed.get(css);
    if (!s) { s = new CSSStyleSheet(); s.replaceSync(css); parsed.set(css, s); }
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, s];
  } catch { // Firefox can refuse shared sheets from a content script
    const sheet = h("style", null, css);
    fallback.set(root, sheet); root.append(sheet);
  }
}

/** A component's own rules, added the first time that component is built. In a layer, so an area's `css` always wins. */
export function use(css: string): void {
  const text = `@layer base,kit;@layer kit{${css}}`;
  if (kit.includes(text)) return;
  kit.push(text);
  for (const ref of roots) { const r = ref.deref(); if (r) adopt(r, text); else roots.delete(ref); }
}

export function ensureTokens(): void {
  if (!document.getElementById("rx-tokens")) (document.head ?? document.documentElement).append(h("style", { id: "rx-tokens" }, TOKENS));
}

const placed = new Set<string>();
export const pageCss: PageCss = (css) => {
  if (placed.has(css)) return;
  placed.add(css); ensureTokens();
  (document.head ?? document.documentElement).append(h("style", null, css));
};

/** Open windows, last one on top. Messages move into the top one, because everything outside a modal window is out of reach. */
export const windows: { box: HTMLElement; closing: Set<() => void> }[] = [];

declare const __RX_TEST__: boolean | undefined; // the test build opens closed roots (plan, decision 19)
const OPEN = typeof __RX_TEST__ !== "undefined" && __RX_TEST__;

export const mount: Mount = (host, o = {}) => {
  ensureTokens();
  const root = host.attachShadow({ mode: (o.closed || o.sealed) && !OPEN ? "closed" : "open" });
  const ref = new WeakRef(root), off = new AbortController(), box = h("div", { class: "rx" });
  if (o.sealed) { sealed.add(root); adopt(root, OWN); box.classList.toggle("k-dark", document.body.classList.contains("dark-theme")); box.classList.toggle("k-still", still()); }
  adopt(root, `@layer base,kit;@layer base{${BASE}}`);
  if (fallback.has(root)) adopt(root, kit.join("\n"));
  else for (const css of kit) adopt(root, css);
  if (o.css) adopt(root, o.css, true);
  roots.add(ref);
  root.append(box);
  box.addEventListener("pointerover", (e) => { const el = later.hint && (e.target as Element).closest<HTMLElement>("[title]"), t = el?.title ?? ""; if (el) later.hint!(el, () => t); }); // an emptied one too: its old words go
  if (root.mode === "closed") { closed.set(host, root); root.addEventListener("input", wrote); } // the page's own event names only the host
  const destroy = () => { if (off.signal.aborted) return; off.abort(); roots.delete(ref); host.remove(); };
  if (o.signal?.aborted) destroy();
  o.signal?.addEventListener("abort", destroy, { once: true, signal: off.signal });
  return { host, box, signal: off.signal, destroy };
};
