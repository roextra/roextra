// Roulette, the pure half. The old file's date format checks belong to whoever owns dateFormat (the core).
import assert from "node:assert/strict";
import { test } from "node:test";
import { fakePage, later, load } from "../kit.mjs";
const R = await load("features/servers/charts/model.ts");

// ── parseSorts: only Games sorts with playable rows; sponsored, duplicate and broken rows dropped ──
const g = (u, extra = {}) => ({ universeId: u, rootPlaceId: u * 10, name: "G" + u, playerCount: u, totalUpVotes: 9, totalDownVotes: 1, isSponsored: false, ...extra });
const page = { sorts: [
  { contentType: "Filters", sortId: "filters_v5", filters: [] },
  { contentType: "Games", sortId: "top-trending", sortDisplayName: "Top Trending", games: [g(1), g(2), g(2), g(3, { isSponsored: true }), { universeId: 4 }, g(5, { name: "  " })] },
  { contentType: "Games", sortId: "empty", sortDisplayName: "Empty", games: [] },
  { contentType: "Games", sortId: "up", sortDisplayName: "", games: [g(7)] },
], nextSortsPageToken: "x" };
const sorts = R.parseSorts(page);
assert.deepEqual(sorts.map((s) => s.id), ["top-trending", "up"]);
assert.deepEqual(sorts[0].games.map((x) => x.universeId), [1, 2, 5], "sponsored, duplicate and id-less rows dropped");
assert.match(sorts[0].games[2].name, /5/, "blank name gets a stand-in with the id");
assert.equal(sorts[1].name, "up", "blank display name falls back to the id");
assert.deepEqual(R.parseSorts(null), []); assert.deepEqual(R.parseSorts({ sorts: "x" }), []);
assert.deepEqual(R.mergeSorts(sorts, [{ id: "up", name: "dup", games: [] }, { id: "new", name: "N", games: [g(9)] }]).map((s) => s.id), ["top-trending", "up", "new"]);

// ── Top N choices: steps under the length, then the length ──
assert.deepEqual(R.topChoices(0), []);
assert.deepEqual(R.topChoices(7), [7]);
for (const len of [11, 98, 100, 4321]) {
  const c = R.topChoices(len);
  assert.equal(c[0], 10, "the settings text promises a Top 10"); assert.equal(c.at(-1), len, "the last one is all");
  assert.ok(c.every((n, i) => !i || n > c[i - 1]), "rising, none twice");
}
assert.deepEqual(R.topChoices(10), [10]);

// ── pick: inside the top N, never the same game twice in a row when there is another ──
const s = { id: "s", name: "S", games: [1, 2, 3, 4, 5].map((u) => g(u)) };
assert.equal(R.pick(s, 2, () => 0.99).universeId, 2, "pool is the first N");
assert.equal(R.pick(s, 1, () => 0.5).universeId, 1);
assert.equal(R.pick(s, 1, () => 0.5, 1).universeId, 1, "one game: repeats are allowed");
for (let i = 0; i < 50; i++) assert.notEqual(R.pick(s, 5, Math.random, 3).universeId, 3, "no repeat of the last pick");
assert.equal(R.pick(undefined, 5), null); assert.equal(R.pick({ id: "e", name: "E", games: [] }, 5), null);
const hits = new Set(); for (let i = 0; i < 400; i++) hits.add(R.pick(s, 5).universeId);
assert.equal(hits.size, 5, "every game in the pool can come up");

// ── URL: page filters carried, junk dropped ──
assert.equal(R.sortsUrl("abc", "?device=computer&country=us"), "https://apis.roblox.com/explore-api/v1/get-sorts?sessionId=abc&device=computer&country=us");
assert.equal(R.sortsUrl("abc", "?device=<x>&country=united", "tok"), "https://apis.roblox.com/explore-api/v1/get-sorts?sessionId=abc&sortsPageToken=tok");
assert.equal(R.likePct(sorts[0].games[0]), 90); assert.equal(R.likePct({ universeId: 1, rootPlaceId: 1, name: "" }), null);

