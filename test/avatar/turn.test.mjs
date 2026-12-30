// Whose turn it is to change the avatar: a tool on the page and the full editor's frame, through the real worker, to a Roblox with a memory. Breaks if:
// two changes started together lose one of them, the avatar is read before it is our turn, a second change waits forever or goes out anyway, a tab that
// is gone blocks the others, or somebody else can take a turn.
import assert from "node:assert/strict";
import test from "node:test";
import { A, CODE, FRAME, loadPage, look, ME, TOP, worker } from "../avatar-editor/frame.mjs";
import { fakeChrome, fakePage, fakeRoblox, later, load, startWorker } from "../kit.mjs";

const life = () => ({ signal: new AbortController().signal }), ids = (w) => w.worn.assets.map((a) => a.id).sort((a, b) => a - b).join();
const page = fakePage("https://www.roblox.com/my/avatar"); document.head.append(page.el("meta", { name: "user-data", "data-userid": String(ME) }));
for (const m of document.head.children) m.dataset = { userid: String(ME) };
let shell = await worker();
/** Slow enough that two changes would cross. `log`: every read and write of the avatar, in order. */
function roblox() {
  const w = { worn: { playerAvatarType: "R15", bodyColor3s: look([]).colors, scales: look([]).scales, assets: [A(1), A(2)] }, log: [] };
  fakeRoblox(async (q) => {
    const path = new URL(q.url).pathname;
    if (/users\/authenticated/.test(path)) return { json: { id: ME, name: "x", displayName: "x" } };
    if (/avatar-rules/.test(path)) return { json: { wearableAssetTypes: [{ id: 8, name: "Hat", maxNumber: 9 }] } };
    if (path === "/v4/avatar" && q.method === "GET") return { json: { avatarConfigurations: { background: { backgroundAsset: { id: 0 } } } } };
    if (path === "/v2/avatar/avatar") { w.log.push("read"); const json = structuredClone(w.worn); await later(5); return { json }; }
    if (q.method === "GET") return { json: {} };
    w.log.push("write"); await later(15);
    if (path === "/v2/avatar/set-body-colors") { w.worn = { ...w.worn, bodyColor3s: q.body }; return { json: { success: true } }; }
    const list = path === "/v4/avatar" ? q.body.avatarDefinition.updateAvatarModel.assets : q.body.assets;
    w.worn = { ...w.worn, assets: list.map((a) => A(a.id)) };
    return { json: { success: true } };
  });
  return w;
}
const frame = await loadPage(`export * from "./features/avatar/editor/page/saved"; export { setMe } from "./features/avatar/editor/page/net"; export { setCode } from "./features/avatar/editor/page/wire";`);
frame.setCode(CODE); frame.setMe(ME);
const tool = await load("features/avatar/api/avatar.shared.ts");
// both run in this one process: the frame's own requests and its turn come from the frame, the tool's from the page
let framed = new Set();
chrome.runtime.sendMessage = (msg) => { const id = msg.data?.id; if (msg.type === "rx-avatar-turn" && next === "frame") framed.add(id); return shell.post(msg, msg.type.startsWith("rx-editor") || framed.has(id) ? FRAME : TOP); };
let next = "page";
const fromTool = (id) => { next = "page"; return tool.change(life(), ME, (cur) => ({ ...cur, assets: [...cur.assets, A(id)] })); };
const fromFrame = (id) => { next = "frame"; const base = { look: look([A(1), A(2)]), bg: null }; return frame.save(life(), ME, base, { ...base, look: look([A(1), A(2), A(id)]) }); };

