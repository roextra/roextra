import assert from "node:assert/strict";
import { load } from "../kit.mjs";
const m = await load(null, { code: `export * from "./features/avatar/look/cost"; export { diffAssets, filterOutfits, catalogUrl, itemLinksText as itemListText, assetIdList, openAllUrls, isOpenableCatalogUrl, scaleLabel } from "./features/avatar/look/text";` });

// Rows shaped like real catalog.roblox.com/v1/catalog/items/details answers (probed 2026-12-15).
const jeans = { id: 1, price: 5, lowestPrice: 5, lowestResalePrice: 0 };                                       // on sale 5
const free = { id: 2, price: 0, lowestPrice: 0, lowestResalePrice: 0, priceStatus: "Free" };                    // really free
const offTorso = { id: 3, isOffSale: true };                                                                    // no price at all
const offZero = { id: 4, price: 0, isOffSale: true, itemRestrictions: [] };                                     // off sale carrying price 0
const hardHat = { id: 5, price: 0, lowestPrice: 900, lowestResalePrice: 900, itemRestrictions: ["Limited"], isOffSale: true };
const cap = { id: 6, price: 7, lowestPrice: 1584, lowestResalePrice: 1584, itemRestrictions: ["Limited"], isOffSale: true };
const limNoListing = { id: 7, price: 0, lowestPrice: 0, lowestResalePrice: 0, itemRestrictions: ["LimitedUnique"], isOffSale: true };
const limShopCheaper = { id: 8, price: 100, lowestResalePrice: 250, itemRestrictions: ["Limited"], isOffSale: false };
const legacyNoStatus = { id: 9 }; // old row: no price, no status

// ── classify ──
assert.deepEqual(m.classify(jeans), { kind: "onsale", price: 5 });
assert.deepEqual(m.classify(free), { kind: "free", price: 0 });
assert.deepEqual(m.classify(offTorso), { kind: "offsale", price: null });
// FAILING-CASE GUARD: an off-sale row with price 0 must never become "free"
assert.deepEqual(m.classify(offZero), { kind: "offsale", price: null });
assert.deepEqual(m.classify(hardHat), { kind: "limited", price: 900 });
// the Roblox shop price of a Limited that is off sale (7) must not be used: resale (1584) is the real cost
assert.deepEqual(m.classify(cap), { kind: "limited", price: 1584 });
assert.deepEqual(m.classify(limNoListing), { kind: "limited", price: null });
assert.deepEqual(m.classify(limShopCheaper), { kind: "limited", price: 100 }); // shop still sells it, cheaper than resale
const soldOut = { id: 10, price: 7, lowestPrice: 0, lowestResalePrice: 0, itemRestrictions: ["Limited"], priceStatus: "No Resellers" };
const unavailable = m.summarizeCost([soldOut], new Map([[10, soldOut]]));
assert.deepEqual([unavailable.total, unavailable.counts.limitedNoPrice, unavailable.exact], [0, 1, false]);
assert.deepEqual(m.classify({ ...soldOut, lowestPrice: 3, lowestResalePrice: 50 }), { kind: "limited", price: 50 });
assert.deepEqual(m.classify(legacyNoStatus), { kind: "offsale", price: null });
assert.deepEqual(m.classify(undefined), { kind: "unknown", price: null });
assert.deepEqual(m.classify({ id: 10, priceStatus: "Off Sale" }), { kind: "offsale", price: null });
assert.deepEqual(m.classify({ id: 11, price: 0, isOffSale: false }), { kind: "free", price: 0 }); // explicit 0 while on sale

// ── summarizeCost ──
const A = (id, typeId = 8) => ({ id, name: "n" + id, assetType: { id: typeId, name: "t" } });
const det = new Map([jeans, free, offTorso, offZero, hardHat, cap, limNoListing, limShopCheaper].map((d) => [d.id, d]));
let s = m.summarizeCost([A(1), A(2), A(3), A(4), A(5), A(6)], det);
assert.equal(s.onSaleTotal, 5);
assert.equal(s.limitedTotal, 900 + 1584);
assert.equal(s.total, 5 + 900 + 1584);
assert.equal(s.counts.free, 1, "only the genuinely free item may count as free");
assert.equal(s.counts.offSale, 2);
assert.equal(s.counts.onSale, 1);
assert.equal(s.counts.limited, 2);
assert.equal(s.exact, false);
assert.equal(m.costLabel(s), "R$ 2,489+");

