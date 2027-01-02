import { iBolt, iPlay, iWarn } from "../../../ui/icons";
import type { Opt } from "../model";
import { compare } from "./compare";
import { iStop } from "./icons";
import { badge, button, disclosure, h, isStill, real, swap } from "./kit";
import { clip, loadMore } from "./parts";

const TIMES = 3;
export type Show = {
  readonly el: HTMLElement;
  load(): void;
  play(explicit?: boolean): void;
  stop(): void;
  release(): void;
  readonly playing: boolean;
  readonly pinned: boolean;
  readonly ready: Promise<void>;
};

export const showOf = (o: Opt, onPlay?: () => void): Show => (o.clip === "compare" ? compare : film)(o.id, o.title, onPlay);

export function film(id: string, title: string, onPlay?: () => void): Show {
  const v = h("video", { playsinline: true, preload: "auto", tabindex: -1, "aria-hidden": "true" });
  v.muted = true;
  let left = 0, pinned = false;
  const last = () => { if (!v.ended && Number.isFinite(v.duration)) v.currentTime = Math.max(0, v.duration - 0.05); };
  const mark = () => {
    btn.set({ label: left ? "Stop" : "Play", icon: left ? iStop : iPlay, pressed: left > 0 });
    btn.el.setAttribute("aria-label", `${left ? "Stop" : "Play"} the clip of ${title}`);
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
  const btn = button({ label: "Play", icon: iPlay, kind: "quiet", pressed: false, onPress: toggle });
  const el = h("div", { class: "show" }, h("div", { class: "film", onclick: (e: Event) => { if (real(e)) toggle(); } }, v), h("div", { class: "sides" }, btn.el));
  mark();
  const ready = new Promise<void>((go) => { v.addEventListener("loadeddata", () => go(), { once: true }); v.addEventListener("error", () => { el.hidden = true; stop(); go(); }); setTimeout(go, 600); });
  return { el, load, play, stop, release, ready, get playing() { return left > 0; }, get pinned() { return pinned; } };
}

export function clipOf(o: Opt | undefined, map: ReadonlyMap<string, Opt>): string {
  for (let x = o, n = 0; x && n < 8; x = x.parent ? map.get(x.parent) : undefined, n++) if (x.clip) return x.id;
  return "";
}

let details = false;
function words(o: Opt, titled: boolean): HTMLElement {
  const small = h("p", { class: "muted" }), more = disclosure({ label: "Details", open: details, body: small, onToggle: (on) => { details = on; } });
  more.el.hidden = true;
  loadMore().then((m) => { small.textContent = m[o.id]?.more ?? ""; more.el.hidden = !small.textContent; }, () => {});
  const notes = [o.does ? badge(o.does, { tone: "warn", icon: iWarn }) : null, o.risk === "launches" ? badge("Can launch Roblox", { tone: "warn", icon: iWarn }) : null, o.risk === "background" ? badge("Works in the background", { icon: iBolt }) : null].filter((x) => !!x);
  return h("div", { class: "words" }, titled ? h("h2", null, o.title) : null, h("p", { class: "lead" }, o.short), notes.length ? h("div", { class: "notes" }, notes) : null, more.el);
}

export type Stage = {
  show(ids: readonly string[]): void;
  into(id: string, box: HTMLElement): () => void;
  stop(): void;
};
type Env = { box: HTMLElement; root: HTMLElement; list: HTMLElement; signal: AbortSignal; map: ReadonlyMap<string, Opt>; row(id: string): HTMLElement | null };

export function makeStage({ box, root, list, signal, map, row }: Env): Stage {
  const screen = h("div", { class: "screen" }), text = h("div");
  box.append(screen, text);
  let ids: readonly string[] = [], active = "", shown = "", wide = false, timer = 0, over: Element | null = null;
  let current: Show | null = null;
  const shows = new Set<Show>();
  const make = (id: string) => { const s = showOf(map.get(id)!); shows.add(s); s.load(); return s; };
  const drop = (s: Show) => { shows.delete(s); s.release(); };

  const cancelHover = () => { clearTimeout(timer); over = null; };
  const stop = () => { cancelHover(); for (const s of shows) s.stop(); };
  const put = (next: Show | null) => {
    const old = current;
    current = next; screen.hidden = !next;
    void swap(screen, next?.el ?? null, { from: "fade" }).then(() => { if (old) drop(old); });
    next?.play();
  };

  async function paint(id: string): Promise<void> {
    if (id === active) return;
    row(active)?.classList.remove("on");
    active = id;
    row(id)?.classList.add("on");
    const o = map.get(id);
    if (!o) { shown = ""; put(null); void swap(text, null); return; }
    const next = clipOf(o, map);
    if (next !== shown) {
      shown = next;
      const s = next ? make(next) : null;
      await s?.ready;
      if (shown !== next || signal.aborted) { if (s) drop(s); return; }
      put(s);
    }
    if (active === id) void swap(text, words(o, true), { from: "fade" });
  }
  const roomy = () => root.clientWidth >= 1000 && innerHeight >= 540;
  const fit = () => { const now = roomy(); if (now !== wide) { wide = now; settle(); } };
  function settle(): void {
    cancelHover();
    root.classList.toggle("staged", wide);
    if (!wide || !ids.length) return void paint("");
    const focused = list.querySelector<HTMLElement>(".row:focus-within")?.dataset["id"] ?? "";
    void paint(ids.includes(focused) ? focused : ids.includes(active) ? active : ids.find((id) => clipOf(map.get(id), map)) ?? ids[0]!);
    row(active)?.classList.add("on");
  }
  const follow = (e: Event) => {
    const el = (e.target as Element).closest<HTMLElement>(".row"), id = el?.dataset["id"];
    if (!wide || !el || !id || (e.type === "pointermove" && el === over)) return;
    clearTimeout(timer);
    if (e.type === "focusin") { over = null; void paint(id); return; }
    over = el;
    timer = window.setTimeout(() => void paint(id), 110);
  };
  list.addEventListener("pointermove", follow, { signal });
  list.addEventListener("focusin", follow, { signal });
  list.addEventListener("pointerleave", cancelHover, { signal });
  addEventListener("scroll", () => {
    if (!over) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => { const el = list.querySelector<HTMLElement>(".row:hover"); over = el; if (el?.dataset["id"]) void paint(el.dataset["id"]); }, 110);
  }, { signal, passive: true, capture: true });
  const ro = new ResizeObserver(fit);
  ro.observe(root);
  addEventListener("resize", fit, { signal });
  signal.addEventListener("abort", () => { ro.disconnect(); cancelHover(); shows.forEach(drop); }, { once: true });

  return {
    show(next) {
      if (root.clientWidth) wide = roomy();
      if (!wide && next.join() !== ids.join()) stop();
      ids = next;
      settle();
    },
    into(id, spot) {
      const o = map.get(id)!, at = clipOf(o, map), s = at ? make(at) : null;
      spot.replaceChildren(...(s ? [s.el] : []), words(o, false));
      s?.play();
      return () => { if (s) drop(s); };
    },
    stop,
  };
}
