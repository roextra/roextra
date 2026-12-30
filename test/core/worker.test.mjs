// The worker's frame. What breaks: a web page gives orders, the worker wakes for nothing, an update interrupts something.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { rel } from "../../build/plugins.mjs";
import { pageTables, scan, settingsTables } from "../../build/tables.mjs";
import { event, fakeChrome, fakeRoblox, later, load, ROBLOX_TAB, startWorker } from "../kit.mjs";

const page = (over) => ({ ...ROBLOX_TAB, ...over }), own = "chrome-extension://roxtra-test/options/";
let chrome;
beforeEach(() => { delete globalThis.document; chrome = fakeChrome(); });

test("who may ask: checked before anything else runs", async () => {
  const { mod, send } = await startWorker(`import { answer, message } from "./core/worker"; export const ran = [];
    const m = (from) => answer(message("m-" + (typeof from === "string" ? from : "own")!, { from, input: (v) => { ran.push(v); return v ?? null; } }), (v) => v);
    export const worker = { on: [m("roblox"), m("extension"), m("frame"), m("any"), m((s) => s.url === "https://create.roblox.com/x")] };`);
  const who = {
    site: page(), siteFrame: page({ frameId: 3 }), create: page({ url: "https://create.roblox.com/x" }), lookalike: page({ url: "https://www.roblox.com.evil.test/" }), other: page({ id: "someone-else" }), noUrl: page({ url: undefined }),
    tab: page({ url: own + "options.html" }), popup: { id: "roxtra-test", url: own + "popup.html" }, framed: page({ url: own + "switcher.html", frameId: 4 }), otherPopup: { id: "roxtra-test", url: "https://www.roblox.com/" },
  };
  const want = { site: "roblox any", siteFrame: "", create: "own", lookalike: "", other: "", noUrl: "", tab: "extension any", popup: "extension any", framed: "frame", otherPopup: "" };
  for (const [name, sender] of Object.entries(who)) {
    const got = [];
    for (const kind of ["roblox", "extension", "frame", "any", "own"]) if ((await send("m-" + kind, 1, sender)).ok) got.push(kind);
    assert.equal(got.join(" "), want[name], name);
  }
  mod.ran.length = 0; await send("m-roblox", 1, who.siteFrame);
  assert.deepEqual(mod.ran, [], "a refused sender's data is not even read");
  assert.equal(await send("unknown", 1), undefined);
  assert.deepEqual(await send("m-any", null), { ok: false, error: "Not readable" });
});

test("a tab that floods is held back, others are not", async (c) => {
  const { send } = await startWorker(`import { answer, message } from "./core/worker"; export const worker = { on: [answer(message("x", { from: "roblox", input: () => undefined, limit: [3, 40] }), () => 1)] };`);
  const go = async (tab, n) => { let ok = 0; for (let i = 0; i < n; i++) ok += (await send("x", 0, page({ tab: { id: tab } }))).ok; return ok; };
  c.mock.timers.enable({ apis: ["Date"], now: Date.now() }); // our own clock: on a busy PC ten questions alone took longer than 40 ms
  assert.deepEqual([await go(1, 10), await go(2, 2)], [3, 2]);
  c.mock.timers.tick(50);
  assert.equal(await go(1, 5), 1);
});

test("errors reach the asker; one broken module does not stop the others; two answers for one name fail at once", async () => {
  const { send, mod } = await startWorker(`import { answer, message } from "./core/worker"; const m = (n) => message(n, { from: "any", input: () => undefined }); export const seen = [];
    export const worker = [{ top() { throw new Error("top"); }, started() { throw new Error("start"); }, settings() { throw new Error("settings"); } },
      { on: [answer(m("bad"), async () => { throw new Error("No such item"); })], started: (why) => { seen.push(why); }, settings: (s) => { seen.push(s.get("games.badges")); }, alarms: { a: () => { seen.push("alarm"); } }, changed: { keys: ["rx.k"], run: (k) => { seen.push(...k); } } }];`);
  assert.deepEqual(await send("bad"), { ok: false, error: "No such item" });
  chrome.runtime.onInstalled.fire({ reason: "update" }); await later(5);
  chrome.alarms.onAlarm.fire({ name: "a" }); chrome.alarms.onAlarm.fire({ name: "toString" });
  await send("rx-changed", ["rx.k@55", "rx.other"], page({ url: own + "options.html" }));
  assert.deepEqual(mod.seen, ["update", true, "alarm", "rx.k"]);
  assert.equal((await send("rx-changed", ["rx.k"])).ok, false, "only our own pages may say so");
  await assert.rejects(startWorker(`import { answer, message } from "./core/worker"; const a = answer(message("twice", { from: "any", input: () => undefined }), () => {}); export const worker = [{ on: [a] }, { on: [a] }];`), /Two answers/);
});

