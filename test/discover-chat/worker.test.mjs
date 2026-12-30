// The worker part, in the real worker shell with a mocked Roblox: the alarm, the checks, clicks on pop-ups, and the DevForum search.
// The two first DevForum tests are ported from test/unit/powersearch.test.mjs with their assertions unchanged (its display rules belong to Power Search).
import assert from "node:assert/strict";
import t from "node:test";
import { event, fakeChrome, fakeRoblox, later, load, startWorker } from "../kit.mjs";

const R = await load("features/discover-chat/search/devforum.ts");
const D = { devforumUrl: R.searchUrl, devforumQueryOk: R.queryOk, DEVFORUM_HOST: "https://devforum.roblox.com", trimDevforum: R.readDevforum, categoryNames: R.categoryNames };
t("DevForum: the route accepts one query shape and builds one URL", () => {
  assert.equal(D.devforumUrl("data store"), "https://devforum.roblox.com/search.json?q=data%20store");
  assert.equal(D.devforumUrl("  a&b=c #bug-reports "), "https://devforum.roblox.com/search.json?q=a%26b%3Dc%20%23bug-reports");
  for (const ok of ["ab", "data store limits", "datastore #bug-reports", "x".repeat(100)]) assert.ok(D.devforumQueryOk(ok), ok);
  for (const bad of ["", " ", "a", "  a ", "x".repeat(101), "a\nb", "a\u0000b", 5, null, undefined, { q: "ab" }, ["ab"]]) assert.ok(!D.devforumQueryOk(bad), String(bad));
  assert.ok(D.devforumUrl("anything").startsWith(D.DEVFORUM_HOST + "/search.json?q="));
  assert.ok(!/[?&]q=[^&]*[&#]/.test(D.devforumUrl("a&b#c")), "typed characters cannot add parameters or a fragment");
});
const topic = (o) => ({ id: 100, title: "DataStore limits", slug: "datastore-limits", category_id: 7, reply_count: 3, last_posted_at: "2026-12-14T12:00:00Z", has_accepted_answer: false, ...o });
t("DevForum: trimming the Discourse answer", () => {
  const raw = { topics: [...Array.from({ length: 30 }, (_, i) => topic({ id: 100 + i, title: `T${i}`, extra: "x".repeat(5000) })), { id: 0, title: "bad" }, { id: 5 }], posts: [{ topic_id: 100, blurb: "first", x: 1 }, { topic_id: 100, blurb: "second post of the same topic" }, { topic_id: 999, blurb: "not a listed topic" }, { topic_id: 101, blurb: "b".repeat(1000) }],
    categories: [{ id: 7, name: "Help and Feedback" }, { id: 8, name: "Unused" }], users: [{ id: 1 }], tags: ["a"] };
  const t2 = D.trimDevforum(raw);
  assert.ok(t2.topics.length > 1 && t2.topics.length < 30, "some, not all"); assert.deepEqual(t2.topics.map((x) => x.id), t2.topics.map((_, i) => 100 + i), "the best ones, in the forum's order"); assert.deepEqual(Object.keys(t2.topics[0]).sort(), ["category_id", "has_accepted_answer", "id", "last_posted_at", "reply_count", "slug", "title"]);
  assert.deepEqual(t2.posts.map((p) => p.topic_id), [100, 101]); assert.equal(t2.posts[0].blurb, "first"); assert.ok(t2.posts[1].blurb.length > 0 && t2.posts[1].blurb.length < 1000, "a snippet, not the whole post");
  assert.deepEqual(t2.categories, [{ id: 7, name: "Help and Feedback" }]);
  assert.deepEqual(Object.keys(t2).sort(), ["categories", "posts", "topics"], "users, tags and the rest are not forwarded");
  // the real search answer has an empty category list: names come from categories.json (sub-categories included)
  const names = D.categoryNames({ category_list: { categories: [{ id: 7, name: "Help and Feedback", subcategory_list: [{ id: 74, name: "Resources" }, { id: 0, name: "bad" }] }, { id: 9, name: "Bug Reports" }, { id: "x", name: "bad" }] } });
  assert.deepEqual(names, [{ id: 7, name: "Help and Feedback" }, { id: 74, name: "Resources" }, { id: 9, name: "Bug Reports" }]);
  assert.deepEqual(D.categoryNames({}), []); assert.deepEqual(D.categoryNames(null), []);
  const viaNames = D.trimDevforum({ topics: [topic({ id: 1, category_id: 74 })], posts: [], categories: [] }, names);
  assert.deepEqual(viaNames.categories, [{ id: 74, name: "Resources" }], "only the categories the topics use, from categories.json");
  assert.equal(D.trimDevforum({ topics: [topic({ id: 1, category_id: 7 })], categories: [{ id: 7, name: "From search" }] }, names).categories[0].name, "From search", "the search answer's own name wins, one entry per id");
  
});
t("DevForum: an answer that is no search answer is an error, nothing found is not", () => {
  for (const bad of [null, "x", {}, { topics: "x" }, { errors: ["no"] }]) assert.equal(R.readDevforum(bad), null);
  assert.deepEqual(R.readDevforum({ posts: [], grouped_search_result: {} }), { topics: [], posts: [], categories: [] });
});

const CODE = `export { worker } from "./features/discover-chat/worker"; export { friendRider } from "./features/discover-chat/notify/rider";`;
const world = { count: 0, dev: () => ({ json: { topics: [topic({ id: 1 })], posts: [] } }) };
const answer = (q) => {
  const u = new URL(q.url);
  if (u.hostname === "devforum.roblox.com") return u.pathname === "/search.json" ? world.dev(q) : { json: { category_list: { categories: [{ id: 7, name: "Help" }] } } };
  if (u.pathname === "/v1/users/authenticated") return { json: { id: 42 } };
  if (u.pathname === "/v1/messages/unread/count") return { json: { count: world.count } };
  if (u.pathname === "/v1/messages") return { json: { collection: Array.from({ length: world.count }, (_, i) => ({ id: i + 1, isRead: false, subject: "Hi", body: "Text", created: new Date().toISOString(), sender: { id: 9, name: "ann", displayName: "Ann" } })) } };
  return { status: 404 };
};
async function start(settings) {
  const c = fakeChrome({ local: settings }), made = [], cleared = [];
  c.alarms.create = async (name, o) => void c.alarms.list.set(name, { name, ...o });
  c.notifications = { onClicked: event(), create: async (id, o) => void made.push({ id, ...o }), clear: async (id) => void cleared.push(id) };
  const asked = fakeRoblox(answer), w = await startWorker(CODE);
  return { c, w, asked, made, cleared };
}

t("the alarm is there only while a check is on, and the check runs from it", async () => {
  const { c, w, asked, made } = await start({});
  const { worker } = w.mod, apply = async (on) => { await c.storage.local.set({ "roxtra.settings": on }); await worker.settings(await w.api.readSettings()); };
  await apply({}); assert.equal(c.alarms.list.has("rx-notify"), false);
  await apply({ "notify.messages": true }); assert.equal(c.alarms.list.get("rx-notify").periodInMinutes, 5);
  await apply({ "notify.friends": true }); assert.equal(c.alarms.list.has("rx-notify"), false, "friends ride on the presence check");
  await worker.alarms["rx-notify"](); assert.equal(asked.length, 0, "all off: no request");
  assert.equal(made.length, 0);
});
t("the alarm asks Roblox who is signed in, notes what is there, and shows only what is new", async () => {
  const { c, w, asked, made } = await start({ "roxtra.settings": { "notify.messages": true } }), run = w.mod.worker.alarms["rx-notify"];
  w.api.login.mark = async () => "mock";
  world.count = 1; await run();
  assert.deepEqual([made.length, c.storage.local.data["rx.nt.msg@42"].ready, asked.every((q) => q.method === "GET")], [0, true, true]);
  world.count = 2; c.storage.local.data["rx.nt.meta"].lastMsgs -= 600_000; await run();
  assert.equal(made.length, 1); assert.match(made[0].title + made[0].message, /Ann/);
});
for (const change of ["streaming", "custom", "off", "quiet", "clock", "unreadable", "between", "logout", "switch back"]) t(`a delayed inbox follows the current settings: ${change}`, async (t) => {
  const on = { "notify.messages": true }, { c, w, made } = await start({ "roxtra.settings": on, "rx.nt.msg@42": { ready: true, count: 0 }, "rx.us.last": 42, "rx.us.mark": { id: 42, c: "mock" } });
  w.api.login.mark = async () => "mock";
  const begun = Promise.withResolvers(), reply = Promise.withResolvers(), time = (hour) => new Date(2026, 11, 15, hour).getTime();
  const clock = t.mock.method(Date, "now", () => time(21));
  const batch = ["between", "logout", "switch back"].includes(change);
  world.count = batch ? 2 : 1;
  fakeRoblox(async (q) => {
    if (new URL(q.url).pathname === "/v1/messages") { begun.resolve(); await reply.promise; }
    return answer(q);
  });
  const local = c.storage.local, save = (patch) => local.set({ "roxtra.settings": { ...on, ...patch } });
  if (change === "clock") await save({ "notify.quiet": true });
  const tick = w.mod.worker.alarms["rx-notify"]();
  await begun.promise;
  if (change === "streaming") await save({ "streamer.preset": "streaming" });
  if (change === "custom") await save({ "streamer.preset": "custom", "streamer.p.chat": true });
  if (change === "off") await save({ "notify.messages": false });
  if (change === "quiet") await save({ "notify.quiet": true, "notify.quietFrom": 21 });
  if (change === "clock") clock.mock.mockImplementation(() => time(22));
  if (change === "unreadable") {
    const get = local.get;
    local.get = async (keys) => { if (keys.includes("roxtra.settings")) throw new Error("read failed"); return get(keys); };
  }
  if (batch) {
    const create = c.notifications.create;
    c.notifications.create = async (...args) => {
      await create(...args);
      if (change === "logout") w.api.login.mark = async () => "";
      else if (change === "switch back") w.api.login.revision = () => 2;
      else await save({ "notify.messages": false });
    };
  }
  reply.resolve();
  assert.equal(await tick, "ok");
  if (batch) assert.equal(made.length, 1);
  else {
    assert.deepEqual(made.map((m) => m.title), ["streaming", "custom"].includes(change) ? ["New message"] : []);
    assert.doesNotMatch(JSON.stringify(made), /Ann|Text/);
  }
});
t("a slow alarm decision cannot undo a later off, and a stale wake clears itself", async () => {
  const { c, w } = await start({ "rx.us.last": 42, "rx.us.mark": { id: 42, c: "mock" } }), { worker } = w.mod;
  w.api.login.mark = async () => "mock";
  const switchTo = async (on) => {
    await c.storage.local.set({ "roxtra.settings": { "notify.messages": on } });
    return worker.settings(await w.api.readSettings());
  };
  const begun = Promise.withResolvers(), reply = Promise.withResolvers(), get = c.alarms.get.bind(c.alarms);
  c.alarms.get = async (name) => { begun.resolve(); await reply.promise; return get(name); };
  const first = switchTo(true); await begun.promise;
  const second = switchTo(false); await later(); reply.resolve();
  await Promise.all([first, second]);
  assert.equal(c.alarms.list.has("rx-notify"), false);
  await c.alarms.create("rx-notify", { periodInMinutes: 5 });
  assert.equal(await worker.alarms["rx-notify"](), "off");
  assert.equal(c.alarms.list.has("rx-notify"), false);
});
t("an old settings read that arrives last cannot restart the alarm", async () => {
  const { c, w } = await start({ "roxtra.settings": { "notify.messages": true } }), { worker } = w.mod;
  const local = c.storage.local, get = local.get, begun = Promise.withResolvers(), reply = Promise.withResolvers();
  local.get = async (keys) => {
    const old = await get(keys);
    local.get = get; begun.resolve(); await reply.promise;
    return old;
  };
  const first = w.api.readSettings().then(worker.settings);
  await begun.promise;
  await local.set({ "roxtra.settings": {} }); await worker.settings(await w.api.readSettings());
  reply.resolve(); await first;
  assert.equal(c.alarms.list.has("rx-notify"), false);
});
t("another login is tried during a check and the old one is back at once: nothing saved, no pause", async () => { // breaks if the checks do not hear of the accounts area's swaps
  const { c, w, made } = await start({ "roxtra.settings": { "notify.messages": true } }), run = w.mod.worker.alarms["rx-notify"], d = c.storage.local.data; let turn = 0, expired = false;
  Object.assign(w.api.login, { mark: async () => "mine", revision: () => turn });
  world.count = 1; await run(); const was = JSON.stringify(d["rx.nt.msg@42"]);
  fakeRoblox((q) => { if (!q.url.includes("/unread/count")) return answer(q); turn += 2; return expired ? { status: 401 } : answer(q); });
  for (expired of [false, true]) {
    world.count = 3; d["rx.nt.meta"].lastMsgs -= 600_000; const before = turn; await run();
    assert.ok(turn > before, "asked"); assert.equal(JSON.stringify(d["rx.nt.msg@42"]), was); assert.equal(made.length, 0); assert.deepEqual([d["rx.nt.meta"].backoffUntil, d["rx.nt.meta"].pause ?? {}], [0, {}]);
  }
});
t("item alerts: no alarm while nothing is watched, none for another account's list, one check while the account is unknown", async () => {
  const { c, w } = await start({ "roxtra.settings": { "notify.items": true }, "rx.nt.items@7": [{ id: 5, type: "Asset", name: "Theirs", target: null, added: 1 }] }), { worker } = w.mod, on = () => c.alarms.list.has("rx-notify");
  w.api.login.mark = async () => "mock-login";
  await worker.changed.run([]); assert.equal(on(), true, "nobody knows the account yet: one check finds out");
  await worker.alarms["rx-notify"](); assert.equal(on(), false, "account 42 watches nothing");
  c.storage.local.data["rx.nt.items@42"] = [{ id: 6, type: "Asset", name: "Mine", target: null, added: 1 }]; await worker.changed.run([]); assert.equal(on(), true);
  delete c.storage.local.data["rx.nt.items@42"]; await worker.changed.run([]); assert.equal(on(), false);
  c.storage.local.data["rx.nt.creators@42"] = [{ id: 8, type: "User", name: "Maker", added: 1 }]; await worker.changed.run([]); assert.equal(on(), true, "a watched creator is enough");
  assert.ok(worker.changed.keys.includes("rx.nt.items") && worker.changed.keys.includes("rx.nt.creators"));
});
t("friends: chosen and pinned ones are asked about, and who starts a game is logged and shown", async () => {
  const { c, w, made } = await start({ "roxtra.settings": { "notify.friends": true }, "rx.us.last": 42, "rx.us.mark": { id: 42, c: "mock" }, "rx.nt.friends@42": [5], "roxtra.friends.pins@42": [6] }), rider = w.mod.friendRider(() => async () => ({ data: [{ id: 5, name: "ann", displayName: "Ann" }] }));
  w.api.login.mark = async () => "mock";
  const get = (id) => ({ "notify.friends": true, "notify.friendsPinned": true, "notify.friendEvents": "game", "streamer.preset": "off" })[id] ?? false, ids = await rider.ids(42, get);
  assert.deepEqual([ids, rider.wants(get), rider.wants(() => false), [...rider.keys]], [[5, 6], true, false, ["rx.nt.friends", "roxtra.friends.pins"]]);
  const seen = (type, now) => rider.handle({ answer: { userPresences: [{ userId: 5, userPresenceType: type, rootPlaceId: 9, placeId: 9, lastLocation: "Doors" }] }, ids, uid: 42, now, get });
  const now = Date.now(); await seen(0, now); assert.equal(made.length, 0); await seen(2, now + 60_000);
  assert.equal(made.length, 1); assert.match(made[0].title + made[0].message, /Ann.*Doors/); assert.equal(c.storage.local.data["rx.nt.log@42"].length, 1);
});
for (const change of ["login", "pins", "events", "off", "mask"]) t(`a delayed friend name lookup respects a change to ${change}`, async () => {
  const { w, made } = await start({ "roxtra.settings": { "notify.friends": true }, "rx.us.last": 42, "rx.us.mark": { id: 42, c: "mock" }, "rx.nt.pres@42": { 5: { t: 0, k: "" } } });
  w.api.login.mark = async () => "mock";
  const begun = Promise.withResolvers(), reply = Promise.withResolvers();
  const rider = w.mod.friendRider(() => async () => { begun.resolve(); return reply.promise; });
  const initial = { "notify.friends": true, "notify.friendEvents": "both" };
  await chrome.storage.local.set({ "roxtra.settings": initial });
  const { get } = await w.api.readSettings();
  const tick = rider.handle({ answer: { userPresences: [{ userId: 5, userPresenceType: change === "events" ? 1 : 2, lastLocation: "Doors" }] }, ids: [5], uid: 42, now: Date.now(), get });
  await begun.promise;
  const updates = { pins: { "notify.friendsPinned": false }, events: { "notify.friendEvents": "game" }, off: { "notify.friends": false }, mask: { "streamer.preset": "streaming" } };
  if (change === "login") w.api.login.mark = async () => "other";
  else await chrome.storage.local.set({ "roxtra.settings": { ...initial, ...updates[change] } });
  reply.resolve({ data: [{ id: 5, name: "Ann" }] });
  await tick;
  assert.deepEqual(made.map((n) => n.title), change === "mask" ? ["Friend activity"] : []);
  assert.doesNotMatch(JSON.stringify(made), /Ann|Doors/);
});
t("friends are connected: with both real workers a pinned friend starts the shared presence check, and nothing of 0.8.0's own alarm", async () => {
  const { c } = await start({ "roxtra.settings": { "notify.friends": true, "notify.friendsPinned": true } });
  const w = await startWorker(`import { worker as mine } from "./features/discover-chat/worker"; import { worker as servers } from "./features/servers/worker"; export const worker = [mine, servers];`);
  w.api.login.mark = async () => "mock-login";
  assert.equal(await globalThis.__rxPlaytime.runTick({ now: Date.now() }), "off", "nobody chosen");
  assert.equal(c.alarms.list.has("rx-playtime"), false);
  await w.as((api) => api.updateFor(42, ["roxtra.friends.pins"], () => ({ "roxtra.friends.pins": [6] }))); await later(50);
  assert.deepEqual([c.alarms.list.has("rx-playtime"), c.alarms.list.has("rx-notify")], [true, false]);
});
t("a click on our pop-up opens its page, a click on another one does nothing", async () => {
  const { c, cleared } = await start({}), { noteId } = await load("features/discover-chat/notify/model.ts");
  c.notifications.onClicked.fire("somebody-else:1"); assert.deepEqual(c.tabs.opened, []);
  const id = noteId("t", 5, 1); c.notifications.onClicked.fire(id); await later();
  assert.deepEqual([c.tabs.opened, cleared], [["https://www.roblox.com/trades"], [id]]);
});
t("DevForum search: no cookies, one host, refused senders and texts, errors as a sentence", async () => {
  const { w, asked } = await start({}), M = "rx-devforum-search";
  const ok = await w.send(M, "data store"); assert.equal(ok.ok, true); assert.deepEqual(ok.value?.categories ?? ok.data?.categories, [{ id: 7, name: "Help" }]);
  assert.ok(asked.length && asked.every((q) => q.credentials === "omit" && q.url.startsWith("https://devforum.roblox.com/")));
  const before = asked.length;
  assert.notEqual((await w.send(M, "a"))?.ok, true); assert.notEqual((await w.send(M, "data", { id: "other", url: "https://evil.example/" }))?.ok, true);
  assert.equal(asked.length, before, "refused before any request");
  const said = async (dev) => { world.dev = dev; const r = await w.send(M, "data"); assert.equal(r.ok, false); return r.error; };
  assert.match(await said(() => ({ status: 429 })), /slow down/i, "catalog-buying/search/sources.ts looks for these words");
  const odd = await said(() => ({ json: { errors: [] } })), big = await said(() => ({ text: JSON.stringify({ topics: [], x: "x".repeat(12_000_000) }) }));
  for (const s of [odd, big]) { assert.match(s, /DevForum/); assert.doesNotMatch(s, /slow down/i); } assert.notEqual(big, odd, "too big has its own sentence");
});
