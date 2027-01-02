// Delayed storage, identity, game and weekly answers. No browser or network.
import assert from "node:assert/strict";
import test from "node:test";
import { fakeChrome, fakePage, later, load } from "../kit.mjs";

const day = new Date().toLocaleDateString("sv"), key = "rx.pt.m." + day.slice(0, 7) + "@42";
const initial = () => ({ [key]: { [day]: { 99: 16 } }, "rx.pt.games@42": { 99: { rp: 11, p: [11] } } });
const stub = {
  "features/servers/public": 'export * from "./features/servers/playtime/model"; export const openPlaytime = null;',
  "features/foundation/public": "export const openPage = {};",
  "core/net": "export const whoIs = async () => 42, viewer = () => 42, read = () => globalThis.week, freshViewer = () => { throw new Error('only the worker asks who is logged in'); };",
  ui: `export const mask = el => el, mount = box => ({ box, signal: new AbortController().signal }), tip = (el, _, text) => { el.title = text; },
    button = () => ({el:document.createElement('button'), set() {}}), iconButton = button, real = () => false, oops = () => {};`,
  "ui/flow.shared": `export const rollingNumber = (value) => { const el = document.createElement("b"); el.textContent = value; return { el, set: o => { el.textContent = o.value; } }; },
    badge = () => null, skeleton = () => document.createElement('div'), failed = skeleton, emptyState = skeleton, reorder = (_, run) => run(),
    segments = o => { globalThis.range = o; return {el:skeleton()}; }, tabs = o => { globalThis.tabs = o; return {el:o.panel("top")}; }, swap = (el, child) => el.append(child);`,
  "ui/toast.shared": "export const toast = () => {};",
};
async function answerAsWorker() {
  const { signedInAccount, eraseAccount } = await load("features/servers/playtime/tracker.ts", { stub: { "core/worker": `
    export class ApiError extends Error {}
    export const forget = 0, known = 0, login = 0, read = 0, remember = 0;
    export const account = ({ signal }) => new Promise((ok, no) => { globalThis.identity.promise.then(ok, no); signal.addEventListener("abort", () => no(signal.reason)); });` } });
  const answers = { "rx-playtime-who": () => signedInAccount(), "rx-playtime-delete": eraseAccount };
  chrome.runtime.sendMessage = async ({ type, data }) => answers[type]?.(data).then((value) => ({ ok: true, value }), (e) => ({ ok: false, error: String(e) }));
}
function page() {
  const p = fakePage("chrome-extension://roxtra-test/options/playtime.html"), make = document.createElement;
  globalThis.parent = globalThis;
  document.createElement = tag => Object.assign(Object.defineProperty(make(tag), "id", { get() { return this.getAttribute("id"); }, set(v) { this.setAttribute("id", v); } }), { dataset: {}, toggleAttribute(k, v) { if (v) this.setAttribute(k, ""); else this.removeAttribute(k); },
    replaceChildren(...kids) { this.textContent = ""; this.append(...kids); } });
  return p;
}

test("both Home strips forget deleted totals, even with older reads and names still pending", async () => {
  const { storage } = fakeChrome({ local: initial() }), { body } = page();
  globalThis.names = Promise.withResolvers();
  const { start } = await load("features/home-friends/home/playtime.feature.ts", { stub: { ...stub,
    "features/home-friends/data/api.shared": "export const games = () => globalThis.names.promise;",
    "features/home-friends/home/box": "export const homeBox = (_, host) => document.body.append(host);",
  } });
  const ctx = { signal: new AbortController().signal, undo() {}, near: (_, run) => run(), again: run => run() };
  await Promise.all([start(ctx), start(ctx)]);
  assert.equal(body.children.length, 2); assert.match(body.textContent, /16/);
  const held = Promise.withResolvers(), get = storage.local.get;
  storage.local.get = async keys => { const snap = await get(keys); await held.promise; return snap; };
  await storage.local.set({ [key]: { [day]: { 99: 20 } } });
  storage.local.get = get;
  await storage.local.remove(key); await later();
  held.resolve(); names.resolve(new Map([[99, { name: "Old title" }]])); await later();
  assert.doesNotMatch(body.textContent, /16|20|Old title/);
  await storage.local.set({ [key]: { [day]: { 33: 8 } } }); await later();
  assert.equal(body.children.length, 2); assert.match(body.textContent, /8/); assert.doesNotMatch(body.textContent, /Old title/);
});

