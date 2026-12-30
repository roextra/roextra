// Avatars kept on this computer, and the recovery copy. Breaks if: something stored that is not a list is written over, an import changes or doubles what is
// there, the limit is passed, or one of two avatars with the same id is mixed up with the other.
import assert from "node:assert/strict";
import test from "node:test";
import { fakeChrome, fakePage, later } from "../kit.mjs";
import { loadPage } from "./frame.mjs";

const page = fakePage("https://www.roblox.com/my/avatar"), El = page.body.constructor;
El.prototype.replaceChildren = function (...k) { for (const x of [...this.kids]) x.remove?.(); this.kids = []; this.append(...k); };
const m = await loadPage(`export { readList, merge, sameAvatar, MAX, KEY } from "./features/avatar/editor/page/tools/device";`);
const J = (date, name = "A", over = {}) => ({ name, id: 1, date, buffer: "PHJvYmxveA==", bg: 0, ...over });

test("the key and the limit are those of 0.8.0", () => { assert.equal(m.KEY, "localOutfits"); assert.equal(m.MAX, 1000); });
test("nothing stored is an empty list; anything else that is no list is left alone", () => { assert.deepEqual(m.readList(undefined), []); assert.deepEqual(m.readList([1]), [1]); for (const v of [{}, "[]", 5, false]) assert.equal(m.readList(v), null); });
test("import adds what is new, keeps what is there, also what we can't read", () => {
  const odd = { old: true }, have = [J(1), odd], r = m.merge(have, [J(1, "A", { buffer: "other" }), J(2), { name: "x" }, null, J(2)]);
  assert.deepEqual([r.added, r.known, r.bad, r.full], [1, 2, 2, 0]); assert.equal(r.list[0], have[0]); assert.equal(r.list[1], odd); assert.equal(r.list.length, 3); assert.equal(have.length, 2);
});
test("import drops fields and pictures that are not ours", () => { const [j] = m.merge([], [J(1, "A", { image: "https://evil.example/x.png", onload: "x" })]).list; assert.equal("image" in j, false); assert.equal("onload" in j, false); assert.throws(() => m.merge([], { a: 1 })); });
test("the limit holds", () => { const r = m.merge(Array.from({ length: 999 }, (_, i) => J(i + 1)), [J(5000), J(5001)]); assert.deepEqual([r.added, r.full, r.list.length], [1, 1, 1000]); });
test("oversized buffers or thumbnails do not enter storage, smaller records still fit", () => {
  const big = "a".repeat(1024 * 1024), r = m.merge([], [J(1, "A", { buffer: big }), J(2, "B", { image: "data:image/png;base64," + big }), J(3)]);
  assert.deepEqual([r.added, r.full, r.list.length], [1, 2, 1]);
});
test("id, name, time, contents and background all have to fit", () => { assert.ok(!m.sameAvatar(J(1), J(1, "A", { id: 2 }))); assert.ok(!m.sameAvatar(J(1), J(1, "A", { bg: 3 }))); assert.ok(m.sameAvatar(J(1), J(1))); assert.ok(!m.sameAvatar(J(1), J(2))); assert.ok(!m.sameAvatar(J(1), J(1, "B"))); assert.ok(!m.sameAvatar(J(1), J(1, "A", { buffer: "x" }))); assert.ok(!m.sameAvatar(J(1), null)); });

