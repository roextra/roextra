import { h, type Ctx } from "../../core";
import { number } from "../../core/format";
import { thumb } from "../../core/lookups";
import { read, type Life } from "../../core/net";
import { enter, mount } from "../../ui";
import { chip, emptyState, failed } from "../../ui/flow.shared";
import { itemHref } from "../items/public";
import { isAbort, sorry } from "./api";
import { fixedFeed, pagedFeed, parseStore, probes, storeUrl, tabsOf, type Feed, type Item, type StorePage, type Tab } from "./store";

const ROBLOX_LIST = "ul.item-cards-stackable:not(.rx-store)", AT_ONCE = 48, WORTH_SPLITTING = 12, REMEMBER = "rx.store";
const CSS = `.row{display:flex;flex-wrap:wrap;gap:var(--rx-s2);padding-bottom:var(--rx-s3)}@media(max-width:767px){.row{padding-inline:var(--rx-s3)}}.k-roll{font-variant-numeric:normal}
.parts{--rx-accent:var(--rx-surface-3);--rx-accent-on:var(--rx-text-strong)}.parts .k-ch{background:none;box-shadow:none}`;
const ALL: Tab = { id: "", label: "All", has: () => true, asks: [], subs: [] };

export function storeTabs(ctx: Ctx, community: number): void {
  ctx.style(`.group-store[data-rx-store]>:is(${ROBLOX_LIST},.pager-holder,.spinner,.section-content-off){display:none!important}.group-store[data-rx-store]{min-height:100vh}.rx-store .thumbnail-2d-container{display:block;width:100%;height:100%}`);
  ctx.each(".group-store", (store) => {
    const gone = new AbortController(), life = { signal: AbortSignal.any([ctx.signal, gone.signal]) };
    void ctx.again(async () => { if (!life.signal.aborted) await organize(ctx, life, community, store); });
    return () => gone.abort();
  });
}

const ask = (life: Life, url: string, retry = true): Promise<StorePage> => read(life, url, { parse: parseStore, private: true, maxAge: 300_000, retry });

async function soldElsewhere(life: Life, community: number, items: readonly Item[]): Promise<{ groups: string[]; items: Item[] }> {
  const groups: string[] = [], more: Item[] = [];
  await Promise.all(probes(community, items).map(async (probe) => {
    try {
      const found = probe.found(await ask(life, probe.url, false));
      if (!found.length) return;
      more.push(...found);
    } catch (e) { if (isAbort(e)) throw e; }
    groups.push(probe.id);
  }));
  return { groups, items: more };
}