// unknown ids (item not returned by the catalog) are not free and not priced
s = m.summarizeCost([A(1), A(99)], det);
assert.equal(s.total, 5);
assert.equal(s.counts.unknown, 1);
assert.equal(s.counts.free, 0);
assert.equal(s.exact, false);

// everything priced = exact, no "+"
s = m.summarizeCost([A(1), A(2), A(5)], det);
assert.equal(s.exact, true);
assert.equal(m.costLabel(s), "R$ 905");

// duplicates counted once; body parts (asset types 27-31) ignored
s = m.summarizeCost([A(1), A(1), A(3, 27), A(1, 8)], det);
assert.equal(s.n, 1);
assert.equal(s.total, 5);
assert.equal(s.counts.offSale, 0);

// Limited without any listing is noted, adds nothing, and makes the total a lower bound
s = m.summarizeCost([A(7), A(1)], det);
assert.equal(s.total, 5);
assert.equal(s.counts.limitedNoPrice, 1);
assert.equal(s.exact, false);
assert.match(m.costBreakdown(s), /1 Limited with no listing/);

// nothing priceable: never "R$ 0" (that would read as free)
s = m.summarizeCost([A(3), A(99)], det);
assert.equal(s.total, 0);
assert.equal(m.costLabel(s), "", "nothing priced: no label at all (not \"R$ 0\", not a message)");
assert.equal(m.costLabel(m.summarizeCost([A(2)], det)), "R$ 0", "a genuinely free outfit is R$ 0");

// empty
s = m.summarizeCost([], new Map());
assert.equal(s.total, 0);
assert.equal(s.exact, true);
assert.equal(m.costBreakdown(s), "No priced items");

// ── diff ──
const d = m.diffAssets([A(1), A(2), A(3)], [A(2), A(3), A(4)]);
assert.deepEqual(d.onlyOutfit.map((a) => a.id), [1]);
assert.deepEqual(d.onlyWorn.map((a) => a.id), [4]);
assert.equal(d.shared, 2);
const same = m.diffAssets([A(1)], [A(1)]);
assert.equal(same.onlyOutfit.length + same.onlyWorn.length, 0);

// ── filter ──
const outfits = [{ id: 1, name: "Casual Friday" }, { id: 2, name: "Formal" }, { id: 3, name: "Beach" }];
const items = new Map([[2, [{ id: 555, name: "Black Tuxedo" }]], [3, [{ id: 777, name: "Straw Hat" }]]]);
assert.deepEqual(m.filterOutfits(outfits, "", items).map((o) => o.id), [1, 2, 3]);
assert.deepEqual(m.filterOutfits(outfits, "friday", items).map((o) => o.id), [1]);
assert.deepEqual(m.filterOutfits(outfits, "TUXEDO", items).map((o) => o.id), [2]);
assert.deepEqual(m.filterOutfits(outfits, "777", items).map((o) => o.id), [3]);
assert.deepEqual(m.filterOutfits(outfits, "tuxedo", new Map()).map((o) => o.id), [], "no item match when details are not loaded");
assert.deepEqual(m.filterOutfits(outfits, "nothing-like-this", items), []);

// ── exports ──
assert.equal(m.assetIdList([A(3), A(3), A(4)]), "3\n4");
assert.equal(m.itemListText([{ id: 9, name: "Cap", assetType: { id: 8, name: "Hat" } }]), "Cap [Hat] https://www.roblox.com/catalog/9");
assert.deepEqual(m.openAllUrls([A(1), A(2, 27), A(1), A(3)]), ["https://www.roblox.com/catalog/1", "https://www.roblox.com/catalog/3"]);
assert.equal(m.openAllUrls(Array.from({ length: 40 }, (_, i) => A(i + 1))).length, 25);
assert.equal(m.isOpenableCatalogUrl("https://www.roblox.com/catalog/123"), true);
assert.equal(m.isOpenableCatalogUrl("https://evil.example/catalog/123"), false);
assert.equal(m.isOpenableCatalogUrl("https://www.roblox.com/catalog/123/../../x"), false);
assert.equal(m.isOpenableCatalogUrl("javascript:alert(1)"), false);

