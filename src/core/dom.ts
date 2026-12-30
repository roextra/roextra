// The page's ONE observer. It collects what Roblox added or removed and looks once per frame, before the paint: nothing we add flickers,
// and a hidden tab (no frames) costs nothing. It is off while nobody waits.
import { later, listen, report } from "./again";
import type { Place, Where } from "./types";
export { report };

export type Child = Node | string | number | null | undefined | false | readonly Child[];
export type Props = Record<string, unknown> | null;

/** Make an element. Text is always text, never HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v as EventListener); // onClick
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? "" : v as string);
  }
  for (const kid of (kids as unknown[]).flat(9)) if (kid != null && kid !== false) el.append(kid as Node | string);
  return el;
}

const typed = new Set<HTMLElement & { value?: string }>();
/** A field the user types in. */
export const wrote = (e: Event): void => { for (const el of typed) if (!el.isConnected) typed.delete(el); typed.add(e.composedPath()[0] as HTMLElement); };
/** Is there text that would be lost? Not a search, a tick, a slider or a choice, and not what the kit has saved already (`was`). */
export const writing = (): boolean => [...typed].some((e) => {
  const tag = e.cloneNode() as Element, text = e.value ?? e.textContent; tag.removeAttribute("value"); // React writes the text there: it can hold "search" too
  return e.isConnected && !/search|<sel|type="(check|ra|col)/i.test(tag.outerHTML) && text && text !== e.dataset?.was;
});

type Live = { sel: string; add: (el: Element) => void | (() => void); seen: Map<Element, null | void | (() => void)>; attrs?: MutationObserver; filter?: string[] };
type Placed = { el: HTMLElement; put: () => void };
const waits = new Map<string, Set<(el: Element) => void>>();
const lives = new Set<Live>();
const placed = new Set<Placed>();
const early = new Set<HTMLElement>(); // put last in a box of which Roblox's page may still bring the rest
export const loading = () => document.readyState === "loading";
const flushed = new Set<() => void>(); // one-shot: the next time Roblox changed something

const query = (sel: string) => document.querySelector(sel);
const waiting = () => [...waits.keys()].join();
let observer: MutationObserver | undefined;
let added: Element[] | null = [], removed = false, frame = 0, owed: (() => void) | undefined;