async function organize(ctx: Ctx, life: Life, community: number, store: HTMLElement): Promise<void> {
  const first = await ask(life, storeUrl(community)), known = [...first.items], whole = !first.next;
  const extra = whole ? { groups: [], items: [] } : await soldElsewhere(life, community, known);
  known.push(...extra.items);
  const robloxList = store.querySelector<HTMLElement>(ROBLOX_LIST), tabs = tabsOf(known, extra.groups);
  if (life.signal.aborted || !robloxList || tabs.length < 2) return;

  const list = h("ul", { class: "hlist item-cards-stackable rx-store", hidden: true }), top = h("div"), foot = h("div", { hidden: true });
  const kinds = h("div", { class: "row", role: "toolbar", "aria-label": "Item types" }), parts = h("div", { class: "row parts", role: "toolbar", "aria-label": "Narrower types", hidden: true }), say = h("p", { class: "sr", role: "status" });
  mount(top, { signal: life.signal, css: CSS }).box.append(kinds, parts, say);
  const below = mount(foot, { signal: life.signal }).box;
  const aboveLoading = store.querySelector(".spinner") ?? robloxList;
  for (const [el, at] of [[top, aboveLoading], [list, robloxList], [foot, robloxList]] as const) { const take = ctx.place(el, { at, where: "before" }); life.signal.addEventListener("abort", () => void take(), { once: true }); }
  life.signal.addEventListener("abort", () => store.removeAttribute("data-rx-store"), { once: true });

  const feeds = new Map<Tab, Feed>();
  const feedOf = (tab: Tab, parent?: Tab): Feed => {
    const complete = whole ? known : parent && feeds.get(parent)?.done ? feeds.get(parent)!.items : null, old = feeds.get(tab);
    if (old) return old;
    const feed = complete ? fixedFeed(complete.filter(tab.has)) : pagedFeed(tab, (asking, kind, cursor) => ask(asking, storeUrl(community, kind, cursor)));
    feeds.set(tab, feed);
    return feed;
  };
  const chips = (row: HTMLElement, all: readonly Tab[], now: string, pick: (tab: Tab) => void) => {
    const made = all.map((tab) => ({ tab, chip: chip({ label: tab.label, pressed: tab.id === now, ...(whole && tab !== ALL ? { count: known.filter(tab.has).length } : {}), onPress: () => { mark(tab.id); pick(tab); } }) }));
    const mark = (id: string) => { for (const m of made) m.chip.set({ pressed: m.tab.id === id }); };
    row.replaceChildren(...made.map((m) => m.chip.el));
  };

  let turn = new AbortController();
  const show = (tab: Tab, parent?: Tab) => {
    turn.abort();
    turn = new AbortController();
    const shown: Life = { signal: AbortSignal.any([life.signal, turn.signal]) }, off = tab === ALL;
    remember(community, tab, parent);
    store.toggleAttribute("data-rx-store", !off);
    list.hidden = foot.hidden = off;
    list.replaceChildren(); below.replaceChildren(); say.textContent = "";
    if (off) return;
    const feed = feedOf(tab, parent);
    let drawn = 0;
    const draw = async (): Promise<void> => {
      below.replaceChildren();
      const waiting = Array.from({ length: 6 }, blankCard);
      if (feed.items.length < drawn + AT_ONCE && !feed.done) list.append(...waiting);
      try { while (feed.items.length < drawn + AT_ONCE && !feed.done) await feed.more(shown); }
      catch (e) { if (!shown.signal.aborted && !isAbort(e)) { for (const w of waiting) w.remove(); below.append(failed(sorry(e, "these items"), e, () => void draw())); } return; }
      if (shown.signal.aborted) return;
      for (const w of waiting) w.remove();
      const next = feed.items.slice(drawn, drawn + AT_ONCE).map((item) => card(shown, item));
      list.append(...next); drawn += next.length;
      if (!drawn) below.append(emptyState({ title: "Nothing here", text: "This community sells no items of this type right now." }));
      say.textContent = `${tab.label}: ${number(drawn)} items shown`;
      if (drawn < feed.items.length || !feed.done) ctx.near(foot, () => { if (!shown.signal.aborted) void draw(); });
    };
    void draw(); void enter(list, { from: "fade" });
  };
  const open = (tab: Tab, part = "") => {
    const split = tab.subs.length > 1 && !(whole && known.filter(tab.has).length <= WORTH_SPLITTING), sub = split ? tab.subs.find((s) => s.id === part) : undefined;
    parts.hidden = !split;
    if (split) chips(parts, [ALL, ...tab.subs], part, (s) => s === ALL ? show(tab) : show(s, tab));
    if (sub) show(sub, tab); else show(tab);
  };
  const before = remembered(community), at = tabs.find((t) => t.id === before[0]);
  chips(kinds, [ALL, ...tabs], at?.id ?? "", (tab) => open(tab));
  if (at) open(at, before[1]);
}

function remember(community: number, tab: Tab, parent?: Tab): void {
  try { sessionStorage.setItem(REMEMBER, [community, ...(parent ? [parent.id, tab.id] : [tab.id])].join(" ")); } catch { return; }
}
function remembered(community: number): string[] {
  const cameBack = (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type === "back_forward";
  try { const [of, ...at] = (cameBack && sessionStorage.getItem(REMEMBER) || "").split(" "); return of === `${community}` ? at : []; } catch { return []; }
}

const cell = (picture: HTMLElement, ...caption: (HTMLElement | null)[]) => [h("div", { class: "item-card-link" }, h("div", { class: "item-card-thumb-container" }, h("span", { class: "item-card-thumb" }, picture))), h("div", { class: "item-card-caption" }, ...caption)];
const blankCard = (): HTMLElement => h("li", { class: "list-item item-card", "aria-hidden": "true" }, h("div", { class: "item-card-container" }, ...cell(h("span", { class: "thumbnail-2d-container" }))));
function card(life: Life, item: Item): HTMLElement {
  const picture = h("span", { class: "thumbnail-2d-container" }), { price } = item;
  void thumb(life, item.type === "Bundle" ? "bundles/thumbnails" : "assets", item.id).then((src) => { if (src) picture.append(h("img", { src, alt: "" })); }, () => {});
  return h("li", { class: "list-item item-card" }, h("a", { class: "item-card-container", href: itemHref(item, item.name) }, ...cell(picture,
    h("div", { class: "item-card-name-link" }, h("div", { class: "item-card-name", title: item.name }, item.name)),
    price === null ? null : h("div", { class: "text-overflow item-card-price" }, price ? h("span", { class: "icon-robux-16x16" }) : null, " ", h("span", { class: "text-robux" }, price ? number(price) : "Free")))));
}
