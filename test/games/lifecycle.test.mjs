import test from "node:test";
import assert from "node:assert/strict";
import { fakePage, later, load } from "../kit.mjs";

const { gameOf } = await load("features/games/game.shared.ts");

test("game metadata can arrive by attribute, be replaced or never finish", async () => {
  const { body, el, stats } = fakePage(), life = new AbortController();
  const make = (dataset) => Object.assign(el("div", { id: "game-detail-meta-data" }), { dataset });
  const first = make({ placeId: "1" });
  body.append(first);
  const { each } = await load("core/dom.ts");
  const ctx = { each(sel, fn) { life.signal.addEventListener("abort", each(sel, fn)); }, signal: life.signal, page: { path: "/games/2/new" }, find: async () => body.children[0] };
  const waiting = gameOf(ctx);
  await later();
  first.dataset.universeId = "20";
  first.setAttribute("data-universe-id", "20");
  await later();
  first.dataset.placeId = "2";
  first.setAttribute("data-place-id", "2");
  assert.equal((await waiting)?.universeId, 20);
  assert.equal(stats.observers, 1, "only the shared page observer remains");

  delete first.dataset.universeId;
  const again = gameOf(ctx);
  await later();
  first.remove();
  body.append(make({ universeId: "30" }));
  assert.equal((await again)?.universeId, 30, "the place ID is optional");
  delete body.children[0].dataset.universeId;
  const last = gameOf(ctx);
  await later();
  life.abort();
  assert.equal(await last, null);
  assert.equal(stats.observers, 0);
});

test("live values follow localized labels, release removed rows and paint once per frame", async () => {
  const { document, el } = fakePage(), frames = [], shown = new Map(), labels = [];
  const row = (label, value) => {
    const box = el("div"), p = el("p"), name = el("span", { class: "text-label" });
    p.classList = new Set(); p.classList.remove = p.classList.delete;
    name.textContent = label; p.textContent = value; box.append(name, p); labels.push(name);
    return p;
  };
  const active = row("Actifs", "100"), visits = row("Visites", "600"), rows = [active, visits];
  let scans = 0, add;
  document.querySelectorAll = () => { scans++; return rows; };
  const { start } = await load("features/games/live.feature.ts", { stub: {
    "features/games/logic/feed": "export const feed = () => ({ value: { stats: { playing: 100, favorites: null, visits: 600, updated: null } }, follow(ctx, _, paint) { ctx.feed = this; ctx.paint = paint; paint(); } });",
  } });
  const ctx = {
    signal: new AbortController().signal, page: { path: "/games/2/new" }, find: async () => ({ isConnected: true, dataset: { universeId: "10" } }),
    frame(read, write) { frames.push(() => write(read())); }, each(_, f) { add = f; }, style() {}, undo() {},
    place(node, { at }) { shown.set(at, node); return () => shown.delete(at); },
  };
  const flush = () => frames.splice(0).forEach((f) => f());
  await start(ctx);
  const remove = add(active); add(visits); flush();
  assert.equal(scans, 1);
  assert.equal(shown.get(active).textContent, "100");
  ctx.feed.value.stats.playing = 120; rows.reverse(); ctx.paint(); flush();
  assert.equal(shown.get(active).textContent, "120");
  assert.equal(shown.get(visits).textContent, "600");
  rows.pop(); remove(); flush();
  assert.equal(shown.has(active), false);
  assert.equal(active.classList.has("rx-hid"), false);
  labels[1].textContent = "Autre"; ctx.feed.value.stats.visits = 800; ctx.paint(); flush();
  assert.equal(shown.size, 0, "reused row restored");
  labels[1].textContent = "Visites"; ctx.paint(); flush();
  assert.equal(shown.size, 0, "a changed label invalidates the old mapping");
  for (let i = 0; i < 12; i++) {
    const replacement = row("Actifs", "120");
    rows.push(replacement);
    const drop = add(replacement); flush();
    assert.equal(shown.size, 1);
    rows.pop(); drop(); flush();
    assert.equal(shown.size, 0);
  }
});

test("recycling an image with no alt attribute keeps it eligible for later changes", async () => {
  const { start } = await load("features/games/alt.feature.ts");
  let selector;
  start({ style() {}, each(sel) { selector = sel; } });
  assert.doesNotMatch(selector, /\[alt\]/);
});