function wake(): void {
  observer ??= new MutationObserver((records) => {
    // A class can arrive after the last child. Check once per burst, never poll an idle tab.
    if (waits.size) owed ??= later(250, () => { owed = undefined; check(); });
    for (const r of records) {
      if (!added && removed) break; // nothing more to learn: the next look sees everything
      if (r.type === "attributes") continue;
      if (!removed) for (const el of r.removedNodes) if (element(el)) { removed = true; break; }
      if (!added) continue;
      for (const el of r.addedNodes) if (element(el)) added.push(el);
      if (added.length > 100) added = null; // one full look is cheaper, and nothing is held
    }
    if ((removed || added?.length !== 0) && !frame) frame = requestAnimationFrame(look);
  });
  // Long-lived waits should only hear about attributes used by their selectors.
  const attributeFilter = waiting().match(/(?<=\[\s*)[a-z][\w-]*|[.#]/g)
    ?.map((s) => s === "#" ? "id" : s === "." ? "class" : s) ?? [];
  observer.observe(document, { childList: true, subtree: true, attributeFilter });
}
const element = (n: Node): n is Element => n.nodeType === 1;
function rest(): void {
  if (waits.size || lives.size || placed.size || flushed.size) return;
  observer?.disconnect(); observer = undefined;
  added = []; removed = false;
}

const guard = <T>(run: () => T) => { try { return run(); } catch (e) { report("page", e); } };

function meet(l: Live, el: Element): void {
  if (l.seen.has(el) && l.seen.get(el) !== null) return;
  l.seen.set(el, guard(() => l.add(el)));
  l.attrs?.observe(el, { attributes: true, subtree: true, attributeFilter: l.filter! });
}
const lose = (l: Live, el: Element) => { const undo = l.seen.get(el); l.seen.delete(el); if (undo) guard(undo); };
const holds = (r: Element, sel: string) => r.matches(sel) || r.querySelector(sel);
function check(roots?: Element[]): void {
  if (!roots && !query(waiting())) return;
  for (const [sel, set] of waits) {
    if (roots && !roots.some((r) => holds(r, sel))) continue;
    const el = query(sel);
    if (el) for (const done of set) done(el);
  }
}

/** In the part of the page that Roblox draws anew: a chat window or a badge in the top bar is no new page. */
const inPage = (el: Element): boolean => { const main = query("#container-main"); return !main || main.contains(el) || el.contains(main); };
function look(): void {
  frame = 0;
  const batch = added, roots = batch ?? [document], gone = removed, grew = roots.length, theirs = flushed.size > 0 && (!batch || batch.some((el) => inPage(el) && !/^(STYLE|SCRIPT|LINK)$/.test(el.tagName) && ![...placed].some((p) => p.el.contains(el))));
  added = []; removed = false;
  /** Of what is new: the parts that match one of these, or hold a match. */
  const holding = (any: string) => batch?.filter((r) => r.isConnected && holds(r, any));
  if (gone) {
    for (const l of lives) for (const el of [...l.seen.keys()]) if (!el.isConnected) lose(l, el);
  }
  if (gone || grew) for (const p of [...placed]) if (!p.el.isConnected) p.put();
  if (grew) {
    // the page brought something behind ours: ours go last again, in the order they were put. Over once the page is whole
    if ([...early].some((el) => !early.has((el.nextElementSibling ?? el) as HTMLElement))) for (const el of early) el.parentElement?.append(el);
    if (!loading()) early.clear();
  }
  if (grew && lives.size) {
    // most of what Roblox adds is of no interest to anybody: ask that once per element, not once per listener
    const some = holding([...lives].map((l) => l.sel).join()) ?? roots;
    for (const l of [...lives]) for (const r of some) {
      if (!r.isConnected) continue;
      if (r !== document && (r as Element).matches(l.sel)) meet(l, r as Element);
      for (const el of r.querySelectorAll(l.sel)) meet(l, el);
    }
  }
  if (grew && waits.size) check(holding(waiting()));
  if (theirs) for (const run of [...flushed]) guard(run);
  rest();
}

export function find(sel: string, ms: number, signal: AbortSignal): Promise<Element | null> {
  const el = query(sel);
  if (el || signal.aborted) return Promise.resolve(signal.aborted ? null : el);
  return new Promise((resolve) => {
    const set = waits.get(sel) ?? new Set();
    waits.set(sel, set);
    const end = (hit: Element | null) => {
      clearTimeout(timer); off();
      set.delete(end);
      if (!set.size) {
        waits.delete(sel);
        if (!waits.size) { owed?.(); owed = undefined; }
        rest(); if (observer) wake(); // discard attributes no remaining selector needs
      }
      resolve(hit);
    };
    const off = listen(signal, "abort", () => end(null));
    const timer = setTimeout(() => end(query(sel)), ms); // a hidden tab draws no frames: look once more
    set.add(end); wake();
  });
}

export function each(sel: string, add: Live["add"], filter?: readonly string[]): () => void {
  const l: Live = { sel, add, seen: new Map() };
  if (filter) {
    l.filter = filter as string[];
    l.attrs = new MutationObserver((records) => {
      const changed = new Set<Element>();
      for (const r of records) for (let el = r.target as Element | null; el && !changed.has(el); el = el.parentElement) changed.add(el);
      for (const el of changed) if (l.seen.has(el)) {
        lose(l, el);
        if (el.isConnected) {
          if (el.matches(sel)) meet(l, el);
          else l.seen.set(el, null); // inactive until another attribute change or a move restores the match
        }
      }
    });
  }
  const here = document.querySelectorAll(sel); // throws for a bad selector, before it can spoil the shared question in look()
  lives.add(l); if (!observer) wake();
  for (const el of here) meet(l, el);
  return () => { lives.delete(l); l.attrs?.disconnect(); for (const el of [...l.seen.keys()]) lose(l, el); rest(); };
}

const SPOT = { before: "beforebegin", after: "afterend", first: "afterbegin", last: "beforeend" } as const satisfies Record<Where, InsertPosition>;
/** Keeps `el` at its place until the result is called. */
export function place(el: HTMLElement, { at, where = "after" }: Place): () => void {
  let puts = 0, last = 0;
  const p: Placed = { el, put: () => {
    const a = typeof at === "string" ? query(at) : typeof at === "function" ? at() : at;
    if (!a?.isConnected) return;
    if (Date.now() - last > 2000) puts = 0;
    if (puts++ > 10) return; // Roblox throws it out again and again: stop fighting
    last = Date.now();
    a.insertAdjacentElement(SPOT[where], el);
  } };
  p.put();
  placed.add(p); if (!observer) wake();
  if (where === "last" && loading()) early.add(el);
  return () => { placed.delete(p); early.delete(el); el.remove(); rest(); };
}

/** The next frame in which Roblox, not we, added something, or after `ms`. */
export function settled(ms: number, run: () => void): () => void {
  const go = () => { if (off()) run(); };
  const off = () => { clearTimeout(timer); const pending = flushed.delete(go); rest(); return pending; };
  const timer = setTimeout(go, ms);
  flushed.add(go); if (!observer) wake();
  return off;
}

// ── near the screen: one IntersectionObserver ──
const nears = new Map<Element, Set<() => void>>();
let io: IntersectionObserver | undefined;
export function near(el: Element, run: () => void): () => void {
  io ??= new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) if (isIntersecting) { const set = nears.get(target); off(target); set?.forEach(guard); }
  }, { rootMargin: "300px", scrollMargin: "300px" }); // the second: also inside a box that scrolls by itself, like the sidebar of a community page
  const off = (x: Element) => { nears.delete(x); io!.unobserve(x); };
  const set = nears.get(el) ?? new Set();
  nears.set(el, set); set.add(run); io.observe(el);
  return () => { set.delete(run); if (!set.size && nears.get(el) === set) off(el); };
}

// ── read first, then write: one frame for everybody ──
let reads: (() => () => void)[] = [];
export function layout<T>(read: () => T, write: (v: T) => void, alive: () => boolean): void {
  if (!reads.length) requestAnimationFrame(() => {
    const batch = reads; reads = [];
    const writes = batch.map(guard);
    for (const w of writes) if (w) guard(w);
  });
  reads.push(() => { if (!alive()) return () => {}; const v = read(); return () => { if (alive()) write(v); }; });
}
