import assert from "node:assert/strict";
import test from "node:test";
import { fakePage, load } from "../kit.mjs";

test("a separate pin keeps Roblox's Join button, listens for changes and never hides the real card", async () => {
  const { el, body } = fakePage(), join = el("button"), a = el("a", { href: "/users/123/profile" }), tile = el("div", { class: "friends-carousel-tile" }, a, join), wrap = el("div", {}, tile), list = el("div", {}, wrap, el("div"));
  body.append(list);
  tile.closest = () => wrap;
  wrap.toggleAttribute = (k, on) => on ? wrap.setAttribute(k, "") : wrap.removeAttribute(k);
  let rows = "1", reshape;
  const css = [], { start } = await load("features/home-friends/home/pinned.feature.ts", { stub: {
    "core/net": "export const whoIs = async () => 1",
    "features/home-friends/data/saved.shared": "export const readPins = async () => [123], onSaved = (ctx,me,o) => globalThis.change = o.pins",
  } });
  await start({ signal: new AbortController().signal, get: () => rows, style: () => s => css.push(s), watch: (_, fn) => { reshape = fn; }, undo() {}, each: (_, add) => {
    add(a);
    const other = el("a", { href: "/users/456/profile" });
    other.closest = () => ({ closest: () => list.children[1] });
    list.children[1].toggleAttribute = () => {};
    add(other);
  } });
  await Promise.resolve();
  assert.match(css.at(-1), /grid-row:1/);
  assert.equal(wrap.getAttribute("data-rx-pinned"), "");
  assert.equal(join.isConnected, true);
  rows = "2"; reshape(); await Promise.resolve();
  assert.match(css.at(-1), /grid-template-rows:repeat\(3,/);
  rows = "wrap"; reshape(); await Promise.resolve();
  assert.match(css.at(-1), /flex:0 0 100%/);
  change([]); await Promise.resolve();
  assert.equal(css.at(-1), "");
  assert.equal(wrap.getAttribute("data-rx-pinned"), null);
  assert.equal(join.parentElement, tile);
});

test("the Playtime panel sizes itself from its host, before game names arrive", async () => {
  fakePage();
  const { playtimeLine } = await load("features/home-friends/home/playtimeLine.ts", { stub: {
    "ui": "export const mount = (_,o) => { globalThis.sheet = o.css; return {box: document.createElement('div')} }, mask = e => e, button = () => ({el:document.createElement('button')}), tip = null",
    "ui/flow.shared": "export const rollingNumber = () => ({el:document.createElement('span')})",
    "ui/toast.shared": "export const toast=null",
    "features/home-friends/data/api.shared": "export const games=null",
    "features/home-friends/home/box": "export const homeBox=()=>{}",
    "features/foundation/public": "export const openPage=null",
    "features/servers/public": "export const formatDuration=null, openPlaytime=null",
  } });
  playtimeLine({near(){}}, {today: 3, week: 98, month: 300, top: []});
  assert.match(sheet, /container-type:inline-size/);
  assert.match(sheet, /@container.*repeat\(6,minmax\(0,1fr\)\)/s);
});