test("the foundation part: menus follow the setting, copy goes to the right tab, pages open", async () => {
  const { send } = await startWorker(), items = () => chrome.contextMenus.items.map((i) => i.title), click = async (info) => { chrome.tabs.sent.length = 0; chrome.contextMenus.onClicked.fire(info, { id: 7 }); await later(); return chrome.tabs.sent[0]; };
  chrome.runtime.onInstalled.fire({ reason: "install" }); await later(10);
  assert.match(chrome.tabs.opened.join(), /^chrome-extension:[^,]*options\.html$/, "a new install opens the settings, once"); // a release build: openOptionsPage()
  assert.deepEqual(items(), ["Copy ID", "Copy clean link", "Copy this page's ID", "Copy universe ID", "Copy universe ID"]);
  const pageUrl = "https://www.roblox.com/home";
  assert.deepEqual(await click({ menuItemId: "rx-copy-id", pageUrl, linkUrl: "https://www.roblox.com/de/catalog/12/x?ref=1" }), [7, { type: "rx-copy", data: { text: "12", what: "ID" } }, { frameId: 0 }]);
  assert.deepEqual((await click({ menuItemId: "rx-copy-link", pageUrl, linkUrl: "https://www.roblox.com/groups/5/x?a=b#c" }))[1].data, { text: "https://www.roblox.com/communities/5", what: "Link" });
  assert.deepEqual((await click({ menuItemId: "rx-copy-page-universe", pageUrl: "https://www.roblox.com/games/1818/x" }))[1].data, { universeOf: 1818 });
  for (const bad of [{ menuItemId: "rx-copy-universe", pageUrl, linkUrl: "https://www.roblox.com/catalog/12" }, { menuItemId: "rx-copy-id", pageUrl: "https://evil.test/", linkUrl: "https://www.roblox.com/catalog/12" },
    { menuItemId: "rx-copy-id", pageUrl, frameUrl: "https://evil.test/", linkUrl: "https://www.roblox.com/catalog/12" }, { menuItemId: "rx-copy-id", pageUrl, linkUrl: "https://www.roblox.com/home" }]) assert.equal(await click(bad), undefined);
  await send("rx-save-settings", { patch: { "ui.contextMenu": false } }); await later(5);
  assert.deepEqual(items(), []);
  chrome.tabs.opened.length = 0;
  await send("rx-open-page", { page: "options", q: "a&b=" + "c".repeat(200) }); await send("rx-open-page", { page: "playtime" }); await send("rx-open-page", { page: "options" });
  assert.deepEqual(chrome.tabs.opened, [`${own}options.html?q=a%26b%3D${"c".repeat(76)}`, own + "playtime.html", "options"]);
  assert.equal((await send("rx-open-page", { page: "https://evil.test" })).ok, false);
});

test("a Firefox background page neither schedules nor handles Chromium update alarms", async () => {
  const { startUpdater } = await load("core/worker/updates.ts");
  chrome.runtime.getManifest = () => ({ background: { scripts: ["background.js"], service_worker: null } }); // Firefox fills in what is missing
  chrome.management = { getSelf: async () => ({ installType: "development" }) };
  startUpdater(async () => false);
  chrome.runtime.onInstalled.fire({}); chrome.runtime.onStartup.fire(); await later();
  assert.equal(chrome.alarms.list.size, 0);
  assert.equal(chrome.alarms.onAlarm.size(), 0);
});

test("the updater restarts only for a newer version, when nothing is open or running", async () => {
  const { startUpdater } = await load("core/worker/updates.ts");
  let busy = false, windows = [], disk = { name: "RoExtra", version: "0.8.1" }, active = [];
  globalThis.clients = { matchAll: async () => windows }; globalThis.fetch = async () => ({ json: async () => disk });
  chrome.management = { getSelf: async () => ({ installType: "normal" }) }; chrome.tabs.query = async () => active;
  chrome.runtime.getManifest = () => ({ name: "RoExtra", version: "0.8.0", background: { service_worker: "background.js" } });
  startUpdater(async () => busy);
  const tick = async () => { const n = chrome.runtime.reloads; chrome.alarms.onAlarm.fire({ name: "roxtra.release" }); await later(3); return chrome.runtime.reloads - n; };
  chrome.runtime.onInstalled.fire({}); await later();
  assert.equal(chrome.alarms.list.size, 0, "a store install updates by itself");
  chrome.management.getSelf = async () => ({ installType: "development" }); chrome.runtime.onStartup.fire(); await later();
  assert.equal(chrome.alarms.list.get("roxtra.release").periodInMinutes, 15);
  assert.equal(await tick(), 1);
  const session = chrome.storage.session.data;
  for (const [on, off] of [[() => busy = true, () => busy = false], [() => windows = [1], () => windows = []], [() => active = [1], () => active = []], [() => session["rx.accounts.key"] = 1, () => delete session["rx.accounts.key"]],
    [() => session["rx.accounts.pending"] = 1, () => delete session["rx.accounts.pending"]], [() => disk.version = "0.8.0", () => disk.version = "0.10.0"], [() => disk.version = "junk", () => disk.version = "0.8.0.1"], [() => disk.name = "Other", () => disk.name = "RoExtra"]]) {
    on(); assert.equal(await tick(), 0, String(on)); off(); assert.equal(await tick(), 1, String(off));
  }
});

