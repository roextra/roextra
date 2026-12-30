// What the features of a game page share: which game this is, its numbers, and Roblox's stats row. Loaded once per page.
import { h, type Ctx } from "../../core";
import { passes } from "../../core/again";
import { read, viewer } from "../../core/net";
import { unseen } from "../../core/loaded";
import { feed, type Feed } from "./logic/feed";
import { canManage } from "./logic/manage";
import { placeIdFromPath } from "./logic/places";
import { positiveId, rec } from "./logic/read";
import { likeRatio, matchStats, parseGame, type GameStats, type Likes, type StatKey } from "./logic/stats";
import { MUTED, STRONG, WARN } from "./words";

export type Game = { placeId: number; universeId: number; rootPlaceId: number; name: string };
/** Which game this is, from Roblox's own page data. Good for reading. Never use it as the target of an account action. */
export async function gameOf(ctx: Ctx): Promise<Game | null> {
  const placeId = placeIdFromPath(ctx.page.path);
  if (!placeId || ctx.signal.aborted) return null;
  const readGame = (meta: HTMLElement): Game | null => {
    const { dataset: d } = meta, universeId = positiveId(d.universeId);
    if (!universeId || (d.placeId !== undefined && positiveId(d.placeId) !== placeId)) return null;
    return { placeId, universeId, rootPlaceId: positiveId(d.rootPlaceId) ?? placeId, name: d.placeName ?? "" };
  };
  const meta = await ctx.find("#game-detail-meta-data");
  if (!meta || ctx.signal.aborted) return null;
  const game = meta.isConnected ? readGame(meta) : null;
  if (game) return game;

  // Roblox may finish the current node by attributes alone, or replace it after a route change.
  return new Promise((resolve) => {
    let done = false;
    const finish = (value: Game | null) => {
      done = true;
      observer.disconnect();
      ctx.signal.removeEventListener("abort", stop);
      resolve(value);
    };
    const stop = () => finish(null);
    const check = (el: HTMLElement) => {
      if (done || !el.isConnected) return;
      const ready = readGame(el);
      if (ready) finish(ready);
      else observer.observe(el, { attributeFilter: ["data-place-id", "data-universe-id"] });
    };
    const observer = new MutationObserver((changes) => { for (const change of changes) check(change.target as HTMLElement); });
    ctx.signal.addEventListener("abort", stop);
    ctx.each("#game-detail-meta-data", check);
  });
}

export const MINUTE = 60_000;
/** `raw`: the whole answer, for the exact numbers. */
export type Numbers = { stats: GameStats; raw: unknown };
export type Votes = { likes: Likes | null; raw: unknown };
type Feeds = { numbers: Feed<Numbers>; votes: Feed<Votes> };
const feeds = new Map<number, Feeds>();
/** The numbers and votes of an experience, read once for everybody. */
export function feedsOf(universeId: number): Feeds {
  let f = feeds.get(universeId);
  if (!f) {
    const url = (path: string) => `https://games.roblox.com/v1/games${path}?universeIds=${universeId}`;
    feeds.set(universeId, f = {
      numbers: feed((ctx: Ctx, maxAge) => read(ctx, url(""), { maxAge, retry: false, parse: (raw) => {
        const stats = parseGame(raw);
        if (!stats) throw new Error("Unreadable answer: no game");
        return { stats, raw };
      } })),
      votes: feed((ctx: Ctx, maxAge) => read(ctx, url("/votes"), { maxAge, retry: false, parse: (raw) => {
        if (!Array.isArray(rec(raw)?.data)) throw new Error("Unreadable answer: no votes");
        return { likes: likeRatio(raw), raw };
      } })),
    });
  }
  return f;
}

/** For `.catch`: a clear no is `v`. A lost answer goes on, so the part is asked for again. */
export const noIs = <T>(v: T) => (e: unknown): T => { if (passes(e)) throw e; return v; };
/** May the signed-in viewer manage it? Signed out: no. Rejects when Roblox did not answer. For what to show only; an action asks again. */
export async function managed(ctx: Ctx, universeId: number): Promise<boolean> {
  if (viewer() === null) return false;
  return read(ctx, `https://develop.roblox.com/v1/universes/multiget/permissions?ids=${universeId}`, { private: true, maxAge: 10 * MINUTE, retry: false, parse: (r) => canManage(r, universeId) }).catch(noIs(false));
}

/** For what stands in a reserved box at the end of About. Roblox's part comes empty, sometimes spins, and is filled a second or two later: ours would stand
 *  alone at the top and then jump away. So it waits unseen, its room kept. The same for Roblox's own rows while the description above them is still on its way. */
export const waitForAbout = (ctx: Ctx) => unseen(ctx, "#about:is(:has(>#game-details-about-tab-container):not(:has(.game-about-tab-container>*)),:has(.game-about-tab-container>.spinner))>[data-rx-slot],.game-about-tab-container:has(>.spinner):not(:has(>.game-description-container))>:not(.spinner)", 15_000);

// ── your avatar changed on this page ──
const wearers = new Set<() => void>();
export const wore = (): void => { for (const run of [...wearers]) run(); };
export function onWore(ctx: Ctx, run: () => void): void { wearers.add(run); ctx.undo(() => { wearers.delete(run); }); }

// ── Roblox's stats row ──
const VALUES = ".game-stat-container > .game-stat > .text-lead:not(.rx-own)";
type Stat = { box: HTMLElement; theirs: HTMLElement; text: string; label: string };

