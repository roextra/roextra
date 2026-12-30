// 0.8.0's checks (test/unit/tiles.test.mjs). Not here: which buttons are on (each feature's own `on`), cfgKey (features restart by themselves) and hiddenTileCss, which is replaced by
// marking tiles; what it proved (newest first and the cap are gone with it, bad ids, "5 never hides 55") is in "hidden tiles" below.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeChrome, fakePage, fakeRoblox, later, load } from "../kit.mjs";
globalThis.innerHeight = 900;
const m = await load("features/catalog-buying/tiles/logic.ts");

test("0.8.0's checks", () => {
// ── ids from the tile link (both live markups, see docs/port/specs/live-selectors.md) ──
// logged out /charts: href carries placeId + universeId, the link id is the universe
const classic = "https://www.roblox.com/games/16116270224/Dandys-World?appliedFilters=device%253Dcomputer&placeId=16116270224&playContext=gamesPage&position=0&universeId=5569032992";
assert.deepEqual(m.tileIds(classic, "5569032992"), { placeId: 16116270224, universeId: 5569032992 });
assert.deepEqual(m.tileIds("https://www.roblox.com/games/123/Name", "456"), { placeId: 123, universeId: 456 }, "plain link: place from path, universe from the link id");
assert.deepEqual(m.tileIds("https://www.roblox.com/games/123/Name", null), { placeId: 123, universeId: 0 });
assert.deepEqual(m.tileIds("https://www.roblox.com/games/100/A?placeId=100&universeId=9", null), { placeId: 100, universeId: 9 }, "SDUI: both from the query");
assert.deepEqual(m.tileIds("/games/start?placeId=77", "x"), { placeId: 77, universeId: 0 }, "non-numeric link id ignored");
assert.deepEqual(m.tileIds("https://www.roblox.com/games/1/A?xplaceId=5&universeId=12abc", null), { placeId: 1, universeId: 0 }, "no partial parameter matches");
assert.deepEqual(m.tileIds(null, null), { placeId: 0, universeId: 0 });
assert.deepEqual(m.tileIds("https://www.roblox.com/games/-5/A", "0"), { placeId: 0, universeId: 0 });

// ── friends in a game ──
const P = (userId, kind, o = {}) => ({ userId, kind, location: "", placeId: 0, rootPlaceId: 0, universeId: 0, gameId: "", lastOnline: "", ...o });
const pres = [
  P(5, "ingame", { universeId: 99, rootPlaceId: 10, placeId: 11 }),
  P(3, "ingame", { universeId: 99, rootPlaceId: 10, placeId: 10, gameId: "job" }),
  P(4, "online", { universeId: 99 }), // on the website: not playing
  P(6, "ingame", { universeId: 55, rootPlaceId: 20, placeId: 20 }),
  P(7, "ingame", { rootPlaceId: 10 }), // universe hidden by Roblox, root place known
  P(8, "studio", { universeId: 99, rootPlaceId: 10 }),
  P(9, "ingame"), // joins off: no place at all
];
assert.deepEqual(m.friendsInGame(pres, { placeId: 10, universeId: 99 }).map((p) => p.userId), [3, 5, 7], "in-game only, joinable server first, then by id");
assert.deepEqual(m.friendsInGame(pres, { placeId: 0, universeId: 55 }).map((p) => p.userId), [6]);
assert.deepEqual(m.friendsInGame(pres, { placeId: 11, universeId: 0 }).map((p) => p.userId), [5], "a subplace link matches the friend in that place");
assert.deepEqual(m.friendsInGame(pres, { placeId: 0, universeId: 0 }), [], "unknown game matches nobody (0 never equals a hidden id)");
assert.deepEqual(m.friendsInGame(new Map([[3, pres[1]]]).values(), { placeId: 10, universeId: 0 }).map((p) => p.userId), [3], "takes any iterable (the shared Map)");

const crowd = Array.from({ length: 50 }, (_, i) => i + 1), cut = m.stackOf(crowd);
assert.ok(cut.shown.length > 1 && cut.more > 0); assert.deepEqual(cut, { shown: crowd.slice(0, cut.shown.length), more: crowd.length - cut.shown.length });
assert.deepEqual(m.stackOf([1, 2, 3], 2), { shown: [1, 2], more: 1 });
assert.deepEqual(m.stackOf([1]), { shown: [1], more: 0 });
assert.deepEqual(m.stackOf([]), { shown: [], more: 0 });

assert.equal(m.isStale(undefined, 1000), true);
assert.equal(m.isStale(1000, 1000 + m.PRESENCE_STALE_MS), false);
assert.equal(m.isStale(1000, 1001 + m.PRESENCE_STALE_MS), true);

// ── links and counts ──
assert.equal(m.serversUrl(920587237), "https://www.roblox.com/games/920587237/#!/game-instances");
assert.equal(m.startUrl, undefined, "Play launches through shared/launch.ts joinGame (robloxlaunch.test.mjs)");
});

