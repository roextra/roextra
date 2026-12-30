// Where the page starts: the best of RoExtra, each with its clip, one sentence and its switch. A clip loads when it comes near the screen and plays while you point at it.
import type { Opt, Values } from "../model";
import { HIGHLIGHTS } from "../sections";
import { h, isStill } from "./kit";
import { control, type RowEnv } from "./row";
import { film, type Film } from "./stage";

const HOVER_MS = 140;
export type Gallery = { sync(): void; stop(): void };

export function makeGallery(
  box: HTMLElement,
  map: ReadonlyMap<string, Opt>,
  env: Pick<RowEnv, "set" | "done" | "inRoblox"> & { values(): Values; jump(id: string): void; signal: AbortSignal },
): Gallery {
  const films: Film[] = [];
  const io = new IntersectionObserver((seen) => { for (const e of seen) { const f = films.find((x) => x.el === e.target); if (e.isIntersecting) f?.load(); else f?.release(); } }, { rootMargin: "300px" });
  let hoverTimer = 0;
  let hovered: Film | null = null;

  const cancelHover = () => { clearTimeout(hoverTimer); hoverTimer = 0; hovered = null; };
  const stopAll = (except?: Film) => {
    cancelHover();
    for (const f of films) if (f !== except) f.stop();
  };

  const all = HIGHLIGHTS.flatMap((id) => {
    const o = map.get(id);
    if (!o) return [];
    const c = control(o, env);
    const go = () => { stopAll(); env.jump(id); };
    const f = o.clip ? film(id, o.title, () => stopAll(f!)) : null;
    if (f) { films.push(f); io.observe(f.el); }
    const el = h("article", { class: "hl", "data-id": id }, f?.el, h("div", { class: "hl-top" }, h("h2", null, h("button", { type: "button", onclick: go }, o.title)), c.el), h("p", null, o.short));
    if (f) {
      f.el.addEventListener("pointerdown", cancelHover, { signal: env.signal, capture: true });
      f.el.addEventListener("click", cancelHover, { signal: env.signal, capture: true });
      el.addEventListener("pointerenter", () => {
        cancelHover();
        if (isStill() || box.hidden || env.signal.aborted || f.playing) return;
        hovered = f;
        hoverTimer = window.setTimeout(() => {
          hoverTimer = 0;
          if (hovered === f && !isStill() && !box.hidden && !env.signal.aborted && f.el.isConnected) f.play(false);
        }, HOVER_MS);
      }, { signal: env.signal });
      el.addEventListener("pointerleave", () => {
        if (hovered === f) cancelHover();
        if (!f.pinned) f.stop();
      }, { signal: env.signal });
    }
    return [{ id, el, draw: () => c.draw(env.values()[id] ?? o.default) }];
  });

  box.addEventListener("wheel", cancelHover, { signal: env.signal, passive: true });
  addEventListener("scroll", cancelHover, { signal: env.signal, passive: true, capture: true });
  env.signal.addEventListener("abort", () => { cancelHover(); io.disconnect(); for (const f of films) f.release(); }, { once: true });

  const sync = () => { for (const x of all) x.draw(); };
  box.replaceChildren(...all.map((x) => x.el));
  sync();
  return { sync, stop: () => stopAll() };
}