// a chart without an id: its name is the id, never its place in the answer (two pages would lose one); ids that lead nowhere are out
const bare = (name, games) => R.parseSorts({ sorts: [{ contentType: "Games", sortDisplayName: name, games }] });
assert.deepEqual(R.mergeSorts(bare("A", [g(1)]), bare("B", [g(2)])).map((x) => x.id), ["A", "B"]);
assert.deepEqual(bare("", [g(1)]), []); assert.deepEqual(bare("A", [g(-1), g(1.5), g(1, { rootPlaceId: 0 })]), []);

test("roulette.feature.ts wakes and mounts on Charts pages without .games-page-container", async () => {
  const page = fakePage("https://www.roblox.com/charts");
  const content = page.el("div", { id: "content" });
  const header = page.el("div", { class: "games-list-header" }, page.el("h1", {}, "Charts"));
  const card = page.el("li", { class: "game-card" });
  content.append(header, card);
  page.body.append(content);

  let placed = [];
  const mod = await load("features/servers/charts/roulette.feature.ts", {
    stub: {
      "ui": `export const button = (o) => ({ el: Object.assign(document.createElement("button"), { title: "", setAttribute() {} }), set() {} }); export const mount = (host) => ({ box: host });`,
      "ui/icons": `export const iDice = "";`,
      "features/servers/charts/window": `export const openRoulette = () => {};`,
    },
  });

  // Trigger selector must match Charts markup even without .games-page-container
  assert.ok(typeof mod.feature.when === "object" && "near" in mod.feature.when);
  const nearSel = mod.feature.when.near;
  assert.ok(nearSel.split(",").some((s) => card.matches(s.trim()) || header.matches(s.trim())), `when.near (${nearSel}) must match Charts without .games-page-container`);

  const toolsHost = page.el("div", { "data-rx-tools": "" });
  const ac1 = new AbortController();
  const makeCtx = (ac, settings, timers) => ({
    signal: ac.signal,
    get: (id) => !!settings[id],
    watch: () => {},
    after: (ms, fn) => { timers.push(fn); return () => {}; },
    place: (el, o) => {
      const target = document.querySelector(o.at);
      if (target) {
        if (o.where === "after") target.insertAdjacentElement("afterend", el);
        else target.append(el);
        placed.push({ at: o.at, where: o.where, connected: el.isConnected });
      }
      return async () => { el.remove(); };
    },
    each: (sel, run) => {
      for (const el of document.querySelectorAll(sel)) run(el);
    },
  });
  // Case 1: tools ON, [data-rx-tools] present, NO .games-page-container
  content.append(toolsHost);
  const timers1 = [];
  mod.start(makeCtx(ac1, { "discover.roulette": true, "discover.chartTools": true }, timers1));
  await later(10);
  assert.ok(toolsHost.querySelector("#rx-roul-banner"), "mounts inside [data-rx-tools] without .games-page-container");
  ac1.abort();

  // Case 1b: tools ON, their row still to come -> no place at the top that would push the page down
  toolsHost.remove();
  const ac3 = new AbortController(), late = [];
  mod.start(makeCtx(ac3, { "discover.roulette": true, "discover.chartTools": true }, late));
  await later(10);
  for (const fn of late.splice(0)) fn();
  await later(10);
  assert.equal(document.querySelector("#rx-roul-banner"), null, "waits for the row of tools, however late");
  ac3.abort();

  // Case 2: tools OFF, NO .games-page-container, NO .filter-items-container -> falls back cleanly
  placed = [];
  const ac2 = new AbortController();
  const timers2 = [];
  mod.start(makeCtx(ac2, { "discover.roulette": true, "discover.chartTools": false, "discover.playlists": false, "discover.hide": false }, timers2));
  await later(10);
  for (const fn of timers2.splice(0)) fn();
  await later(10);
  assert.ok(document.querySelector("#rx-roul-banner"), "mounts via fallback container when .games-page-container and filters are absent");
  ac2.abort();
});

console.log("roulette.test.mjs ok");