for (const slowRead of [false, true]) test("local chip while waiting for " + (slowRead ? "weekly reply after a slow read" : "metadata"), async () => {
  const { storage } = fakeChrome({ local: initial() }), { body, el } = page();
  const { start } = await load("features/servers/playtime/chip.feature.ts", { stub });
  const meta = Promise.withResolvers(), weekly = Promise.withResolvers(), title = el("div", { class: "game-title-container" }), spot = el("div", {id:"rx-ov-pt"});
  body.append(title);
  let back, delay, arrive, watch, overview = true;
  const held = Promise.withResolvers(), get = storage.local.get;
  if (slowRead) storage.local.get = async keys => { await held.promise; return get(keys); };
  globalThis.week = weekly.promise;
  const started = start({ page: { id: 11 }, signal: new AbortController().signal, get: () => overview, watch: (_, run) => { watch = run; },
    back: (_, run) => { back = run; }, find: () => meta.promise, on() {}, undo() {}, after: (_, run) => { delay = run; return () => {}; },
    place: (host, {at}) => { (typeof at === "function" ? at() : document.querySelector(at))?.append(host); return async () => host.remove(); },
    each: (_, run) => { arrive = run; } });
  await later(); delay?.(); await later();
  if (!slowRead) assert.match(title.textContent, /Played 16m/);
  body.append(spot); arrive?.(spot); meta.resolve(el("div", { "data-universe-id": 99 })); await later();
  held.resolve(); await later();
  assert.match(spot.textContent, /Played 16m/);
  weekly.resolve(36); await started; assert.match(spot.textContent, /Played 36m this week/);
  overview = false; watch(); await later(); assert.match(title.textContent, /Played 36m/);
  assert.equal(body.querySelectorAll("#rx-playtime-chip").length, 1);
  globalThis.week = Promise.reject(new Error("unavailable"));
  back(); await later(); assert.match(title.textContent, /Played 36m/);
  await storage.local.remove(key); globalThis.week = Promise.resolve(null);
  back(); await later(); assert.doesNotMatch(body.textContent, /Played/);
});

test("slow identity leaves a masked picker, no prior totals, and honors a manual selection", async () => {
  const older = new Date(Date.now() - 60 * 86400000).toLocaleDateString("sv");
  fakeChrome({ local: { ...initial(), ["rx.pt.m." + older.slice(0, 7) + "@42"]: { [older]: { 17: 7 } }, "rx.pt.m.1999-01@7": {}, "roxtra.settings": { "playtime.track": true, "streamer.preset": "streaming" },
    "rx.pt.meta": { status: "playing", statusAt: Date.now() }, "rx.pt.recent@42": [{ u:"17", n:3, s:Date.now() }] } });
  const { body } = page();
  Object.assign(globalThis, { identity: Promise.withResolvers(), pictures: [] });
  await answerAsWorker();
  await load("features/servers/pages/playtime.ts", { stub: { ...stub,
    "core/lookups": "export const experience = async () => null, person = async () => null, thumb = async (_, __, id) => { pictures.push(id); return null; };",
    "ui/float.shared": "export const openMenu = () => {}, select = o => { globalThis.pick = o; return {el:document.createElement('button')}; };",
    "ui/forms.shared": "export const toggle = () => ({ el:document.createElement('button'), set() {} });",
    "ui/own-page": "export const ownPage = () => {};",
    "ui/window.shared": "export const confirm = () => false;",
    "features/look/public": "export const maskOwnPage = () => {};",
  } });
  await later(1600);
  assert.equal(pick.value, ""); assert.equal(pick.disabled, false, body.textContent);
  assert.ok(pick.choices.some(c => /^Account /.test(c.label)), JSON.stringify(pick.choices));
  assert.equal(body.children[0].getAttribute("data-old"), "", "unknown login hides totals rather than showing zero");
  assert.doesNotMatch(body.textContent, /in a game right now/);
  pick.onChange("42"); await later(); identity.resolve(7); await later();
  assert.equal(pick.value, "42"); assert.equal(body.querySelector(".pt-stat b").textContent, "16");
  tabs.panel("recent"); await later(); assert.deepEqual(pictures, [99]);
  range.onChange("365"); await later(); assert.deepEqual(pictures, [99, 17], "a Recent game later reaches Top");
  const local = chrome.storage.local, held = Promise.withResolvers(), get = local.get;
  local.get = async keys => { if (keys.includes("rx.pt.games@7")) await held.promise; return get(keys); };
  pick.onChange("7"); await later();
  assert.equal(body.children[0].getAttribute("data-old"), "", "prior totals are hidden until the new read");
  pick.onChange("42"); await later(); held.resolve(); await later();
  assert.equal(body.querySelector(".pt-stat b").textContent, "16", "the delayed account cannot replace the latest selection");
});

