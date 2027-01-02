import assert from "node:assert/strict";
import test from "node:test";
import { fakeChrome, startWorker } from "../kit.mjs";

const MINE = "rx.pt.m.2026-12@42", OTHER = "rx.pt.m.2026-12@7", NAMES = "rx.pt.names", year = { "2026-12-15": { 99: 5 } };
const WHO = "rx-playtime-who", ERASE = "rx-playtime-delete", KEEP = "rx-playtime-names";
const tab = { id: "roxtra-test", url: "chrome-extension://roxtra-test/options/playtime.html", tab: { id: 1 }, frameId: 0 }, frame = { ...tab, frameId: 3 };
let frames = 10;
const anotherFrame = () => ({ ...frame, frameId: ++frames });

async function start() {
  const { storage } = fakeChrome({ local: { [MINE]: year, [OTHER]: year, [NAMES]: { 4: { n: "Old", rp: 4 } } } });
  const worker = await startWorker('export { worker } from "./features/servers/worker";'), local = storage.local.data;
  const state = { mark: "a", asked: 0, answer: () => null };
  worker.api.login.mark = async () => state.mark;
  globalThis.fetch = async () => { state.asked++; const id = state.answer(); return new Response(JSON.stringify(id ? { id } : {}), { status: id ? 200 : 401 }); };
  const say = async (type, data, sender = anotherFrame()) => { const { ok, value } = await worker.send(type, data, sender); return ok ? value : "refused"; };
  return { local, state, say, kept: () => [MINE in local, OTHER in local] };
}

test("only our own pages, framed or in a tab, may ask, delete or save names", async () => {
  const { local, state, say, kept } = await start();
  state.answer = () => 42;
  const names = { 5: { n: "New", rp: 1 } };
  for (const sender of [{ ...tab, url: "https://www.roblox.com/home" }, { ...frame, url: "https://www.roblox.com/home" }, { ...frame, id: "another" }, { ...frame, url: "https://evil.test/options/playtime.html" }])
    for (const [type, data] of [[WHO], [ERASE, { uid: 42 }], [KEEP, names]]) assert.equal(await say(type, data, sender), "refused", `${type} from ${sender.id} ${sender.url}`);
  assert.deepEqual([state.asked, kept(), Object.keys(local[NAMES])], [0, [true, true], ["4"]]);
  for (const sender of [tab, frame]) {
    assert.equal(await say(WHO, undefined, sender), 42);
    assert.notEqual(await say(KEEP, names, sender), "refused");
    assert.equal(await say(ERASE, { uid: 7 }, sender), "deleted");
  }
});

test("signed out is an answer, no answer is a failure", async () => {
  const { state, say } = await start();
  assert.equal(await say(WHO), null);
  state.answer = () => { throw new Error("offline"); };
  assert.equal(await say(WHO), "refused");
});

test("a delete with unreadable data is refused", async () => {
  const { say, kept } = await start();
  for (const data of [undefined, {}, { uid: "42" }, { uid: 0 }, { uid: -1 }, { uid: 4.2 }, { uid: [42] }, { uid: 42, login: "42" }, { uid: 42, login: 0 }]) assert.equal(await say(ERASE, data), "refused", JSON.stringify(data));
  assert.deepEqual(kept(), [true, true]);
});

for (const [why, answer, login, result] of [
  ["the same login", () => 42, 42, "deleted"], ["another login", () => 7, 42, "changed"], ["signed out since", () => null, 42, "changed"],
  ["signed out all along", () => null, null, "deleted"], ["no answer", () => { throw new Error("offline"); }, 42, "unchecked"],
]) test(`delete with ${why}: ${result}`, async () => {
  const { state, say, kept } = await start();
  state.answer = answer;
  assert.equal(await say(ERASE, { uid: 42, login }), result);
  assert.deepEqual(kept(), [result !== "deleted", true], "never another account's history");
});

test("a login that changes during the check deletes nothing", async () => {
  const { state, say, kept } = await start();
  state.answer = () => { state.mark = "b"; return 42; };
  assert.equal(await say(ERASE, { uid: 42, login: 42 }), "unchecked");
  assert.deepEqual(kept(), [true, true]);
});

test("an account picked by hand goes without asking who is logged in", async () => {
  const { state, say, kept } = await start();
  assert.equal(await say(ERASE, { uid: 7 }), "deleted");
  assert.deepEqual([kept(), state.asked], [[true, false], 0]);
});

test("names are added to the saved ones, and only whole, short ones", async () => {
  const { local, say } = await start(), fine = { n: "New", rp: 0 }, many = Object.fromEntries(Array.from({ length: 51 }, (_, i) => [i + 1, fine]));
  for (const data of [undefined, {}, many, { x: fine }, { 5: null }, { 5: { ...fine, n: "" } }, { 5: { ...fine, n: "x".repeat(101) } }, { 5: { ...fine, rp: -1 } }, { 5: { ...fine, rp: "1" } }]) assert.equal(await say(KEEP, data), "refused", JSON.stringify(data)?.slice(0, 60));
  assert.deepEqual(Object.keys(local[NAMES]), ["4"]);
  await say(KEEP, { 5: { ...fine, more: "left out" } });
  assert.deepEqual(local[NAMES], { 4: { n: "Old", rp: 4 }, 5: fine });
});
