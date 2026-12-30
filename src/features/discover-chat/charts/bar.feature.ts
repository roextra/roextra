// The tools of Charts, in Roblox's own row of filters. Only the buttons: what they open arrives when the pointer or the focus reaches the row.
// When the filter row has room, all enabled controls sit inline; at narrow widths (or with long localized country names), they collapse into one Tools button.
import { h, type Feature, type Start } from "../../../core";
import { button, mount } from "../../../ui";
import type { Floating } from "../../../ui/api";
import { openPopover, select } from "../../../ui/float.shared";
import { iDice, iFilter } from "../../../ui/icons";
import { lists, LISTS, tools, TOOLS } from "../lists/doors.shared";
import { countLists } from "../lists/store.shared";
import { LIST, UNIT } from "./gamecard.shared";
import { availableRowWidth, pickBarMode, type BarMode, type Dir, type Sort } from "./rules";
import { getView, hiddenCount, onView, setView, status } from "./view.shared";

const PILLS = ".filter-items-container";
const ROW = "flex:1 1 auto;min-width:0;min-height:32px";
const ROW_COMPACT = "flex:0 0 auto;min-width:0;min-height:32px";
const CSS = `.bar{display:flex;flex-wrap:wrap;align-items:center;gap:var(--rx-s2);min-height:32px}
.bar>[role=status]{margin-left:var(--rx-s1)}.bar>i{flex:1}
.compact{flex-wrap:nowrap}.compact .cnt{display:none}
.compact.tight .k-btn{padding:0 8px;gap:4px}.compact.tight .k-tx{display:none}
.compact.tight .cnt:not([hidden]){display:inline;font-size:12px;font-weight:700;font-variant-numeric:tabular-nums}
.menu{display:grid;gap:var(--rx-s2);min-width:220px}.menu .k-btn{justify-content:flex-start}.menu .k-se{width:100%}
.menu>[role=status]:empty{display:none}`;

export const feature: Feature = {
  on: { any: ["discover.playlists", "discover.chartTools", "discover.hide"] }, pages: ["charts"], when: { near: UNIT }, // the cards first; the slot keeps the place
  slot: { at: PILLS, where: "last", height: 32 },
};

const SORTS = [["default-desc", "Roblox order"], ["players-desc", "Most players"], ["players-asc", "Fewest players"], ["rating-desc", "Highest rating"], ["rating-asc", "Lowest rating"], ["name-asc", "Name: A to Z"], ["name-desc", "Name: Z to A"]] as const;
type By = (typeof SORTS)[number][0];

