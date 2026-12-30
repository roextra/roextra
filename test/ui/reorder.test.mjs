import assert from "node:assert/strict";
import test from "node:test";
import { fakePage, load } from "../kit.mjs";

const { reorder } = await load("ui/motion/layout.ts", { stub: { "ui/index": `
  export const isStill = () => false, moving = () => false, pose = () => null, AWAY = {}, EASE = {}, MS = {}, h = null, add = null, focused = null;
  export const attr = (el,k,v) => v === null ? el.removeAttribute(k) : el.setAttribute(k,v);
  export const onScreen = r => r.top >= 0 && r.top < 100;
  export const run = async (jobs, end) => { globalThis.batches.push(jobs); if (globalThis.hold) await globalThis.hold; end?.(); return true; };
` } });

test("removing a group measures its parent once, and only visible cards leave", async () => {
  const { body, el } = fakePage(), row = el("div"), cards = Array.from({ length: 120 }, () => el("li"));
  let reads = 0, styles = 0;
  globalThis.batches = [];
  globalThis.getComputedStyle = () => { styles++; return { position: "relative" }; };
  body.append(row); row.append(...cards);
  row.getBoundingClientRect = () => ({ left: 0, top: 0 });
  cards.forEach((c, i) => {
    c.hasAttribute = key => c.getAttribute(key) !== null;
    c.getBoundingClientRect = () => { reads++; return { left: 0, top: i * 25, width: 80, height: 25 }; };
  });
  const clear = () => row.children.forEach(c => c.remove());
  await reorder(row, clear);
  assert.equal(reads, 0, "a large filter does not force layout on every child");
  assert.equal(row.children.length, 0);
  await reorder(row, () => row.append(...cards));
  assert.equal(reads, 0, "filling a large list does not force layout either");
  clear();
  row.append(...cards.slice(0, 10));
  await reorder(row, clear);
  assert.equal(styles, 1);
  assert.deepEqual(batches.map(b => b.length), [4]);
  assert.equal(row.children.length, 0);

  const { promise, resolve } = Promise.withResolvers();
  globalThis.hold = promise;
  row.append(...cards.slice(0, 3));
  await reorder(row, clear);
  const revived = reorder(row, () => row.append(cards[0]));
  resolve(); await revived;
  assert.deepEqual(row.children, [cards[0]], "reviving the first card does not keep its siblings");
  assert.equal(cards[0].inert, false);
  globalThis.hold = null;
});

test("a reduced-motion virtual list updates and removes cells without measuring or animating them", async () => {
  const { body, el } = fakePage();
  const { rows } = await load("ui/list.ts", { stub: {
    "ui/flow.shared": "export const ghost = () => { throw Error('unexpected ghost'); }",
    "ui/index": `export const h = tag => document.createElement(tag), isStill = () => true, around = () => [], focused = () => null,
      attr = () => {}, use = () => {}, EASE = {}, MS = {}, onScreen = () => true,
      run = () => { throw Error("unexpected animation"); }, moving = run, pose = run;`,
  } });
  let resize;
  globalThis.innerHeight = 100;
  globalThis.ResizeObserver = class { constructor(cb) { resize = cb; } observe() {} };
  const proto = HTMLElement.prototype;
  proto.insertBefore = function (child, next) { this.put(next ? this.children.indexOf(next) : this.children.length, child); };
  proto.replaceChildren = function (child) { this.children.forEach(c => c.remove()); this.append(child); };
  Object.defineProperty(proto, "firstElementChild", { get() { return this.children[0] ?? null; }, configurable: true });
  const list = rows({ items: ["one", "two"], key: String, row: s => el("span", {}, s), rowHeight: 24, signal: new AbortController().signal });
  body.append(list.el); list.el.getBoundingClientRect = () => ({ top: 0 });
  resize([{ contentRect: { width: 200 } }]);
  list.items(["two", "three"]);
  assert.deepEqual(list.el.children.map(c => c.textContent), ["two", "three"]);
});
