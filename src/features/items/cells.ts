import { h, type Child, type Ctx, type SettingId } from "../../core";
import { dateTime, many, robux } from "../../core/format";
import { person } from "../../core/lookups";
import { button, icon, mask, type IconPath } from "../../ui";
import { collapse, reorder, rollingNumber, swap } from "../../ui/flow.shared";
import { textField } from "../../ui/forms.shared";
import { iChart, iCheck, iClock, iLayers, iPeople, iPlay } from "../../ui/icons";
import { statusOf, type Ask } from "./ask";
import { shopOnly } from "./attributes";
import { fact, factWaiting, iTag } from "./bits";
import { bundleIds } from "./bundleIds";
import { bundlesOf, resaleOf } from "./data";
import { cachedFriends, friendsHeadline, friendsNote, friendsOwn, ownerNames, type FriendOwners } from "./friends";
import { datedAs, since } from "./friendsSince";
import { HALF, ownedSince } from "./owned";
import { marketShows } from "./page.shared";
import { afterFee, currentPrice, floorStatus, gameHref, isLimitedItem, itemHref, ownedPrice, parseFloor, parseGames, parsePrice, priceFloorQuery, rapAfter, resalePrice, resaleShare, saleTimer, soldInUniverses, type ItemDetails, type ItemRef } from "./parse.shared";

export const CELLS = ["items.fee", "items.priceFloor", "items.saleTimer", "items.ownedPrice", "items.rapAfter", "items.friendsOwn", "items.friendsOwnSince", "items.soldIn", "items.owned", "items.bundles", "items.bundleIds"] as const satisfies readonly SettingId[];
export const SELL_CSS = `
.facts>*,.more>*{min-width:0}.more{display:grid}.more>:is(.sell,.split){padding:12px 0}
.sell{display:grid;grid-template-columns:22px minmax(0,1fr);gap:4px 14px}.sell>.k-ic{color:var(--rx-text-muted)}.sell>.k-fd{max-width:160px}.sell>p{grid-column:2;min-height:32px;display:flex;flex-wrap:wrap;align-items:center;gap:0 8px}.sell b{color:var(--rx-text-strong)}`;
export type Need = { ctx: Ctx; ask: Ask; item: ItemRef; d: ItemDetails; me: number | null; signal: AbortSignal };
const KEPT = 600_000;

const placesOf = (ask: Ask, cid: string): Promise<number[]> => ask("https://apis.roblox.com/marketplace-items/v1/items/details", { body: { itemIds: [cid] }, maxAge: KEPT, parse: (x) => {
  const list = Array.isArray(x) ? x : (x as { data?: unknown } | null)?.data;
  if (!Array.isArray(list)) throw new Error("not a list of items");
  return soldInUniverses(list[0] as Pick<ItemDetails, "saleLocation"> | undefined);
} });
async function gamesOf(ask: Ask, d: ItemDetails) {
  if (shopOnly(d)) return [];
  let ids = soldInUniverses(d);
  if (!ids.length && d.collectibleItemId) ids = await placesOf(ask, d.collectibleItemId);
  return ids.length ? ask(`https://games.roblox.com/v1/games?universeIds=${ids.join(",")}`, { parse: (x) => parseGames(x, ids), maxAge: KEPT }) : [];
}
const links = (path: IconPath, title: string, all: HTMLElement[]): HTMLElement => fact(path, title, null, h("div", { class: "links" }, all));
const link = (label: string, href: string, title = label): HTMLElement => { const b = button({ label, href, size: "s" }).el; b.title = title; return b; };

