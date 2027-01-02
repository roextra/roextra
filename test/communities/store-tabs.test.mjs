import assert from "node:assert/strict";
import { test } from "node:test";
import { fakePage, load } from "../kit.mjs";
fakePage();
const { fixedFeed, pagedFeed, parseStore, probes, storeUrl, tabsOf } = await load("features/communities/store.ts");

const TAX = { classicShirt: "2a2rf9qyeTd8W5iegK2Prc", head: "thukPQUFe5EHxRrtsgq43u", neck: "tvckLAbtDAGwF9Y2sph2Ce", shirt3D: "pJ71PxerdfEuarTNRtSZYs", jacket3D: "kPZpEVNdProGcqMbj1jDKJ" };
const row = (id, assetType, taxonomy, more = {}) => ({ id, itemType: "Asset", assetType, name: `Item ${id}`, price: 5, taxonomy: taxonomy ? [{ taxonomyId: taxonomy, taxonomyName: "x" }] : [], ...more });
const read = (data, nextPageCursor = null) => parseStore({ data, nextPageCursor });
const life = { signal: new AbortController().signal };
const labels = (tabs) => tabs.map((t) => t.label);

test("an item belongs to the type Roblox sells it under, not to the kind of file it is", () => {
  const { items } = read([row(1, 11, TAX.classicShirt), row(2, 45, TAX.shirt3D), row(3, 8, TAX.head)]), tabs = tabsOf(items);
  assert.deepEqual(labels(tabs), ["Accessories", "Shirts", "3D clothing"]);
  assert.deepEqual(items.filter(tabs[2].has).map((i) => i.id), [2], "a front accessory sold as a 3D shirt");
});
test("an item without a type Roblox names still lands by its kind of file", () => {
  const { items } = read([row(1, 12), row(2, 43, "new-type-of-tomorrow"), { ...row(3, undefined), itemType: "Bundle", bundleType: 4 }]);
  assert.deepEqual(labels(tabsOf(items)), ["Accessories", "Pants", "Hair & body"]);
});
test("a store with one type gets that type's parts as tabs, and no tabs when there is nothing to split", () => {
  assert.deepEqual(labels(tabsOf(read([row(1, 8, TAX.head), row(2, 43, TAX.neck)]).items)), ["Head", "Neck"]);
  assert.deepEqual(tabsOf(read([row(1, 11, TAX.classicShirt), row(2, 11, TAX.classicShirt)]).items), []);
  assert.deepEqual(tabsOf([]), []);
});
test("3D clothing is asked for part by part only where classic clothes would bury it", () => {
  const clothes = [row(1, 65, TAX.shirt3D), row(2, 67, TAX.jacket3D), row(3, 8, TAX.head)];
  const asks = (rows) => tabsOf(read(rows).items).find((t) => t.id === "clothing").asks;
  assert.equal(asks(clothes).length, 1); assert.ok(!asks(clothes).includes(TAX.shirt3D));
  assert.deepEqual(asks([...clothes, row(4, 11, TAX.classicShirt)]), [TAX.shirt3D, TAX.jacket3D]);
});
test("a type nobody could check is still offered", () => assert.deepEqual(labels(tabsOf(read([row(1, 8, TAX.head)]).items, ["pants"])), ["Accessories", "Pants"]));

test("prices: free is 0, a resold Limited costs what a reseller asks, no price is no claim", () => {
  const price = (more) => read([row(1, 8, TAX.head, more)]).items[0].price;
  assert.equal(price({ price: 70 }), 70); assert.equal(price({ price: 0, priceStatus: "Free" }), 0); assert.equal(price({ price: null }), null);
  assert.equal(price({ price: 100, priceStatus: "Off Sale", itemRestrictions: ["Limited"], hasResellers: true, lowestPrice: 900, lowestResalePrice: 900 }), 900);
});
test("rows that can't be read are left out, an answer without a list is an error", () => {
  assert.deepEqual(read([row(1, 11), { id: "x", name: "x" }, { ...row(3, 11), name: " " }, null]).items.map((i) => i.id), [1]);
  assert.throws(() => parseStore({ errors: [] }));
});

test("only types not seen yet are looked up", () => {
  const ids = probes(7, read([row(1, 11, TAX.classicShirt), row(2, 8, TAX.head)]).items).map((p) => p.id);
  assert.deepEqual(ids, ["pants", "tshirts", "clothing", "body"]);
});
test("the whole store in one request, by the community", () => {
  const q = new URL(storeUrl(7)).searchParams;
  assert.deepEqual([q.get("creatorTargetId"), q.get("creatorType"), q.get("limit"), q.has("taxonomy"), q.has("cursor")], ["7", "Group", "120", false, false]);
});

test("a tab reads every page of every part, each item once, and ends", async () => {
  const tab = { id: "t", label: "T", has: (i) => i.id !== 99, asks: ["a", "b"], subs: [] }, asked = [];
  const answers = { "a ": read([row(1, 8), row(99, 8)], "p2"), "a p2": read([row(1, 8), row(2, 8)]), "b ": read([row(3, 8)], "") };
  const feed = pagedFeed(tab, async (_, kind, cursor) => { asked.push(`${kind} ${cursor}`); return answers[`${kind} ${cursor}`]; });
  while (!feed.done) await feed.more(life);
  await feed.more(life);
  assert.deepEqual(asked, ["a ", "a p2", "b "]); assert.deepEqual(feed.items.map((i) => i.id), [1, 2, 3]);
});
test("a failed page is asked for again, and a page that points to itself does not go round for ever", async () => {
  const tab = { id: "t", label: "T", has: () => true, asks: ["a"], subs: [] };
  let n = 0;
  const feed = pagedFeed(tab, async () => { if (++n === 1) throw new Error("lost"); return read([row(n, 8)], "same"); });
  await assert.rejects(feed.more(life)); assert.equal(feed.done, false);
  await feed.more(life); await feed.more(life);
  assert.deepEqual([feed.done, feed.items.length], [true, 2]);
});
test("a known list needs no request", () => assert.equal(fixedFeed([]).done, true));
