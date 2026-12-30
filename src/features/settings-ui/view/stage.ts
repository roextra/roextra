// What a setting does, shown: its clip and its words. Big beside the list, where it follows the pointer and the keyboard, or under a row when
// there is no room beside it. The clips are recordings of RoExtra on real Roblox pages with made-up people (scripts/clips).
import { iBolt, iPlay, iWarn } from "../../../ui/icons";
import type { Opt } from "../model";
import { iStop } from "./icons";
import { badge, button, disclosure, h, isStill, real, swap } from "./kit";
import { clip, loadMore } from "./parts";

const TIMES = 3;
export type Film = {
  readonly el: HTMLElement;
  /** Fetch the clip and rest on its last picture, the one that shows what the setting does. */
  load(): void;
  /** Three times, then rest. `explicit`: the user pressed Preview, so it also plays with reduced motion. */
  play(explicit?: boolean): void;
  /** Rest on its last picture. */
  stop(): void;
  /** Let go of the clip and its memory. load() brings it back. */
  release(): void;
  readonly playing: boolean;
  /** Playing because the user pressed Preview: the pointer leaving does not stop it. */
  readonly pinned: boolean;
  /** Its first picture is there, or it takes too long. */
  readonly ready: Promise<void>;
};

/** A clip with its Preview button. Empty until load() or play(). `onPlay`: right before it starts. */
export function film(id: string, title: string, onPlay?: () => void): Film {
  const v = h("video", { playsinline: true, preload: "auto", tabindex: -1, "aria-hidden": "true" });
  v.muted = true; // the attribute alone does not count on an element a script made
  let left = 0, pinned = false;
  const last = () => { if (Number.isFinite(v.duration)) v.currentTime = Math.max(0, v.duration - 0.05); };
  const mark = () => {
    btn.set({ label: left ? "Stop" : "Preview", icon: left ? iStop : iPlay, pressed: left > 0 });
    btn.el.setAttribute("aria-label", `${left ? "Stop preview of" : "Preview"} ${title}`);
  };
  const load = () => { if (!v.hasAttribute("src")) v.setAttribute("src", clip(id)); };
  const stop = () => { if (!left) return; left = 0; pinned = false; v.pause(); last(); mark(); };
  const release = () => { stop(); if (v.hasAttribute("src")) { v.removeAttribute("src"); v.load(); } };
  const play = (explicit = false) => {
    if (!explicit && isStill()) return;
    onPlay?.();
    load();
    left = TIMES; pinned = explicit; v.currentTime = 0;
    mark();
    void v.play().catch(() => {});
  };
  const toggle = () => { if (left) stop(); else play(true); };
  v.addEventListener("loadedmetadata", () => { if (!left) last(); });
  v.addEventListener("ended", () => { if (left > 1 && v.isConnected) { left--; void v.play().catch(() => {}); } else stop(); });
  const btn = button({ label: "Preview", icon: iPlay, size: "s", pressed: false, onPress: toggle });
  btn.el.classList.add("film-btn");
  const el = h("div", { class: "film", onclick: (e: Event) => { if (!btn.el.contains(e.target as Node) && real(e)) toggle(); } }, v, btn.el);
  mark();
  const ready = new Promise<void>((go) => { v.addEventListener("loadeddata", () => go(), { once: true }); v.addEventListener("error", () => { el.hidden = true; stop(); go(); }); setTimeout(go, 600); });
  return { el, load, play, stop, release, ready, get playing() { return left > 0; }, get pinned() { return pinned; } };
}

/** The setting whose clip shows this one: itself, or what it hangs on. */
export function clipOf(o: Opt | undefined, map: ReadonlyMap<string, Opt>): string {
  for (let x = o, n = 0; x && n < 8; x = x.parent ? map.get(x.parent) : undefined, n++) if (x.clip) return x.id;
  return "";
}

let details = false; // opened once, they stay open for the next setting
/** Its name, what it does, what to be careful with, and the small print behind "Details". */
function words(o: Opt, titled: boolean): HTMLElement {
  const small = h("p", { class: "muted" }), more = disclosure({ label: "Details", open: details, body: small, onToggle: (on) => { details = on; } });
  more.el.hidden = true;
  loadMore().then((m) => { small.textContent = m[o.id]?.more ?? ""; more.el.hidden = !small.textContent; }, () => {}); // without it the first line still says what it does
  const notes = [o.does ? badge(o.does, { tone: "warn", icon: iWarn }) : null, o.risk === "launches" ? badge("Can launch Roblox", { tone: "warn", icon: iWarn }) : null, o.risk === "background" ? badge("Works in the background", { icon: iBolt }) : null].filter((x) => !!x);
  return h("div", { class: "words" }, titled ? h("h2", null, o.title) : null, h("p", { class: "lead" }, o.short), notes.length ? h("div", { class: "notes" }, notes) : null, more.el);
}