for (const [name, first, second] of [["the tool first", fromTool, fromFrame], ["the editor first", fromFrame, fromTool]]) test(`two changes started together end with both, ${name}`, async () => {
  const w = roblox(), a = first(3), b = second(4);
  const [x, y] = await Promise.all([a, b]);
  assert.equal(x.state, "done", JSON.stringify(x)); assert.equal(y.state, "done", JSON.stringify(y)); assert.equal(ids(w), "1,2,3,4");
  const i = w.log.indexOf("write"), j = w.log.lastIndexOf("write"); assert.ok(w.log.slice(i, j).includes("read"), `the second one read again: ${w.log}`);
});
test("the outfit list and an outfit are asked again after a change of ours, not before", async () => {
  const names = ["Old"]; let asked = 0;
  fakeRoblox((q) => {
    const path = new URL(q.url).pathname;
    if (/users\/authenticated/.test(path)) return { json: { id: ME, name: "x", displayName: "x" } };
    if (/users\/\d+\/outfits/.test(path)) { asked++; return { json: { data: names.map((name, i) => ({ id: i + 1, name, isEditable: true, outfitType: "Avatar" })), paginationToken: "" } }; }
    if (/create$/.test(path)) { names.push(q.body.name); return { json: {} }; }
    return { json: {} };
  });
  const list = async () => (await tool.outfitPage(life(), ME)).data.map((o) => o.name).join();
  assert.equal(await list(), "Old"); assert.equal(await list(), "Old"); assert.equal(asked, 1, "kept while nothing changed");
  next = "page"; await later(2); assert.equal((await tool.send(life(), ME, async () => tool.createOutfitStep("New", look([A(1)])))).state, "done");
  assert.equal(await list(), "Old,New"); assert.equal(asked, 2);
});
test("the worker does not answer: send says why and sends nothing", async () => { // breaks if it rejects again: the buttons that save have no catch, so they would go quiet
  const w = roblox(), real = chrome.runtime.sendMessage; chrome.runtime.sendMessage = async () => undefined;
  try { const r = await tool.send(life(), ME, () => assert.fail("nothing is read")); assert.equal(r.state, "refused"); assert.match(r.why, /Reload the page/); assert.deepEqual(w.log, []); } finally { chrome.runtime.sendMessage = real; }
});
const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ask = (n, from = TOP, uid = ME) => shell.post({ type: "rx-avatar-turn", data: { uid, id: ID(n) } }, from), leave = (n, from = TOP) => shell.post({ type: "rx-avatar-turn-hold", data: { id: ID(n), on: false } }, from);
test("the first one does not finish: the second says why and sends nothing, and later ones go on", async (t) => {
  const w = roblox(); assert.equal((await ask(1, FRAME)).value, true);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const r = fromTool(5).then(() => null, (e) => e); for (let i = 0; i < 20; i++) await Promise.resolve();
  t.mock.timers.tick(10_001); assert.match(String(await r), /still running. Try again/); assert.deepEqual(w.log, []);
  t.mock.timers.reset(); await leave(1, FRAME); assert.equal((await fromTool(5)).state, "done"); assert.equal(ids(w), "1,2,5");
});
test("a crashed tab gives its turn back; another account does not wait", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  assert.equal((await ask(2)).value, true); assert.equal((await ask(3, TOP, 77)).value, true); await leave(3);
  t.mock.timers.tick(85_000); const p = ask(4, FRAME); t.mock.timers.tick(5_001); assert.equal((await p).value, true);
  t.mock.timers.reset(); await leave(4, FRAME);
});
test("nobody can end somebody else's turn, and only our own scripts can take one", async (t) => {
  assert.equal((await ask(5)).value, true); await leave(5, FRAME);
  t.mock.timers.enable({ apis: ["setTimeout"] }); const p = ask(6, FRAME); t.mock.timers.tick(10_001); assert.equal((await p).value, false); t.mock.timers.reset(); await leave(5);
  for (const from of [{ ...TOP, url: "https://evil.example/" }, { ...TOP, id: "other" }, { ...FRAME, url: "https://www.roblox.com/embed" }]) assert.equal((await ask(7, from)).ok, false);
  for (const data of [null, {}, { uid: 0, id: ID(8) }, { uid: ME, id: "x" }]) assert.equal((await shell.post({ type: "rx-avatar-turn", data }, TOP)).ok, false);
});

