// Hover card rules: which links open one, and where it may stand. Breaks if a card could cover Roblox's own card (its Join button), leave the
// window, open for a link that is no profile (someone's trade window, inventory or friends), for whom the page itself belongs to or inside our own lists of communities, or if our link rule and communities' own drift apart.
import assert from "node:assert/strict";
import test from "node:test";
import { load, fakePage, later } from "../kit.mjs";

const { whoIn, placeFor, meets, groupIdOf } = await load("", { code: `export * from "./features/home-friends/peek/rules.ts"; export { groupIdOf } from "./features/communities/public.ts"` });
const o = { groups: true, ours: false, page: "/home" };

test("links", () => {
  for (const [href, id] of [["https://www.roblox.com/users/5/profile", 5], ["/users/5", 5], ["/users/7/profile#x", 7], ["/de/users/8/profile?a=1", 8]]) assert.deepEqual(whoIn(href, o), { kind: "player", id }, href);
  for (const href of ["/users/friends", "/users/0/profile", "/users/5x/profile", "", null, "/communities/configure?id=5", "/users/99999999999999999/profile", "/users/5/trade", "/users/5/inventory", "/users/5/favorites#!/places", "https://www.roblox.com/users/5/friends?tab=1", "/login?next=/users/5/profile"]) assert.equal(whoIn(href, o), null, String(href));
  for (const href of ["https://www.roblox.com/communities/123/Some-Name", "/communities/45", "/groups/7/x#!/about", "/de/communities/8?x=1", "/communities", "/communities/abc", "/communities/0", "", "/login?next=/communities/5", "/x#/groups/5", "https://evil.com/communities/5", "https://create.roblox.com/communities/9"]) assert.equal(whoIn(href, o)?.id ?? null, groupIdOf(href), href);
  assert.equal(whoIn("/communities/45", { ...o, groups: false }), null, "switched off");
  assert.equal(whoIn("/communities/45", { ...o, ours: true }), null, "not in our own lists");
  assert.equal(whoIn("/communities/45/name", { ...o, page: "/communities/45/about" }), null, "not on its own page");
  assert.deepEqual(whoIn("/users/5/profile", { ...o, ours: true, groups: false }), { kind: "player", id: 5 }, "players also in our own lists");
  for (const page of ["/users/5/profile", "/users/5/friends", "/de/users/5/inventory"]) assert.deepEqual([whoIn("/users/5/profile", { ...o, page }), whoIn("/users/5/profile", { ...o, ours: true, page }), whoIn("/users/55/profile", { ...o, ours: true, page })?.id], [null, null, 55], `on ${page}`);
});

const box = (left, top, w, h) => ({ left, top, right: left + w, bottom: top + h }), size = { w: 320, h: 300 }, view = { w: 1280, h: 900 };
const at = (link, taken = [], v = view) => { const s = placeFor(link, size, v, taken); return s && box(s.left, s.top, size.w, size.h); };
const inView = (b, v = view) => b.left >= 8 && b.top >= 8 && b.right <= v.w - 8 && b.bottom <= v.h - 8;

test("place", () => {
  const link = box(200, 200, 90, 90);
  assert.deepEqual(at(link), box(200, 298, 320, 300), "right below");
  assert.equal(at(box(200, 700, 90, 90)).bottom, 692, "above when there is no room below");
  assert.ok(inView(at(box(1230, 200, 40, 40))), "never past the edge");
  const join = box(180, 295, 240, 200), beside = at(link, [join]);
  assert.ok(!meets(beside, join) && inView(beside) && beside.left >= join.right, "beside Roblox's card");
  const right = box(1000, 295, 270, 200), left = at(box(1100, 200, 90, 90), [right]);
  assert.ok(!meets(left, right) && inView(left) && left.right <= right.left, "left of it at the right edge");
  assert.equal(at(link, [box(0, 0, 1280, 900)]), null, "no free place: no card");
});

test("random windows: a card never covers Roblox's and never leaves the window", () => {
  let seed = 7; const r = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 4000; i++) {
    const v = { w: 700 + r(1300), h: 500 + r(900) }, link = box(r(v.w - 90), r(v.h - 90), 90, 90), taken = Array.from({ length: r(3) }, () => box(r(v.w), r(v.h), 40 + r(400), 40 + r(400))), s = at(link, taken, v);
    if (!s) { assert.ok(taken.length); continue; }
    assert.ok(inView(s, v), JSON.stringify([v, link, s])); for (const t of taken) assert.ok(!meets(s, t), JSON.stringify([v, link, t, s]));
  }
});

test("a player link survives delayed details and closing drops old work", async () => {
  const page = fakePage(), link = page.el("a"), P = Object.getPrototypeOf(link);
  page.body.append(link);
  Object.assign(P, { replaceChildren(...els) { this.textContent = ""; this.append(...els); }, showPopover() {}, getBoundingClientRect: () => ({ ...box(50, 50, 30, 30), width: 30, height: 30 }) });
  globalThis.cancelAnimationFrame = clearTimeout;
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  globalThis.getComputedStyle = () => ({ position: "static" });
  globalThis.innerHeight = 900;
  let release;
  globalThis.__me = new Promise((r) => { release = r; });
  globalThis.__calls = [];
  const { makeCard } = await load("features/home-friends/peek/card.ts", { stub: {
    "ui": `export const button = ({ label, href }) => { const el = document.createElement("a"); el.setAttribute("href", href); el.textContent = label; return { el }; }, enter = async () => {}, exit = enter, mount = (box) => ({ box }), mask = (e) => e, tip = mask;`,
    "ui/flow.shared": "export const badge = 0, skeleton = () => document.createElement('div'), swap = (box, el) => box.replaceChildren(el);",
    "core/net": "export const whoIs = () => globalThis.__me;",
    "core/lookups": "export const person = async () => null, thumb = async () => null;",
    "features/avatar/public": "export const colorList = 0, isShowcaseAsset = 0, outfitsPanel = 0, wornLook = async () => null;",
    "features/communities/public": "export const groupIcon = 0, loadGroup = 0;",
    "features/profile/public": "export const bannedPicture = 0, readStatus = 0;",
    "features/home-friends/data/api.shared": "export const presences = async () => new Map();",
    "features/home-friends/data/facts.shared": "export const factsOf = () => null, loadCache = () => null, lookUp = async (life) => __calls.push(life.signal.aborted);",
    "features/home-friends/data/saved.shared": "export const readCats = async () => null;",
    "features/home-friends/data/tagrules.shared": "export const computeTags = () => [];",
  } });
  const c = makeCard({ signal: new AbortController().signal, page: { name: "profile" }, get: () => false }, ".native", () => false, () => {});
  c.host.dataset = {};
  c.open(link, { kind: "player", id: 18 });
  const a = c.host.querySelector("a");
  document.documentElement.clientWidth = 1280;
  Object.assign(c.host.querySelector(".card"), { offsetWidth: 320, offsetHeight: 300 });
  const join = page.el("div", { class: "native" });
  join.getBoundingClientRect = () => ({ ...box(0, 0, 1280, 900), width: 1280, height: 900 });
  page.body.append(join);
  c.open(link, { kind: "player", id: 18 });
  assert.equal(c.host.style.visibility, "hidden", "an actual native overlay still takes precedence");
  c.close(); release(null); await later(10);
  assert.equal(a?.getAttribute("href"), "https://www.roblox.com/users/18/profile");
  assert.equal(__calls.includes(true), false, "no lookup started after close");
  c.gone();
});