export type Stage = {
  /** The settings on screen now, in order. */
  show(ids: readonly string[]): void;
  /** Under a row instead. Returns what lets go of its clip. */
  into(id: string, box: HTMLElement): () => void;
  /** Every clip rests, and nothing starts that the pointer was about to. */
  stop(): void;
};
type Env = { box: HTMLElement; /** Its width decides if there is room. */ root: HTMLElement; list: HTMLElement; signal: AbortSignal; map: ReadonlyMap<string, Opt>; row(id: string): HTMLElement | null };

export function makeStage({ box, root, list, signal, map, row }: Env): Stage {
  const screen = h("div", { class: "screen" }), text = h("div");
  box.append(screen, text);
  let ids: readonly string[] = [], active = "", playing = "", wide = false, timer = 0, over: Element | null = null; // over: the row the pointer went to last
  let current: Film | null = null;
  const films = new Set<Film>(); // on screen, or on the way there
  const make = (id: string) => { const f = film(id, map.get(id)!.title); films.add(f); f.load(); f.play(); return f; };
  const drop = (f: Film) => { films.delete(f); f.release(); };

  const cancelHover = () => { clearTimeout(timer); over = null; };
  const stop = () => { cancelHover(); for (const f of films) f.stop(); };

  async function paint(id: string): Promise<void> {
    if (id === active) return;
    row(active)?.classList.remove("on");
    active = id;
    row(id)?.classList.add("on");
    const o = map.get(id);
    const show = (f: Film | null) => { const old = current; current = f; screen.hidden = !f; void swap(screen, f?.el ?? null, { from: "fade" }).then(() => { if (old) drop(old); }); };
    if (!o) { playing = ""; show(null); void swap(text, null); return; } // nothing found, or no room: no old picture beside it
    const next = clipOf(o, map);
    if (next !== playing) {
      playing = next;
      const f = next ? make(next) : null;
      await f?.ready; // the old picture stays until the new one is there
      if (playing !== next || signal.aborted) { if (f) drop(f); return; }
      show(f);
    }
    if (active === id) void swap(text, words(o, true), { from: "fade" });
  }
  /** Two columns need the room: the page's width, not the window's, because Roblox's sidebar takes some. */
  const roomy = () => root.clientWidth >= 1000 && innerHeight >= 540;
  const fit = () => { const now = roomy(); if (now !== wide) { wide = now; settle(); } };
  function settle(): void {
    cancelHover();
    root.classList.toggle("staged", wide);
    if (!wide || !ids.length) return void paint("");
    const focused = list.querySelector<HTMLElement>(".row:focus-within")?.dataset["id"] ?? "";
    void paint(ids.includes(focused) ? focused : ids.includes(active) ? active : ids.find((id) => clipOf(map.get(id), map)) ?? ids[0]!);
    row(active)?.classList.add("on"); // the row may be drawn only now
  }
  const follow = (e: Event) => {
    const el = (e.target as Element).closest<HTMLElement>(".row"), id = el?.dataset["id"];
    if (!wide || !el || !id || (e.type === "pointermove" && el === over)) return;
    clearTimeout(timer);
    if (e.type === "focusin") { over = null; void paint(id); return; }
    over = el;
    timer = window.setTimeout(() => void paint(id), 110); // crossing rows on the way somewhere shows nothing
  };
  list.addEventListener("pointermove", follow, { signal });
  list.addEventListener("focusin", follow, { signal });
  list.addEventListener("pointerleave", cancelHover, { signal });
  // once it rests again, the row the pointer is on then. After the keyboard moved the focus, scrolling changes nothing
  addEventListener("scroll", () => {
    if (!over) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => { const el = list.querySelector<HTMLElement>(".row:hover"); over = el; if (el?.dataset["id"]) void paint(el.dataset["id"]); }, 110);
  }, { signal, passive: true, capture: true });
  const ro = new ResizeObserver(fit);
  ro.observe(root);
  addEventListener("resize", fit, { signal });
  signal.addEventListener("abort", () => { ro.disconnect(); cancelHover(); films.forEach(drop); }, { once: true });

  return {
    // measured here too: the observer speaks after the first rows were painted, and they would jump. Width 0: the panel is hidden, keep what we know
    show(next) {
      if (root.clientWidth) wide = roomy();
      if (!wide && next.join() !== ids.join()) stop(); // open under a row that may be gone now
      ids = next;
      settle();
    },
    into(id, spot) {
      const o = map.get(id)!, at = clipOf(o, map), f = at ? make(at) : null;
      spot.replaceChildren(...(f ? [f.el] : []), words(o, false));
      return () => { if (f) drop(f); };
    },
    stop,
  };
}