/** Fresh LockManager for simulating an MV3 SW kill where in-memory Web Locks disappear. */
function freshLocks() {
  const queues = new Map();
  return {
    request(name, opts, cb) {
      if (typeof opts === "function") { cb = opts; opts = {}; }
      const sig = opts?.signal, prev = queues.get(name) ?? Promise.resolve();
      let release; const mine = new Promise((r) => { release = r; });
      queues.set(name, prev.then(() => mine, () => mine));
      return new Promise((ok, no) => {
        const abort = () => { release(); no(new DOMException("Aborted", "AbortError")); };
        if (sig?.aborted) return abort();
        sig?.addEventListener("abort", abort, { once: true });
        prev.finally(() => {
          if (sig?.aborted) return;
          sig?.removeEventListener("abort", abort);
          Promise.resolve().then(() => cb()).then((v) => { release(); ok(v); }, (e) => { release(); no(e); });
        });
      });
    },
  };
}
async function bootWorker(session = {}) {
  fakeChrome({ session: structuredClone(session) });
  chrome.webNavigation = { getFrame: async () => ({ documentId: "top1" }) };
  shell = await startWorker(`export { worker } from "./features/avatar/worker";`);
  await shell.send("rx-editor-open", { token: CODE }, TOP);
  chrome.runtime.sendMessage = (msg) => { const id = msg.data?.id; if (msg.type === "rx-avatar-turn" && next === "frame") framed.add(id); return shell.post(msg, msg.type.startsWith("rx-editor") || framed.has(id) ? FRAME : TOP); };
  return shell;
}
test("MV3 SW restart preserving session storage keeps turn lease alive and blocks another tab until release (G05.1)", async (t) => {
  const realLocks = navigator.locks;
  const setLocks = (l) => Object.defineProperty(navigator, "locks", { value: l, configurable: true });
  t.after(async () => { setLocks(realLocks); await bootWorker(); });
  setLocks(freshLocks()); await bootWorker();
  assert.equal((await ask(20, TOP)).value, true);
  assert.equal((await shell.post({ type: "rx-avatar-turn-hold", data: { id: ID(20), on: true } }, TOP)).value, true);
  const persisted = structuredClone(chrome.storage.session.data);
  await leave(20, TOP); // stop worker 1's local 90s timer before replacing it with a fresh worker using the pre-kill session snapshot
  // Simulate SW kill: fresh in-memory locks & worker, same chrome.storage.session
  setLocks(freshLocks()); await bootWorker(persisted);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const contender = ask(21, FRAME);
  for (let i = 0; i < 20; i++) await Promise.resolve();
  t.mock.timers.tick(10_001);
  assert.equal((await contender).value, false, "tab B must not steal tab A's persisted turn after SW restart");
  t.mock.timers.reset();
  assert.equal((await shell.post({ type: "rx-avatar-turn-hold", data: { id: ID(20), on: true } }, TOP)).value, true, "tab A still owns the persisted turn");
  assert.equal((await leave(20, TOP)).value, true);
  assert.equal((await ask(22, FRAME)).value, true, "tab B acquires after tab A releases");
  await leave(22, FRAME);
});
test("a long change keeps its turn: a sign of life after 60 seconds still counts at 100", async (t) => { // breaks if only the first 90 seconds are safe: a longer change would stop half way
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.now() });
  const hold = async () => (await shell.post({ type: "rx-avatar-turn-hold", data: { id: ID(23), on: true } }, TOP)).value;
  assert.equal((await ask(23, TOP)).value, true);
  t.mock.timers.tick(60_000); assert.equal(await hold(), true);
  t.mock.timers.tick(40_000); assert.equal(await hold(), true, "still its turn at 100 seconds");
  t.mock.timers.reset(); await leave(23, TOP);
});
test("worker restart losing turn between color and asset writes aborts tab A so tab B's newer accessories survive (A05.4)", async (t) => {
  const realLocks = navigator.locks;
  const setLocks = (l) => Object.defineProperty(navigator, "locks", { value: l, configurable: true });
  let pauseColor, colorHit, turnIdA = null;
  t.after(async () => { pauseColor?.(); setLocks(realLocks); await bootWorker(); });
  setLocks(freshLocks()); const oldWorker = await bootWorker();
  const realSend = chrome.runtime.sendMessage;
  chrome.runtime.sendMessage = (msg) => { if (msg.type === "rx-avatar-turn" && !turnIdA) turnIdA = msg.data.id; return realSend(msg); };
  const w = { worn: { playerAvatarType: "R15", bodyColor3s: look([]).colors, scales: look([]).scales, assets: [A(1), A(2)] }, log: [] };
  const colorPaused = new Promise((r) => { colorHit = r; });
  fakeRoblox(async (q) => {
    const path = new URL(q.url).pathname;
    if (/users\/authenticated/.test(path)) return { json: { id: ME, name: "x", displayName: "x" } };
    if (path === "/v4/avatar" && q.method === "GET") return { json: { avatarConfigurations: { background: { backgroundAsset: { id: 0 } } } } };
    if (path === "/v2/avatar/avatar") { w.log.push("read"); return { json: structuredClone(w.worn) }; }
    if (path === "/v2/avatar/set-body-colors") {
      w.log.push("colors"); w.worn = { ...w.worn, bodyColor3s: q.body };
      colorHit(); await new Promise((r) => { pauseColor = r; });
      return { json: { success: true } };
    }
    if (path === "/v2/avatar/set-wearing-assets") {
      w.log.push("assets:" + q.body.assets.map((a) => a.id).join(","));
      w.worn = { ...w.worn, assets: q.body.assets.map((a) => A(a.id)) };
      return { json: { success: true } };
    }
    if (path === "/v4/avatar" && q.method === "PATCH") {
      const list = q.body.avatarDefinition.updateAvatarModel.assets;
      w.log.push("v4:" + list.map((a) => a.id).join(","));
      w.worn = { ...w.worn, assets: list.map((a) => A(a.id)) };
      return { json: { success: true } };
    }
    return { json: { success: true } };
  });
  next = "page";
  const tabA = tool.change(life(), ME, (cur) => ({ ...cur, colors: { ...cur.colors, headColor3: "#222222" }, assets: [...cur.assets, A(3)] }));
  await colorPaused;
  if (turnIdA) await oldWorker.post({ type: "rx-avatar-turn-hold", data: { id: turnIdA, on: false } }, TOP); // stop worker 1's local 90s timer
  // Worker restarts with empty session (e.g. lease expired / cleared), tab B changes accessories to add hat 9
  setLocks(freshLocks()); await bootWorker({});
  const tabB = await fromFrame(9);
  assert.equal(tabB.state, "done");
  assert.equal(ids(w), "1,2,9");
  // Now tab A resumes after its color write returns
  pauseColor();
  const resA = await tabA;
  assert.equal(resA.state, "partly", `tab A must report partial edit on lost turn, got: ${JSON.stringify(resA)}`);
  assert.equal(ids(w), "1,2,9", "tab B's newer accessories must survive");
  assert.deepEqual(resA.look.assets.map((a) => a.id).sort((a, b) => a - b), [1, 2, 9], "tab A reads back fresh state");
});
test("failed chrome.storage.session read after SW restart fails closed and never displaces active turn lease", async (t) => {
  const realLocks = navigator.locks;
  const setLocks = (l) => Object.defineProperty(navigator, "locks", { value: l, configurable: true });
  t.after(async () => { setLocks(realLocks); await bootWorker(); });
  setLocks(freshLocks()); await bootWorker();
  assert.equal((await ask(30, TOP)).value, true);
  assert.equal((await shell.post({ type: "rx-avatar-turn-hold", data: { id: ID(30), on: true } }, TOP)).value, true);
  const persisted = structuredClone(chrome.storage.session.data);
  await leave(30, TOP);
  // Restart SW with A's persisted lease intact, but fail the first session.get read.
  setLocks(freshLocks()); await bootWorker(persisted);
  const area = chrome.storage.session, realGet = area.get.bind(area);
  t.after(async () => { area.get = realGet; await leave(30, TOP); await leave(31, FRAME); });
  let failOnce = true;
  area.get = async (k) => {
    if (failOnce) { failOnce = false; throw new Error("session storage read failed"); }
    return realGet(k);
  };
  const { ownsTurn, turnWorker } = await load("features/avatar/turns.ts");
  assert.equal((await ask(31, FRAME)).value, false, "tab B must be refused when session.get fails");
  assert.ok((await realGet("rx.avatar.turns"))["rx.avatar.turns"]?.[String(ME)]?.id === ID(30), "tab A lease stays intact");
  assert.equal((await shell.post({ type: "rx-avatar-turn-hold", data: { id: ID(30), on: true } }, TOP)).value, true, "tab A still owns its lease");
  // Direct fail-closed checks on ownsTurn and busy() when session.get rejects
  failOnce = true;
  assert.equal(await ownsTurn(FRAME, ME, ID(31)), false, "ownsTurn fails closed on read error");
  failOnce = true;
  assert.equal(await turnWorker.busy(), true, "busy fails closed on read error");
  area.get = realGet;
  await leave(30, TOP);
});