test("Hide and Undo: the last press is what is stored, one save at a time", async () => {
  const saves = []; let go;
  const set = m.lastWins((on) => new Promise((ok) => { saves.push(on); go = ok; }));
  const a = set(true), b = set(false); // breaks if Undo during the save is forgotten
  assert.deepEqual(saves, [true]); go(); await later(); assert.deepEqual(saves, [true, false]); go(); await Promise.all([a, b]);
  void set(true); void set(false); void set(true); go(); await later(); assert.deepEqual(saves, [true, false, true]);
  const bad = m.lastWins(async () => { throw new Error("full"); });
  await assert.rejects(bad(true), /full/); await bad(false); // nothing was stored: nothing to undo
});

test("hidden tiles", async () => {
  const c = fakeChrome(), page = fakePage("https://www.roblox.com/home"), user = page.el("meta", { name: "user-data" }); user.dataset = { userid: "10" }; page.head.append(user);
  const row = page.el("div"), tile = (u) => page.el("li", { class: "game-card" }, page.el("a", { href: `https://www.roblox.com/games/1/A?placeId=1&universeId=${u}` }));
  const [five, fifty, none] = [tile(5), tile(55), tile("x")]; row.append(five, fifty, none); page.body.append(row); row.getBoundingClientRect = () => ({ top: 0, bottom: 10 });
  const H = await load("", { code: 'export * from "./features/catalog-buying/tiles/gone.shared"; export { hiddenList } from "./features/discover-chat/public";' });
  const gone = () => [five, fifty, none].map((t) => t.getAttribute("data-rx-gone") !== null);
  for (const t of [five, fifty, none]) { t.hasAttribute = (k) => t.getAttribute(k) !== null; t.toggleAttribute = (k, on) => { if (on) t.setAttribute(k, ""); else t.removeAttribute(k); }; }
  const glide = (_, run) => run();
  const { startWorker } = await import("../kit.mjs"); await startWorker();
  H.setStored([5, NaN]); assert.deepEqual(gone(), [true, false, false], "5 never hides 55, a bad id hides nothing");
  H.setStored([]); assert.deepEqual(gone(), [false, false, false]);
  const saving = H.setGone({ universeId: 5, name: "A" }, true, glide); assert.deepEqual(gone(), [true, false, false], "at once, before it is saved");
  await saving; assert.deepEqual(Object.keys((await H.hiddenList()).items), ["5"]);
  await H.setGone({ universeId: 5, name: "A" }, false, glide); assert.deepEqual(gone(), [false, false, false]); assert.deepEqual((await H.hiddenList()).items, {});
  c.storage.local.set = async () => { throw new Error("full"); };
  await assert.rejects(H.setGone({ universeId: 5, name: "A" }, true, glide)); assert.deepEqual(gone(), [false, false, false], "not saved: the tile is back");
});

test("a game's missing id: a 429 ends the lookup at once, and only the next press or hover asks again", { timeout: 20_000 }, async () => {
  fakeChrome(); fakePage();
  const O = await load("features/catalog-buying/tiles/overlay.shared.ts"), ctx = { signal: new AbortController().signal };
  let answer; const asked = fakeRoblox(() => answer);
  for (const [game, headers] of [[{ placeId: 7, universeId: 0, name: "" }, undefined], [{ placeId: 0, universeId: 8, name: "" }, { "retry-after": "1" }]]) {
    asked.length = 0; answer = { status: 429, headers };
    const from = Date.now(); assert.deepEqual(await O.complete(ctx, game), game); assert.ok(Date.now() - from < 500); // breaks without retry: false
    await later(2100); assert.equal(asked.length, 1, "nothing goes out by itself");
    answer = { json: { universeId: 9, data: [{ id: 8, rootPlaceId: 9 }] } };
    const full = await O.complete(ctx, game); assert.deepEqual([full.placeId, full.universeId], [game.placeId || 9, game.universeId || 9]); assert.equal(asked.length, 2);
  }
});