// ── scale ──
assert.deepEqual(m.scaleLabel({ height: 1.05, width: 0.9, head: 1, depth: 1, proportion: 0.5, bodyType: 0 }).match(/\d+%/g), ["105%", "90%", "100%", "50%", "0%"]);
assert.match(m.scaleLabel({ height: 1.05 }), /Height 105%/);
assert.equal(m.scaleLabel(null), "");

// ── costBox & gallery outfits.cost gating ──
const { fakePage, later } = await import("../kit.mjs");
{
  const page = fakePage("https://www.roblox.com/users/9/profile"), El = page.body.constructor;
  El.prototype.replaceChildren = function (...k) { for (const x of [...this.kids]) x.remove?.(); this.kids = []; this.append(...k); };
  El.prototype.getRootNode = () => document;
  if (!("dataset" in El.prototype)) Object.defineProperty(El.prototype, "dataset", { get() { return new Proxy(this, { get: (el, k) => el.getAttribute("data-" + String(k).replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())) ?? undefined }); }, configurable: true });
  const stub = {
    "core/lookups": `export const item = async (_l, key) => ({ price: key === "Asset:1" ? 50 : 0, lowestPrice: 50, lowestResalePrice: 0 }), thumb = async () => null;`,
    "ui": `const el = () => document.createElement("div"); export const button = () => ({ el: el(), set() {} }), icon = el, mount = (h) => ({ box: h });`,
    "ui/flow.shared": `const el = () => document.createElement("div"); export const failed = el, skeleton = el, emptyState = el, noMatch = el, swap = async (b, x) => { b.replaceChildren(x); };`,
    "ui/forms.shared": `const el = () => document.createElement("div"); export const searchField = () => ({ el: el(), set() {} });`,
    "ui/window.shared": `export const confirm = async () => true;`,
    "ui/toast.shared": `export const copy = async () => {};`,
    "ui/icons": `export const iCopy = "", iEyeOff = "", iLeft = "";`,
    "features/avatar/public": `export const loadViewer = async () => null;`,
    "features/avatar/api/avatar.shared": `export const outfitPage = async () => ({ data: [{ id: 10, name: "Look" }], next: "" }), getOutfit = async () => ({ id: 10, name: "Look", look: { type: "R15", assets: [{ id: 1, name: "Cap", assetType: { id: 8, name: "Hat" } }], colors: null, scales: null } });`,
  };
  const { panel } = await load("features/avatar/pieces/gallery.ts", { stub });
  const runCase = async (pricesOn, costOn) => {
    const host = document.createElement("div");
    const ctx = { signal: new AbortController().signal, get: (id) => id === "outfits.cost" ? costOn : true };
    const p = panel(ctx, host, { userId: 9, prices: () => pricesOn });
    p.open(10);
    await later(20);
    return host.textContent;
  };
  const bothOn = await runCase(true, true);
  assert.match(bothOn, /R\$\s*50/, "both on: outfit total and item price shown");
  const pricesOnly = await runCase(true, false);
  const costText = (await (async () => {
    const host = document.createElement("div");
    const ctx = { signal: new AbortController().signal, get: (id) => id === "outfits.cost" ? false : true };
    panel(ctx, host, { userId: 9, prices: () => true }).open(10);
    await later(20);
    return { cost: host.querySelector(".cost")?.textContent ?? "", tile: host.querySelector(".tile")?.textContent ?? "" };
  })());
  assert.equal(costText.cost, "", "outfits.cost off: total cost box is empty");
  assert.match(costText.tile, /R\$\s*50/, "profile.prices on: per-item price still shown");
  const bothOff = await runCase(false, true);
  assert.match(bothOff, /Prices are off/, "profile.prices off: prices disabled message shown");
  void pricesOnly;
}

console.log("outfits.test: all passed");