/** Keep a localized match as the live number drifts, only while its node and label stay the same. */
export function watchStats(ctx: Ctx, numbers: Feed<Numbers>, paint: (rows: Map<StatKey, Stat>) => void): () => void {
  const known = new WeakMap<HTMLElement, { label: string; key: StatKey }>();
  const read = () => {
    const g = numbers.value?.stats, found = new Map<StatKey, Stat>();
    if (!g) return found;
    const rows = [...document.querySelectorAll<HTMLElement>(VALUES)].map((theirs) => {
      const box = theirs.parentElement!, label = box.querySelector(".text-label")?.textContent ?? "";
      return { box, theirs, text: theirs.textContent ?? "", label };
    });
    const inputs = rows.map(({ theirs, label, text }) => {
      const old = known.get(theirs);
      known.delete(theirs);
      return { label, value: text, previous: old?.label === label ? old.key : undefined };
    });
    for (const [key, i] of matchStats(inputs, g)) {
      const row = rows[i]!;
      if (row.label) known.set(row.theirs, { label: row.label, key });
      found.set(key, row);
    }
    return found;
  };
  let pending = false;
  const schedule = () => {
    if (pending || ctx.signal.aborted) return;
    pending = true;
    ctx.frame(read, (rows) => { pending = false; paint(rows); });
  };
  ctx.each(VALUES, (el) => { schedule(); return () => { known.delete(el); schedule(); }; });
  return schedule;
}

/** Release the placement and restore Roblox's value when a row leaves or no longer matches. */
export function statValues(ctx: Ctx, numbers: Feed<Numbers>, name: string,
  value: (key: StatKey, g: GameStats, native: string) => { text: string; title: string; time?: string } | null): () => void {
  ctx.style(".game-stat > .rx-hid{display:none!important}");
  const made = new Map<HTMLElement, { el: HTMLElement; remove: () => Promise<void> }>();
  const clear = (theirs: HTMLElement) => {
    theirs.classList.remove("rx-hid");
    void made.get(theirs)?.remove();
    made.delete(theirs);
  };
  ctx.undo(() => { for (const node of made.keys()) clear(node); });
  return watchStats(ctx, numbers, (rows) => {
    const keep = new Set<HTMLElement>();
    for (const [key, { theirs, text }] of rows) {
      const next = value(key, numbers.value!.stats, text);
      if (!next) continue;
      keep.add(theirs);
      let el = made.get(theirs)?.el;
      if (!el) {
        el = h("p", { class: `${theirs.className} rx-own ${name}` });
        theirs.classList.add("rx-hid");
        made.set(theirs, { el, remove: ctx.place(el, { at: theirs, where: "after" }) });
      }
      if (el.textContent !== next.text) el.textContent = next.text;
      el.title = next.title;
      if (next.time) el.dataset.rxTime = next.time;
    }
    for (const node of made.keys()) if (!keep.has(node)) clear(node);
  });
}

// ── the lines under "By <creator>" ──
const BY = ".game-title-container .game-creator", LINE = "rx-gx-line";
export const creatorLine = (ctx: Ctx): Promise<HTMLElement | null> => ctx.find(BY);

let lines: HTMLElement | null = null;
/** The box for our lines, right under Roblox's. null while Roblox has not drawn its line. */
export function lineBox(): HTMLElement | null {
  const by = document.querySelector(BY);
  lines ??= h("div", { id: "rx-gx" });
  if (by && !lines.isConnected) by.after(lines);
  return lines.isConnected ? lines : null;
}
/** Takes the box away once it holds nothing. */
export const noLines = (): void => { if (!lines?.childElementCount) lines?.remove(); };
/** Lower numbers come first, whatever arrives first. */
export function addLine(ctx: Ctx, order: number, el: HTMLElement): void {
  dress(ctx, order, el);
  ctx.undo(() => { el.remove(); noLines(); });
  ctx.place(el, { at: lineBox, where: "last" });
}
/** Where "3 friends played" goes: Roblox's "Maturity" row has more room than the creator's. */
export const RATING = "#game-age-recommendation-container";
/** Behind Roblox's own words on one row of the title. It gets only what they leave free, then "…", so one that comes late moves nothing. */
export function addBeside(ctx: Ctx, order: number, el: HTMLElement, row = BY): () => Promise<void> {
  dress(ctx, order, el);
  el.classList.add("rx-gx-by");
  ctx.style(`${RATING}:has(>.rx-gx-by){display:flex}.${LINE}.rx-gx-by{flex:0 9999 auto;min-width:0;margin:0;margin-inline-start:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:inherit}`);
  ctx.undo(() => el.remove());
  const out = ctx.place(el, { at: () => document.querySelector<HTMLElement>(row) ?? document.querySelector<HTMLElement>(BY), where: "last" });
  if (row !== BY) ctx.each(row, (r) => { if (el.isConnected && el.parentElement !== r) r.append(el); }); // Roblox drew its row after the creator's
  return out;
}
function dress(ctx: Ctx, order: number, el: HTMLElement): void {
  ctx.style(`#rx-gx{display:flex;flex-direction:column;align-items:flex-start}
.${LINE}{max-width:100%;margin:2px 0 0;padding:0;border:0;background:none;font:inherit;font-weight:400;font-size:14px;line-height:20px;color:${MUTED};text-align:start;text-decoration:none}
:is(a,button).${LINE}{cursor:pointer}:is(a,button).${LINE}:hover{text-decoration:underline}.${LINE}:focus-visible{outline:2px solid ${STRONG};outline-offset:2px;border-radius:2px}
.${LINE}.rx-warn{color:${WARN}}.${LINE}.rx-bad{color:var(--rx-neg,#d64541)}`);
  el.classList.add(LINE); el.style.order = String(order);
}