test("the playlist button needs playlists, and the game info popover fits a narrow window", async () => {
  // Playlist tile button requires discover.playlists (prevents 8s hang when playlists are off)
  const plMod = await load("features/catalog-buying/tiles/playlist.feature.ts", {
    stub: {
      "ui/float.shared": "export const tooltip = () => {};",
      "ui/icons": "export const iPlus = '';",
      "features/discover-chat/public": "export const LISTS = 'data-rx-lists', openAddToPlaylist = async () => {};",
      "features/catalog-buying/tiles/launch": "export const say = () => {};",
      "features/catalog-buying/tiles/overlay.shared": "export const complete = async (_, g) => g, gameOf = () => ({}), hold = () => () => {}, tileBtn = () => ({}), tilePart = () => {};",
    },
  });
  assert.deepEqual(plMod.feature.on, { all: ["discover.tileButtons", "discover.tilePlaylist", "discover.playlists"] });
  assert.ok(plMod.feature.pages.includes("home") && plMod.feature.pages.includes("charts"));

  // Tile info popover clamps width to viewport and keeps bottom action row sticky when scrolled
  let infoCss = "";
  globalThis.__rxInfoCss = (c) => { infoCss = c; };
  const infoMod = await load("features/catalog-buying/tiles/info.feature.ts", {
    stub: {
      "core": "export const h = () => ({});",
      "core/format": "export const date = () => '', players = () => '', short = () => '';",
      "core/lookups": "export const experience = async () => null, text = (v) => v;",
      "ui": "export const button = () => ({ el: {} }), use = (c) => globalThis.__rxInfoCss(c);",
      "ui/float.shared": "export const openPopover = () => ({ closed: Promise.resolve() }), tooltip = () => {};",
      "ui/icons": "export const iInfo = '';",
      "features/catalog-buying/tiles/launch": "export const say = () => {};",
      "features/catalog-buying/tiles/overlay.shared": "export const complete = async (_, g) => g, gameOf = () => ({}), hold = () => () => {}, tileBtn = () => ({}), tilePart = () => {};",
    },
  });
  infoMod.start({ signal: new AbortController().signal, get: () => false });
  assert.match(infoCss, /width:min\(280px,calc\(100vw - 48px\)\)/, "info popover width clamps on narrow viewports");
  assert.match(infoCss, /\.rx-ti \.go\{[^}]*position:sticky;bottom:0/, "info popover action buttons stay visible when scrolled");
});