for (const [who, answer, result] of [["no answer", undefined, "Nothing was deleted: couldn't check who is logged in."], ["another account", 7, "Nothing was deleted: the logged-in account changed."], ["the same account", 42, "Deleted"]]) test("back while the login check hangs, then Delete: " + who, async (t) => {
  const timeout = AbortSignal.timeout;
  AbortSignal.timeout = (ms) => timeout.call(AbortSignal, ms / 20); t.after(() => { AbortSignal.timeout = timeout; });
  fakeChrome({ local: { ...initial(), "rx.pt.m.1999-01@7": {} } });
  const { body } = page(), stat = () => body.querySelector(".pt-stat b").textContent, chosen = () => pick.choices.find(c => c.value === pick.value).label;
  Object.assign(globalThis, { identity: Promise.withResolvers(), said: [] });
  await answerAsWorker();
  await load("features/servers/pages/playtime.ts", { stub: { ...stub,
    ui: stub.ui.replace("iconButton = button", "iconButton = o => { globalThis.more = o; return button(); }"),
    "core/again": "export const AGAIN = [], doc = {}, passes = () => true, shown = passes, wait = ms => new Promise(r => setTimeout(r, ms / 20)), back = run => { globalThis.back = run; }, again = async () => {}, later = () => {}, listen = () => () => {};",
    "core/lookups": "export const experience = async () => null, person = experience, thumb = experience;",
    "ui/float.shared": "export const openMenu = (_, o) => { globalThis.menu = o; }, select = o => { globalThis.pick = o; return {el:document.createElement('button')}; };",
    "ui/forms.shared": "export const toggle = () => ({ el:document.createElement('button'), set() {} });",
    "ui/own-page": "export const ownPage = () => {};",
    "ui/window.shared": "export const confirm = async () => true;",
    "ui/toast.shared": "export const toast = o => { said.push(o.text); return { close() { said.push('closed'); } }; };",
    "features/look/public": "export const maskOwnPage = () => {};",
  } });
  identity.resolve(42); await later(100);
  assert.match(chosen(), /logged in now/); assert.equal(stat(), "16");
  globalThis.identity = Promise.withResolvers(); back(); await later(150);
  assert.doesNotMatch(chosen(), /logged in now/); assert.equal(stat(), "16"); assert.equal(body.children[0].getAttribute("data-old"), null, "the totals stay");
  more.onPress(); menu.items.find(i => i.danger).onPress(); await later(50);
  assert.ok(key in chrome.storage.local.data, "nothing goes before Roblox answered");
  assert.deepEqual(said, ["Deleting…"]);
  if (answer) identity.resolve(answer); await later(400);
  assert.equal(key in chrome.storage.local.data, answer !== 42);
  assert.deepEqual(said, ["Deleting…", "closed", result]);
  assert.equal(pick.value, String(answer ?? 42));
});
