import { iGear, iHistory } from "../../../ui/icons";
import { SECTIONS } from "../sections";
import { button, h, rollingNumber } from "./kit";
import { iSpark, SECTION_ICON } from "./icons";
import type { Card } from "./cards";

export function makeNav(cards: readonly Card[], go: (key: string) => void, signal: AbortSignal) {
  const count = rollingNumber(0), links = new Map<string, HTMLElement>();
  count.el.classList.add("ct");
  const nav = h("nav", { id: "nav", "aria-label": "Settings" }), groups = h("nav", { id: "groups", "aria-label": "In this section", hidden: true });
  const link = (key: string, icon: string, label: string, extra?: HTMLElement) => {
    const b = button({ label, icon, kind: "quiet", wide: true, onPress: () => go(key) }).el;
    b.id = `nav-${key}`;
    if (extra) b.append(extra);
    links.set(key, b); nav.append(b);
  };
  link("start", iSpark, "Highlights");
  link("changed", iHistory, "Your changes", count.el);
  for (const s of SECTIONS) link(s.key, SECTION_ICON[s.icon], s.title);
  link("manage", iGear, "Presets & backup");

  const groupLinks = new Map(cards.map((c) => [c.key, button({ label: c.group.title, kind: "quiet", size: "s", onPress: () => { go(c.key); pin(c); } }).el]));
  const near = new Set<Element>();
  let pinned: Card | null = null, at = "";
  const here = (key: string) => { if (key === at) return; groupLinks.get(at)?.removeAttribute("aria-current"); at = key; groupLinks.get(key)?.setAttribute("aria-current", "location"); };
  const look = () => here((pinned ?? cards.find((c) => near.has(c.el)))?.key ?? "");
  const io = new IntersectionObserver((list) => { for (const e of list) if (e.isIntersecting) near.add(e.target); else near.delete(e.target); look(); }, { rootMargin: "-14% 0px -66% 0px" });
  for (const c of cards) io.observe(c.el);
  function pin(c: Card): void { pinned = c; look(); }
  for (const type of ["wheel", "touchmove", "keydown", "pointerdown"]) addEventListener(type, () => { pinned = null; }, { signal, passive: true, capture: true });
  signal.addEventListener("abort", () => io.disconnect(), { once: true });

  return {
    el: nav, groups, count,
    mark(key: string | null): void {
      const inside = cards.filter((c) => c.section.key === key);
      groups.hidden = !inside.length;
      groups.replaceChildren(...inside.map((c) => groupLinks.get(c.key)!));
      for (const [k, b] of links) if (k === key) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    },
    open: (on: boolean) => { const was = nav.classList.contains("open"); nav.classList.toggle("open", on); return was; },
  };
}