function watchWake() {
  const live = [], reads = [], asked = fakeRoblox(() => "lost");
  const spy = (path, real = {}) => new Proxy(real, { get(t, k) { if (typeof k !== "string") return t[k]; if (k.startsWith("on") && !(k in t)) t[k] = event(); if (k.startsWith("on")) return { ...t[k], addListener: (f) => { live.push(`${path}.${k}`); t[k].addListener(f); } }; return t[k] ?? (async () => undefined); } });
  for (const area of ["local", "session"]) for (const method of ["get", "getKeys"]) {
    const read = chrome.storage[area][method];
    chrome.storage[area][method] = (key) => { reads.push([area, method, key]); return read(key); };
  }
  for (const k of ["runtime", "alarms", "contextMenus", "tabs", "storage"]) chrome[k] = spy(k, chrome[k]);
  for (const k of ["cookies", "webNavigation", "notifications", "windows", "permissions"]) chrome[k] = spy(k);
  return { live, reads, asked };
}

const foundation = ["alarms.onAlarm", "contextMenus.onClicked", "runtime.onConnect", "runtime.onInstalled", "runtime.onMessage", "runtime.onStartup"];
test("the shell and foundation alone wake without reads", async () => {
  const { live, reads, asked } = watchWake();
  await startWorker(); await later(5);
  assert.deepEqual(live.sort(), foundation);
  assert.deepEqual(reads, []);
  assert.deepEqual(asked, []);
});

test("a full Chrome worker wake only checks for interrupted account changes", async (c) => {
  const warn = c.mock.method(console, "warn", () => {}); // a crashed start is only written there
  chrome.runtime.getManifest = () => ({ name: "RoExtra", version: "0.8.0", background: { service_worker: "background.js" } });
  const { workers } = await scan(await settingsTables(), await pageTables());
  const imports = workers.map((file, i) => `import { worker as w${i} } from "./${rel(file)}";`).join("\n");
  const modules = imports + `export const MODULES = [${workers.map((_, i) => "w" + i)}], PARTS = [];`;
  const { live, reads, asked } = watchWake();
  await load("core/worker/main.ts", { worker: true, extra: { "rx:worker": modules } });
  await navigator.locks.request("rx.login", () => {}); // behind the accounts repair check
  await later(5); // include work queued by the first turn, as in the foundation check
  assert.deepEqual(warn.mock.calls.map((w) => w.arguments), []);
  assert.deepEqual(live.sort(), [...foundation, "alarms.onAlarm", "runtime.onInstalled", "runtime.onStartup", // updater
    "notifications.onClicked", "permissions.onAdded", "permissions.onRemoved", "webNavigation.onBeforeNavigate"].sort());
  assert.deepEqual(reads, [["local", "get", ["rx.accounts.restore", "rx.accounts.back"]]]);
  assert.deepEqual(asked, []);
});

test("who is signed in: kept only for the same login, never during a swap, and not guessed after a restart", async () => {
  const { api } = await startWorker(`export const worker = {};`), life = new AbortController();
  let mark = "A", id = 5, rev = 0;
  api.login.mark = async () => mark; api.login.revision = () => rev;
  let asked = fakeRoblox(() => id ? { json: { id } } : { status: 401 });
  assert.deepEqual([await api.account(life), await api.account(life), asked.length], [5, 5, 1]);
  await api.remember(5);
  assert.deepEqual(chrome.storage.local.data, { "rx.us.last": 5, "rx.us.users": [5], "rx.us.mark": { id: 5, c: "A" } });
  assert.equal(await api.known(), 5);
  mark = "B"; id = 6;
  assert.equal(await api.known(), null, "someone else signed in: the hint is not used");
  assert.equal(await api.account(life), 6);
  mark = null;
  await assert.rejects(api.account(life), { status: 0 });
  mark = ""; id = 0;
  await assert.rejects(api.account(life), { status: 401 });
  assert.equal(await api.whoIs(life), null);
  mark = "C"; id = 7; asked = fakeRoblox(() => { rev++; return { json: { id: 7 } }; });
  await assert.rejects(api.account(life), { status: 0 });
  assert.equal(chrome.storage.session.data["rx.pt.uid"], undefined, "an answer from before a swap is not kept");
});