test("the tile buttons come by keyboard without a device that hovers, go at a touch elsewhere, and stay off cards without a picture", async () => {
  // Minimal DOM harness for overlay.shared.ts
  const makeClassList = () => {
    const s = new Set();
    return { add: (...a) => a.forEach((x) => s.add(x)), remove: (...a) => a.forEach((x) => s.delete(x)), toggle: (x, on) => (on ?? !s.has(x)) ? (s.add(x), true) : (s.delete(x), false), contains: (x) => s.has(x) };
  };
  const mkEl = (tag, props = {}) => {
    const el = {
      tag, style: { setProperty(k, v) { this[k] = v; } }, attrs: new Map(), children: [], parentElement: null, isConnected: true, className: "",
      classList: makeClassList(),
      get childElementCount() { return el.children.length; },
      setAttribute(k, v) { el.attrs.set(k, String(v)); if (k === "class") for (const c of String(v).split(/\s+/).filter(Boolean)) el.classList.add(c); },
      getAttribute(k) { return el.attrs.get(k) ?? null; },
      removeAttribute(k) { el.attrs.delete(k); },
      append(...nodes) { for (const n of nodes) { if (n.parentElement) n.parentElement.children = n.parentElement.children.filter((x) => x !== n); n.parentElement = el; n.isConnected = true; el.children.push(n); } },
      insertBefore(n, ref) { if (n.parentElement) n.parentElement.children = n.parentElement.children.filter((x) => x !== n); n.parentElement = el; const i = ref ? el.children.indexOf(ref) : -1; if (i < 0) el.children.push(n); else el.children.splice(i, 0, n); },
      remove() { if (el.parentElement) el.parentElement.children = el.parentElement.children.filter((x) => x !== el); el.parentElement = null; },
      contains(x) { return x === el || el.children.some((c) => c.contains?.(x)); },
      matches() { return false; },
      closest() { return null; },
      querySelector() { return null; },
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 150, bottom: 220, width: 150, height: 220 }),
      addEventListener() {},
      ...props,
    };
    return el;
  };
  const listeners = new Map(), undos = [];
  const doc = {
    activeElement: null,
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
  };
  const prev = { document: globalThis.document, Element: globalThis.Element, Node: globalThis.Node, ResizeObserver: globalThis.ResizeObserver, matchMedia: globalThis.matchMedia, navigator: globalThis.navigator };
  globalThis.Node = class {};
  globalThis.Element = class extends globalThis.Node {};
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  globalThis.matchMedia = () => ({ matches: false }); // touch-only / no pointer hover
  globalThis.document = doc;
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { maxTouchPoints: 5, userActivation: { isActive: false } } });
  const emit = (type, ev) => { for (const fn of listeners.get(type) ?? []) fn(ev); };

  try {
    const ov = await load("features/catalog-buying/tiles/overlay.shared.ts", {
      stub: {
        "core": "export const h = (tag, props = {}, ...kids) => globalThis.__rxMk(tag, props, kids);",
        "core/lookups": "export const id = (v) => Number(v) || 0, rows = () => [];",
        "core/net": "export const read = async () => null;",
        "ui": "export const enter = async () => {}, exit = async (el) => { el.remove(); return true; }, icon = () => ({}), oops = (e) => { throw e; }, pageCss = () => {}, real = () => true;",
      },
    });
    globalThis.__rxMk = (tag, props, kids) => {
      const el = mkEl(tag);
      for (const [k, v] of Object.entries(props ?? {})) if (v != null && v !== false) el.setAttribute(k, v === true ? "" : v);
      for (const k of kids.flat()) if (k && typeof k === "object") el.append(k);
      return el;
    };

    const link = mkEl("a", { getAttribute: (k) => k === "href" ? "/games/101/Alpha?placeId=101&universeId=202" : null, matches: (s) => s.includes("focus-visible") });
    const box = mkEl("div", { matches: (s) => s.includes("game-card-container") });
    let picture = null;
    const card = mkEl("li", {
      querySelector: (s) => s.includes("game-card-thumb-container") ? picture : s.includes("a[href") ? link : s.includes("game-card-name") ? { getAttribute: () => "Alpha", textContent: "Alpha" } : null,
      closest: (s) => s.includes("game-card") ? card : null,
    });
    link.closest = (s) => s.includes("game-card") ? card : null;
    card.append(box); box.append(link);

    const ctx = (abort) => ({ signal: abort.signal, hit: null, undo: (fn) => undos.push(fn) });
    const abort = new AbortController(), hideEl = mkEl("button"), hideShown = [];
    ov.tilePart(ctx(abort), { row: "top", order: 2, el: hideEl, show: (_, g) => hideShown.push(g.universeId) });
    doc.activeElement = link;
    emit("focusin", { target: link });
    assert.equal(card.children.some((c) => c.getAttribute("class") === "rx-tb"), false, "no picture: the buttons would cover the title");

    picture = box;
    emit("focusin", { target: link });
    const tb = card.children.find((c) => c.getAttribute("class") === "rx-tb");
    assert.ok(tb?.contains(hideEl), "the keyboard brings them without hover");
    assert.deepEqual(hideShown, [202]);

    // Touch pointerdown outside card/overlay dismisses it cleanly
    const outside = Object.assign(new globalThis.Node(), {});
    emit("pointerdown", { pointerType: "touch", target: outside });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(card.children.some((c) => c.getAttribute("class") === "rx-tb"), false, "touch tap outside dismisses overlay");

    // Cleanup all parts
    while (undos.length) undos.pop()();
  } finally {
    globalThis.document = prev.document;
    globalThis.Element = prev.Element;
    globalThis.Node = prev.Node;
    globalThis.ResizeObserver = prev.ResizeObserver;
    globalThis.matchMedia = prev.matchMedia;
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: prev.navigator });
    delete globalThis.__rxMk;
  }
});