export const start: Start = async (ctx) => {
  const host = ctx.slot?.isConnected ? ctx.slot : h("div");
  if (host === ctx.slot) host.style.cssText = ROW;
  else { // no filters on this page, or not yet
    const title = document.querySelector(".games-list-header"), list = document.querySelector(LIST);
    ctx.place(host, list ? { at: LIST, where: "before" } : title ? { at: ".games-list-header" } : { at: () => document.querySelector(UNIT)?.closest("#content,main") ?? null, where: "first" });
    host.style.cssText = `padding:8px ${list ? 12 : 0}px 8px 10px`; // the grid of a full list has 12 px at its sides
  }
  host.setAttribute(LISTS, ""); host.setAttribute(TOOLS, ""); // reaching for the row loads both parts
  const root = mount(host, { signal: ctx.signal, css: CSS });
  const note = h("span", { class: "muted small", role: "status" });
  let said = "", listCount = 0, filterCount = 0, mode: BarMode = "wide", wideNeed = 0, inFilters = false;
  const say = (target: HTMLElement) => (e: Error) => { target.textContent = e.message; };
  /** Shows that the press counted while the part it needs still loads. */
  const wait = <T>(b: ReturnType<typeof button>, part: Promise<T>, use: (t: T) => void, target = note) => {
    b.set({ busy: true }); target.textContent = said;
    void part.finally(() => b.set({ busy: false })).then(use, say(target));
  };
  const sort = select<By>({ label: "Sort", hideLabel: true, size: "s", value: "default-desc", choices: SORTS.map(([value, label]) => ({ value, label })), onChange: (v) => { const [by, dir] = v.split("-") as [Sort, Dir]; setView({ sort: by, dir }); } });
  const filter = button({ label: "Filter", icon: iFilter, size: "s", onPress: () => wait(filter, tools.get(), (t) => t.filter(filter.el)) });
  const saved = button({ label: "Playlists", size: "s", onPress: () => wait(saved, lists.get(), (l) => l.playlists()) });
  const hide = button({ label: "Hidden", size: "s", onPress: () => wait(hide, lists.get(), (l) => l.hidden(hide.el)) });
  const slot = h("slot");
  const wideBar = h("div", { class: "bar wide", role: "toolbar", "aria-label": "RoExtra tools for these games" }, filter.el, sort.el, slot, note, h("i"), saved.el, hide.el);

  let roulStop = new AbortController();
  ctx.watch(["discover.roulette"], () => { if (!ctx.get("discover.roulette")) { roulStop.abort(); roulStop = new AbortController(); } });
  const roulCtx = () => ({ ...ctx, signal: AbortSignal.any([ctx.signal, roulStop.signal]) });

  let compactPop: Floating | null = null, compactSync: (() => void) | null = null;
  const badge = h("span", { class: "cnt", "aria-hidden": "true", hidden: true });
  const toolsBtn = button({ label: "Tools", icon: iFilter, size: "s", onPress: () => openCompact() });
  toolsBtn.el.setAttribute("aria-haspopup", "dialog");
  toolsBtn.el.setAttribute("aria-expanded", "false");
  toolsBtn.el.append(badge);
  const compactBar = h("div", { class: "bar compact", hidden: true }, toolsBtn.el);

  function openCompact(): void {
    if (compactPop) { compactPop.close(); return; }
    const cNote = h("span", { class: "muted small", role: "status" });
    const cFilter = button({ label: "Filter", icon: iFilter, size: "s", wide: true, onPress: () => wait(cFilter, tools.get(), (t) => t.filter(cFilter.el), cNote) });
    const cSort = select<By>({ label: "Sort", size: "s", value: `${getView().sort}-${getView().dir}` as By, choices: SORTS.map(([value, label]) => ({ value, label })), onChange: (v) => { const [by, dir] = v.split("-") as [Sort, Dir]; setView({ sort: by, dir }); } });
    const cRoul = button({ label: "Roulette", icon: iDice, size: "s", wide: true, onPress: async () => {
      cRoul.set({ busy: true });
      try {
        const { openRoulette } = await import("../../servers/public");
        if (ctx.signal.aborted || !ctx.get("discover.roulette")) return;
        compactPop?.close(); // return focus to toolsBtn before opening modal so Escape returns there
        await openRoulette(roulCtx(), toolsBtn.el);
      } catch (e) {
        cNote.textContent = e instanceof Error ? e.message : "Couldn't open Roulette.";
      } finally { cRoul.set({ busy: false }); }
    } });
    cRoul.el.setAttribute("aria-haspopup", "dialog");
    const cSaved = button({ label: "Playlists", size: "s", wide: true, onPress: () => wait(cSaved, lists.get(), (l) => { compactPop?.close(); l.playlists(); }, cNote) });
    const cHide = button({ label: "Hidden", size: "s", wide: true, onPress: () => wait(cHide, lists.get(), (l) => l.hidden(cHide.el), cNote) });
    const sync = () => {
      const chart = ctx.get("discover.chartTools"), play = ctx.get("discover.playlists"), hides = ctx.get("discover.hide"), roul = ctx.get("discover.roulette");
      const { sort: by, dir } = getView(), n = hiddenCount();
      cFilter.el.hidden = cSort.el.hidden = !chart;
      cRoul.el.hidden = !roul;
      cSaved.el.hidden = !play;
      cHide.el.hidden = !hides;
      cFilter.set({ label: filterCount ? `Filter (${filterCount})` : "Filter", pressed: filterCount ? true : null });
      cSort.set({ value: `${by}-${dir}` as By });
      cSaved.set({ label: listCount ? `Playlists (${listCount})` : "Playlists" });
      cHide.set({ label: n ? `Hidden (${n})` : "Hidden" });
      cNote.textContent = said;
    };
    compactSync = sync;
    sync();
    const pop = openPopover(toolsBtn.el, {
      label: "RoExtra tools for these games",
      body: h("div", { class: "menu" }, cFilter.el, cSort.el, cRoul.el, cSaved.el, cHide.el, cNote),
      signal: ctx.signal,
    });
    compactPop = pop;
    void pop.closed.then(() => { if (compactPop === pop) { compactPop = null; compactSync = null; } });
  }

  const hasRoulette = () => ctx.get("discover.roulette") || slot.assignedElements().length > 0;
  const visibleControls = (): number => (ctx.get("discover.chartTools") ? 2 : 0) + (hasRoulette() ? 1 : 0) + (ctx.get("discover.playlists") ? 1 : 0) + (ctx.get("discover.hide") ? 1 : 0);
  const estimateWideNeed = (): number => {
    const widths = [
      ...(ctx.get("discover.chartTools") ? [84, 144] : []),
      ...(hasRoulette() ? [104] : []),
      ...(ctx.get("discover.playlists") ? [106] : []),
      ...(ctx.get("discover.hide") ? [88] : []),
    ];
    return widths.reduce((a, b) => a + b, 0) + Math.max(0, widths.length - 1) * 8 + 8;
  };
  const measureWide = (): number => {
    if (mode !== "wide") return wideNeed || estimateWideNeed();
    const els: Element[] = [filter.el, sort.el, ...slot.assignedElements(), saved.el, hide.el].filter((el) => !(el as HTMLElement).hidden && el.getBoundingClientRect().width > 0);
    if (!els.length) return wideNeed || estimateWideNeed();
    return (wideNeed = Math.max(els.reduce((a, el) => a + el.getBoundingClientRect().width, 0) + Math.max(0, els.length - 1) * 8 + 8, 120));
  };
  const applyMode = (next: BarMode) => {
    if (next === mode) return;
    mode = next;
    const isCompact = mode !== "wide";
    wideBar.hidden = isCompact;
    compactBar.hidden = !isCompact;
    compactBar.classList.toggle("tight", mode === "tight");
    if (inFilters) host.style.cssText = isCompact ? ROW_COMPACT : ROW;
    if (!isCompact) compactPop?.close();
  };
  const measure = () => {
    if (ctx.signal.aborted || !host.isConnected) return;
    const parent = host.parentElement;
    if (!parent) return;
    inFilters = parent.matches(PILLS);
    const cs = getComputedStyle(parent);
    const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const gap = parseFloat(cs.columnGap) || parseFloat(cs.gap) || 8;
    const rowW = Math.max(0, (parent.clientWidth || parent.getBoundingClientRect().width) - padX);
    const sibs = inFilters
      ? [...parent.children].filter((el) => el !== host).map((el) => { const r = el.getBoundingClientRect(); return { top: r.top, width: r.width }; })
      : [];
    const avail = availableRowWidth(rowW, gap, sibs);
    applyMode(pickBarMode(avail, measureWide(), filterCount ? 104 : 86, visibleControls(), mode));
  };

  let watchedParent: Element | null = null;
  const ro = new ResizeObserver(measure);
  const mo = new MutationObserver(() => { syncObservers(); measure(); });
  const syncObservers = () => {
    const p = host.parentElement;
    ro.disconnect();
    if (p !== watchedParent) {
      mo.disconnect();
      watchedParent = p;
      if (p) mo.observe(p, { childList: true });
    }
    if (p) {
      ro.observe(p);
      if (p.matches(PILLS)) for (const el of p.children) if (el !== host) ro.observe(el);
    }
    ro.observe(host);
  };
  ctx.undo(() => { ro.disconnect(); mo.disconnect(); compactPop?.close(); });

  const draw = () => {
    const { sort: by, dir, filter: f } = getView(), set = [f.q.trim(), f.minPlayers, f.minRating].filter(Boolean).length, n = hiddenCount(), s = status();
    filterCount = set;
    sort.set({ value: `${by}-${dir}` as By }); filter.set({ label: set ? `Filter (${set})` : "Filter", pressed: set ? true : null });
    hide.set({ label: n ? `Hidden (${n})` : "Hidden" });
    const toolsLabel = set ? `Tools (${set})` : "Tools";
    toolsBtn.set({ label: toolsLabel, pressed: set ? true : null });
    toolsBtn.el.setAttribute("aria-label", toolsLabel);
    badge.textContent = set ? String(set) : "";
    badge.hidden = !set;
    if (said !== s) note.textContent = said = s; // only what is new: "Couldn't load your lists" stays when the next card comes
    compactSync?.();
    measure();
  };
  let counted = false;
  /** One of the three going on or off does not restart this row: its buttons come and go. */
  const which = () => {
    const chart = ctx.get("discover.chartTools"), play = ctx.get("discover.playlists"), hides = ctx.get("discover.hide");
    if (!chart && !play && !hides) return; // the whole row is on its way out
    sort.el.hidden = filter.el.hidden = !chart; saved.el.hidden = !play; hide.el.hidden = !hides;
    wideNeed = 0;
    compactSync?.();
    measure();
    if (!play || counted) return;
    counted = true;
    void countLists((n) => {
      listCount = n;
      saved.set({ label: n ? `Playlists (${n})` : "Playlists" });
      compactSync?.();
      wideNeed = 0;
      measure();
    }).then((stop) => ctx.undo(stop), () => { counted = false; }); // no number is fine
  };
  // the slot: Discovery Roulette (servers/charts) puts its button inside [data-rx-tools]
  root.box.append(wideBar, compactBar);
  slot.addEventListener("slotchange", () => { wideNeed = 0; compactSync?.(); measure(); }, { signal: ctx.signal });
  ctx.each(PILLS, (row) => { if (host.parentElement !== row) { inFilters = true; host.style.cssText = mode === "wide" ? ROW : ROW_COMPACT; row.append(host); syncObservers(); measure(); } });
  ctx.undo(onView(draw)); draw(); // the view outlives a restart of this row
  which(); ctx.watch(["discover.chartTools", "discover.playlists", "discover.hide", "discover.roulette"], which);
  syncObservers(); measure();
};