export function cells({ ctx, ask, item, d, me, signal }: Need, onEmpty: () => void): Child {
  const bundle = item.type === "Bundle", resale = resalePrice(d), own = me && ctx.get("items.ownedPrice") ? ownedPrice(d) : null;
  const grid = h("div", { class: "facts" }), all = h("div", { class: "more" }, grid), parts = new Set<HTMLElement>();
  const left = () => { grid.hidden = ![...parts].some((el) => el.parentElement === grid); if (!parts.size) onEmpty(); };
  const place = (first: Child): HTMLElement => { const el = h("div", null, first); grid.append(el); parts.add(el); return el; };
  const gone = (el: HTMLElement) => { parts.delete(el); void reorder(grid, () => el.remove()); left(); };
  const late = async <T>(load: () => Promise<T | null>, draw: (v: T | null) => void, lost: (again: () => void) => void): Promise<void> => {
    let done = false;
    await ctx.again(async () => {
      if (done || signal.aborted) return;
      const v = await load().catch((e: unknown) => { const s = statusOf(e); if (signal.aborted || (s >= 400 && s < 500 && s !== 429)) return null; throw e; });
      if (done || signal.aborted) return;
      done = true; draw(v);
    });
    if (!done && !signal.aborted) lost(() => { done = true; void late(load, draw, lost); });
  };
  const lateFact = <T>(path: IconPath, label: string, load: () => Promise<T | null>, draw: (v: T) => HTMLElement) => {
    const el = place(factWaiting(path, label));
    void late(load, (v) => { if (v === null) gone(el); else void swap(el, draw(v)); }, (again) => {
      void swap(el, fact(path, label, button({ label: "Try again", size: "s", onPress: () => { void swap(el, factWaiting(path, label)); again(); } }).el, "Couldn't load this."));
    });
  };
  const lateList = <T>(load: () => Promise<readonly T[]>, draw: (v: readonly T[]) => HTMLElement) => {
    const el = h("div", { hidden: true });
    all.append(el); parts.add(el);
    const close = () => { parts.delete(el); left(); };
    void late(load, (v) => { if (!v?.length) { close(); return; } if (!parts.size) return; parts.add(el); el.append(draw(v)); void collapse(el, true); }, close);
  };
  let shown: { readonly low: number | null; readonly rap: number | null } = { low: null, rap: null };
  const follows: (() => void)[] = [], follow = (run: () => void) => { follows.push(run); run(); };
  const lowSaid = () => resale !== null && (own === resale || shown.low === resale);

  const query = me && ctx.get("items.priceFloor") ? priceFloorQuery(d, bundle) : null;
  if (query) lateFact(iTag, "Price floor", () => ask(`https://itemconfiguration.roblox.com/v1/items/price-floor?${query}`, { parse: parseFloor, private: true, maxAge: KEPT }), (floor) => {
    const price = currentPrice(d), s = price === null ? null : floorStatus(price, floor);
    return fact(iTag, "Price floor", robux(floor), !s ? "The lowest price Roblox lets creators set" : s.status === "at" ? h("span", { class: "pos" }, "This costs exactly that") : `${robux(s.diff)} ${s.status} the floor`, "Roblox's lowest price for this kind of item");
  });
  const timer = ctx.get("items.saleTimer") ? saleTimer(d) : null;
  if (timer) {
    const time = h("span", null, timer.text);
    place(fact(iClock, "Leaves sale in", time, dateTime(timer.at), "Roblox does not show the end of a limited-time sale. This is its exact time."));
    const stop = ctx.every(30_000, () => { const now = saleTimer(d)?.text; time.textContent = now ?? "now"; if (!now) stop(); });
    signal.addEventListener("abort", stop, { once: true });
  }
  if (own !== null) place(fact(iTag, "Price (you own this)", own ? robux(own) : "Free", own === resale ? "Lowest resale" : null));
  if (ctx.get("items.rapAfter") && !bundle && resale && isLimitedItem(d)) lateFact(iChart, "Estimated RAP if you buy", async () => { const { rap } = await resaleOf(ask, item.id, d), then = rap && rapAfter(rap, resale); return rap && then ? { rap, then } : null; }, ({ rap, then }) => {
    const note = h("span");
    follow(() => { note.textContent = `at the lowest resale${lowSaid() ? "" : `, ${robux(resale)}`}.${shown.rap === rap ? "" : ` RAP now ${robux(rap)}.`}`; });
    return fact(iChart, "Estimated RAP if you buy", robux(then), note, "An estimate: it assumes RAP moves a tenth of the way to each sale price. Roblox does not publish how RAP moves.");
  });
  if (me && ctx.get("items.friendsOwn")) {
    const label = "Friends who own it", nameOf = async (id: number) => (await person(ctx, id))?.displayName ?? null, dated = ctx.get("items.friendsOwnSince") ? datedAs(item, d) : null;
    const answer = (f: FriendOwners): HTMLElement => {
      const secret = (...text: string[]) => mask(h("span", null, text.filter(Boolean).join(" ")), "friends"), el = fact(iPeople, label, secret(friendsHeadline(f)), secret(ownerNames(f), friendsNote(f)));
      if (dated && f.owners.length) el.append(since(ask, signal, f.owners, dated, nameOf));
      return el;
    };
    const kept = cachedFriends(me, item), said = h("span"), b = button({ label: "Check", size: "s", onPress: async () => {
      b.set({ busy: true }); said.textContent = "";
      try { const f = await friendsOwn(ask, me, item, signal, nameOf); if (!signal.aborted) void swap(el, answer(f)); }
      catch { if (!signal.aborted) { b.set({ busy: false, label: "Try again" }); said.textContent = "Roblox did not answer."; } }
    } });
    b.el.title = "Asks Roblox about up to 100 of your friends, a few at a time";
    const el = place(kept ? answer(kept) : fact(iPeople, label, b.el, said));
  }
  if (me && d.owned && ctx.get("items.owned")) {
    const label = "You own this", asks = (word: string) => {
      const said = h("span"), b = button({ label: word, size: "s", onPress: async () => {
        b.set({ busy: true }); said.textContent = "";
        try { const text = await ownedSince(ask, item, d); if (!signal.aborted) void swap(el, answer(text)); }
        catch (e) { if (!signal.aborted) { b.set({ busy: false, label: "Try again" }); said.textContent = [401, 403].includes(statusOf(e)) ? "Roblox would not share your inventory here." : "Couldn't look this up right now."; } }
      } });
      return [b.el, said] as const;
    };
    const secret = (text: string) => mask(h("span", null, text), "roxtra");
    const answer = (text: string): HTMLElement => {
      const [, when, ago, rest] = /^(Owned since .+?) \(([^()]*)\)\. (.*)$/.exec(text) ?? [];
      return when ? fact(iCheck, label, secret(when), [secret(`${ago}. ${rest}`), rest?.startsWith(HALF) && [" ", ...asks("Try again")]]) : fact(iCheck, label, null, secret(text));
    };
    const el = place(fact(iCheck, label, ...asks("When did I get it?")));
  }

  if (ctx.get("items.fee") && (resale || isLimitedItem(d))) {
    const low = h("span", { class: "muted" }), sum = h("b", { class: "num" }), fee = h("span", { class: "muted" }), roll = rollingNumber(0, robux), share = resaleShare(d), after = `after the ${100 - share}% fee`;
    const draw = (typed: string) => {
      const price = typed.trim() ? parsePrice(typed) : resale, r = price === null ? null : afterFee(price, share);
      if (r) { roll.set({ value: r.receive }); if (!sum.contains(roll.el)) sum.replaceChildren(roll.el); } else sum.textContent = "?";
      fee.textContent = r ? `${after} of ${robux(r.fee)}` : after;
    };
    const field = textField({ label: "Sell at", size: "s", type: "number", placeholder: resale ? "Lowest resale" : "Your price", onInput: draw }), el = h("div", { class: "sell" }, icon(iTag, 22), field.el, h("p", null, low, h("span", null, "You receive ", sum), fee));
    follow(() => { low.textContent = resale && !lowSaid() ? `Lowest resale: ${robux(resale)}` : ""; low.hidden = !low.textContent; });
    draw("");
    all.append(el); parts.add(el);
  }
  if (ctx.get("items.soldIn")) lateList(() => gamesOf(ask, d), (games) => links(iPlay, "Also sold in these games", games.map((g) => link(g.name, gameHref(g.placeId, g.name)))));
  if (!bundle && ctx.get("items.bundles")) lateList(() => bundlesOf(ask, item.id), (bundles) => links(iLayers, `Comes in ${many(bundles.length, "bundle")}`, bundles.map((b) => {
    const cost = b.price === null ? "" : ` · ${b.price ? robux(b.price) : "Free"}`;
    return link(b.name + cost, itemHref({ type: "Bundle", id: b.id }, b.name), `${b.name}: ${many(b.count, "item")}${cost}`);
  })));
  const ids = bundle && ctx.get("items.bundleIds") ? bundleIds(d.bundledItems) : null;
  if (ids) { all.append(ids); parts.add(ids); }

  marketShows.hear(ctx, (v) => { if (!signal.aborted) { shown = v; for (const run of follows) run(); } });
  left();
  return all;
}