test("A08.1 + A08.2: device screen keys thumbnails by row object, passes want, expires cross-tab replacements, and keeps Keep urgent + uncached", async () => {
  fakeChrome({ local: { [m.KEY]: [J(100, "Summer", { id: 42, buffer: "OLD_BUF" })] } });
  const drawnCalls = [], picCalls = [], buttons = {};
  const UI = "../../../../../ui", EL = `const el = () => document.createElement("div");`, code = (js) => `${EL} export ${js}`;
  globalThis.__rxDevTest = { drawnCalls, picCalls, buttons };
  const dev = await loadPage(`export { screen } from "./features/avatar/editor/page/tools/device";`, {
    [UI]: code(`const button = (o) => { globalThis.__rxDevTest.buttons[o.label] = o.onPress; return { el: el(), set() {} }; };`),
    [`${UI}/list`]: code(`const list = (o) => { let was = []; return { el: el(), items(l) { for (const x of l) if (!was.includes(x)) o.row(x); was = l; }, refresh() {} }; };`),
    [`${UI}/flow.shared`]: code(`const emptyState = el, skeleton = el;`),
    [`${UI}/toast.shared`]: `export const undoable = () => {};`,
    [`${UI}/window.shared`]: `export const confirm = async () => true;`,
    "../../../view.shared": code(`const failed = el;`),
    "../cards": code(`const cardEl = () => el(), drawnPicture = (ctx, draw) => { globalThis.__rxDevTest.drawnCalls.push(draw); return el(); };`),
    "../file": `export const saveFile = () => {};`,
    "../add": `export const wearLater = async () => {};`,
    "./contents": `export const showLook = () => {};`,
    "./outfits": `export const askName = (_t, _l, _f, _m, _n, run) => void run("SavedOne");`,
    "../../engine/pack": `export const openSaved = async (j) => ({ look: { type: "R15", assets: [], colors: null, scales: {} }, bg: null, buf: j.buffer }); export const savedForm = (d, name, me) => ({ name, creator: me, date: 200, buffer: "NEW_SAVE", bg: 0 });`,
  });
  const engine = {
    async picture(key, get, opts) {
      picCalls.push({ key, opts });
      return `data:image/webp;base64,${key ? key.buffer : "KEEP"}`;
    },
  };
  const stop = new AbortController();
  const ctx = { signal: stop.signal, undo(fn) { stop.signal.addEventListener("abort", fn, { once: true }); }, get: () => "language" };
  const e = { store: { doc: { look: { type: "R15", assets: [], colors: null, scales: {} }, bg: null } }, me: 10, loaded: () => true, say() {}, stage: { started: Promise.resolve(engine), on3D() {} } };

  dev.screen(e, ctx);
  await later(20);
  assert.equal(drawnCalls.length, 1, "initial row drew once");
  await drawnCalls[0](() => true);
  assert.equal(picCalls.length, 1);
  const firstKey = picCalls[0].key;
  assert.equal(typeof firstKey, "object", "thumbnail cache key is the stored row object");
  assert.equal(typeof picCalls[0].opts?.want, "function", "thumbnail passes want predicate");

  // Unchanged storage event reuses the same row object (no new tile created)
  await chrome.storage.local.set({ [m.KEY]: [J(100, "Summer", { id: 42, buffer: "OLD_BUF" })] });
  await later(20);
  assert.equal(drawnCalls.length, 1, "unchanged outfit reuses row object");

  // Cross-tab replacement while 3D unavailable: same id, date, name, NO image, new buffer -> new row object!
  await chrome.storage.local.set({ [m.KEY]: [J(100, "Summer", { id: 42, buffer: "REPLACED_BUF" })] });
  await later(20);
  assert.equal(drawnCalls.length, 2, "replaced outfit creates a new tile");
  await drawnCalls[1](() => true);
  assert.equal(picCalls.length, 2);
  assert.notEqual(picCalls[1].key, firstKey, "replaced outfit uses a distinct WeakMap key object");

  // Stale want()=false skips calling engine.picture altogether
  const skipped = await drawnCalls[1](() => false);
  assert.equal(skipped, null);
  assert.equal(picCalls.length, 2, "stale card never calls engine.picture");

  // Explicit Keep save calls engine.picture(null, ..., { quality: 0.6, urgent: true })
  buttons["Keep this avatar"]();
  await later(20);
  assert.equal(picCalls.length, 3);
  assert.equal(picCalls[2].key, null, "Keep snapshot passes null key (uncached)");
  assert.deepEqual(picCalls[2].opts, { quality: 0.6, urgent: true }, "Keep snapshot is urgent with quality 0.6");
  stop.abort();
});
