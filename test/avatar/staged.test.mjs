// The staged editor's draft against the one writer: nothing is sent before Save, and Save never undoes something that changed elsewhere.
import assert from "node:assert/strict";
import test from "node:test";
import { fakePage, later, load } from "../kit.mjs";
const { makeStage } = await load("features/avatar/staged/state.ts"), { renderAssets } = await load("features/avatar/look/draft.ts"), { lookToV2 } = await load("features/avatar/look/groups.ts"), { definitionKey, renderBody } = await load("features/avatar/viewer/model.shared.ts");
const W = [[8, "Hat", 3], [11, "Shirt", 1], [12, "Pants", 1], [65, "Shirt Accessory", 1]].map(([id, name, maxNumber]) => ({ id, name, maxNumber }));
const RULES = { wearableAssetTypes: W, accessoryRefinementTypes: [8] };
const A = (id, t = 8) => ({ id, name: "n" + id, assetType: { id: t, name: "T" + t } }), L = (...assets) => ({ type: "R15", assets, colors: null, scales: null });
const ids = (l) => l.map((a) => a.id).sort((a, b) => a - b);

/** `roblox.worn`: what is worn there right now. */
function setup(first = L(A(1), A(2, 11)), answer = null) {
  const roblox = { worn: first, sent: [], said: [], saved: 0 };
  const change = async (edit) => {
    const out = edit(roblox.worn);
    if ("error" in out) return { state: "refused", why: out.error };
    roblox.sent.push(out);
    const a = await answer?.(roblox, out);
    if (a) return a;
    roblox.worn = out;
    return { state: "done", look: out };
  };
  return { roblox, s: makeStage(first, RULES, { say: (text, tone) => roblox.said.push([text, tone]), saved: () => roblox.saved++, change }) };
}
test("a moved hat taken off and put on again: Save asks for it without its old place, or it would say \"Saved\" and send nothing", async () => {
  const { roblox, s } = setup(L({ ...A(1), meta: { version: 1, position: { X: 0.1, Y: 0, Z: 0 } } })); s.toggle(A(1)); s.toggle(A(1)); assert.equal(s.dirty(), true); await s.save(); assert.deepEqual(roblox.sent[0].assets[0].meta, {});
});
test("pressing, undo, redo and discard send nothing", () => {
  const { roblox, s } = setup();
  assert.equal(s.dirty(), false);
  s.toggle(A(3)); s.toggle(A(1)); assert.deepEqual(ids(s.draft), [2, 3]); assert.equal(s.dirty(), true);
  s.undo(); assert.deepEqual(ids(s.draft), [1, 2, 3]); s.redo(); assert.deepEqual(ids(s.draft), [2, 3]);
  const { era } = s; s.discard(); assert.deepEqual(ids(s.draft), [1, 2]); assert.equal(s.dirty(), false); assert.notEqual(s.era, era, "a card that is still looked up is not put on after it");
  s.undo(); assert.deepEqual(ids(s.draft), [2, 3], "Discard can be taken back");
  assert.equal(roblox.sent.length, 0);
});
test("nothing changed: Save sends nothing", async () => { const { roblox, s } = setup(); await s.save(); assert.equal(roblox.sent.length, 0); s.toggle(A(3)); s.toggle(A(3)); await s.save(); assert.equal(roblox.sent.length, 0); });
test("Save: one request, then the draft is what is worn", async () => {
  const { roblox, s } = setup(); s.toggle(A(3)); await s.save();
  assert.equal(roblox.sent.length, 1); assert.deepEqual(ids(roblox.worn.assets), [1, 2, 3]); assert.equal(s.dirty(), false); assert.equal(roblox.saved, 1);
});
test("a hat added in another tab stays on, one taken off there stays off (0.8.0 sent its whole old list)", async () => {
  const { roblox, s } = setup(); s.toggle(A(3));
  roblox.worn = L(A(2, 11), A(7)); await s.save();
  assert.deepEqual(ids(roblox.worn.assets), [2, 3, 7]);
});
test("no room any more: nothing is sent, and the draft is kept", async () => {
  const { roblox, s } = setup(L(A(1))); s.toggle(A(3));
  roblox.worn = L(...Array.from({ length: 10 }, (_, i) => A(20 + i))); await s.save();
  assert.equal(roblox.sent.length, 0); assert.match(roblox.said.at(-1)[0], /n3/, "what does not fit is named"); assert.equal(roblox.said.at(-1)[1], "bad"); assert.ok(s.dirty()); assert.equal(s.busy, false);
});
test("two presses on Save: one request", async () => { const { roblox, s } = setup(); s.toggle(A(3)); await Promise.all([s.save(), s.save()]); assert.equal(roblox.sent.length, 1); });
test("refused or no answer: said, not sent again, the draft is kept", async () => {
  for (const state of ["refused", "unknown"]) {
    const { roblox, s } = setup(undefined, () => ({ state, why: "because", look: null })); s.toggle(A(3)); await s.save();
    assert.equal(roblox.sent.length, 1); assert.deepEqual(roblox.said.at(-1), ["because", "bad"]); assert.deepEqual(ids(s.draft), [1, 2, 3]); assert.ok(s.dirty()); assert.equal(roblox.saved, 0);
  }
  const { roblox, s } = setup(); s.toggle(A(3)); const t = setup(undefined, () => { throw new Error("lock"); }); t.s.toggle(A(3)); await t.s.save(); assert.equal(t.s.busy, false); assert.ok(t.s.dirty()); assert.equal(roblox.sent.length, 0);
});
test("Roblox changed the avatar: the changes go on top, and undo can't bring the old list back", () => {
  const { s } = setup(); s.toggle(A(3)); s.take(L(A(5), A(2, 11)));
  assert.deepEqual(ids(s.draft), [2, 3, 5]); assert.equal(s.canUndo, false);
  const c = setup(); c.s.take(L(A(5))); assert.deepEqual(ids(c.s.draft), [5]); assert.equal(c.s.dirty(), false);
});
test("a whole drag is one undo step", () => {
  const { s } = setup(), at = (x) => ({ position: { X: x, Y: 0, Z: 0 }, rotation: { X: 0, Y: 0, Z: 0 }, scale: { X: 1, Y: 1, Z: 1 } });
  s.begin(); s.refine(1, at(0.05)); s.begin(); s.refine(1, at(0.1)); s.refine(1, at(9)); s.end();
  assert.equal(s.draft.find((a) => a.id === 1).meta.position.X, 0.25, "inside Roblox's limit");
  s.undo(); assert.equal(s.dirty(), false); assert.equal(s.canUndo, false);
});
test("a drag that ends where it began is no change, also when Roblox saved more decimals than a drag gives", () => {
  for (const X of [0.1234567, 0.10000000149]) {
    const place = (x) => ({ position: { X: x, Y: 0, Z: 0 }, rotation: { X: 0, Y: 0, Z: 0 }, scale: { X: 1, Y: 1, Z: 1 } }), { s } = setup(L({ ...A(1), meta: { version: 1, position: { X, Y: 0, Z: 0 } } }));
    s.begin(); s.refine(1, place(0.2)); assert.equal(s.dirty(), true); s.refine(1, place(X)); s.end();
    assert.equal(s.dirty(), false); assert.equal(s.canUndo, false);
  }
});
test("end() without a drag: the watchers run, so a number box left empty shows its number again, and no undo step is made", () => {
  const { s } = setup(); let runs = 0; s.select(1); s.watch(() => runs++); runs = 0; s.end(); assert.equal(runs, 1); assert.equal(s.canUndo, false);
});
test("items that were pasted are not put on a draft that was discarded or saved while they were looked up", async () => {
  fakePage().body.constructor.prototype.replaceChildren = () => {}; const ui = globalThis.ui = {}, el = `const el = () => document.createElement("div");`, kit = (names) => `${el} export const ${names.map((n) => `${n} = () => ({ el: el(), set() {} })`).join(", ")};`;
  const { makeWearing } = await load("features/avatar/staged/wearing.ts", { stub: {
    "ui": `${kit(["iconButton"])} export const icon = el, button = (o) => { ui.add = o.onPress; return { el: el(), set() {} }; };`, "ui/flow.shared": `${el} export const emptyState = el, disclosure = (o) => { o.body(); return { el: el() }; };`,
    "ui/forms.shared": `${kit(["toggle"])} export const textField = () => ({ el: el(), input: ui.input = { value: "5" }, set(p) { Object.assign(ui, p); } });`, "ui/list.shared": "export const sortable = () => {};", "ui/icons": `export const iClose = "", iEdit = "", iGrip = "";`,
    "features/avatar/view.shared": `${el} export const picture = el, pricesOf = async () => new Map();`, "features/avatar/api/items.shared": "export const findPasted = () => new Promise((ok) => { ui.found = ok; });",
    "features/avatar/api/avatar.shared": "export const gridCaps = () => ({}), layerSequence = () => [], placeLayer = () => null, applyLayerMeta = (l) => l, addMany = (l, items) => ({ assets: [...l, ...items], added: items, errors: [] });" } });
  for (const [what, on] of [[(s) => s.discard(), [1, 2]], [(s) => s.save(), [1, 2, 3]], [() => {}, [1, 2, 3, 5]]]) {
    const { s } = setup(); makeWearing({ signal: new AbortController().signal, again: async (run) => run() }, s); s.toggle(A(3)); ui.error = null;
    ui.add(); await what(s); ui.found({ items: [A(5)], errors: [] }); await later(); assert.deepEqual(ids(s.draft), on); assert.equal(/nothing was added/.test(ui.error ?? ""), on.length < 4);
  }
  // more than are taken: it says so, and the field keeps what was pasted
  const { s } = setup(); makeWearing({ signal: new AbortController().signal, again: async (run) => run() }, s); ui.input.value = Array.from({ length: 60 }, (_, i) => i + 1).join(" "); delete ui.value;
  ui.add(); ui.found({ items: [A(5)], errors: [] }); await later(); assert.deepEqual(ids(s.draft), [1, 2, 5]); assert.match(ui.error, /\b50\b/); assert.equal("value" in ui, false);
});
const at = (x, turn = 0) => ({ position: { X: x, Y: 0, Z: 0 }, rotation: { X: 0, Y: turn, Z: 0 }, scale: { X: 1, Y: 1, Z: 1 } }), hat = (l, id = 1) => l.find((a) => a.id === id);
test("a place that was reset stays reset when something else changes elsewhere, and Save sends it that way", async () => {
  const moved = { ...A(1), meta: { version: 1, ...at(0.1) } }, { roblox, s } = setup(L(moved)); s.toggle(A(1)); s.toggle(A(1));
  s.take(roblox.worn = L(moved, A(7))); assert.equal(hat(s.draft).meta?.position, undefined); assert.equal(s.dirty(), true); assert.match(roblox.said.at(-1)[0], /kept/);
  await s.save(); assert.deepEqual(hat(roblox.sent[0].assets).meta, {}); assert.deepEqual(ids(roblox.worn.assets), [1, 7]);
});
test("a change elsewhere that holds all of mine: nothing is called unsaved", () => {
  const { roblox, s } = setup(); s.toggle(A(3)); const n = roblox.said.length; s.take(L(A(1), A(2, 11), A(3), A(7)));
  assert.equal(s.dirty(), false); assert.equal(roblox.said.length, n);
});
test("a change elsewhere during a drag: the rest of the drag is one step, from the list after the change", () => {
  const { s } = setup(); s.begin(); s.refine(1, at(0.05)); s.take(L(A(1), A(2, 11), A(7)));
  s.refine(1, at(0.1)); s.refine(1, at(0.2)); s.end(); assert.equal(hat(s.draft).meta.position.X, 0.2);
  s.undo(); assert.equal(hat(s.draft).meta.position.X, 0.05); assert.deepEqual(ids(s.draft), [1, 2, 7]); assert.equal(s.canUndo, false);
});
test("a drag still open: Undo takes back only the drag, and after Save its end leaves no old list to go back to", async () => {
  const { roblox, s } = setup(); s.toggle(A(3)); s.begin(); s.refine(1, at(0.1)); s.undo();
  assert.deepEqual(ids(s.draft), [1, 2, 3], "the press before it stays"); assert.equal(hat(s.draft).meta, undefined);
  s.begin(); s.refine(1, at(0.1)); roblox.worn = L(A(1), A(2, 11), A(7)); const p = s.save(); s.end(); await p; s.end();
  assert.equal(s.canUndo, false); s.undo(); assert.deepEqual(ids(s.draft), [1, 2, 3, 7]);
});
test("a change elsewhere heard while saving counts when the save fails, and undoes nothing when it worked", async () => {
  const late = L(A(1), A(2, 11), A(7)); let s;
  const t = setup(undefined, () => { s.take(late); return { state: "refused", why: "because" }; }); s = t.s; s.toggle(A(3)); await s.save();
  assert.deepEqual(ids(s.base.assets), [1, 2, 7]); assert.deepEqual(ids(s.draft), [1, 2, 3, 7]); assert.match(t.roblox.said.at(-1)[0], /^because/); assert.equal(t.roblox.said.at(-1)[1], "bad");
  const u = setup(undefined, () => { s.take(late); return { state: "done", look: null }; }); s = u.s; s.toggle(A(3)); await s.save();
  assert.deepEqual(ids(s.draft), [1, 2, 3, 7]); assert.equal(s.dirty(), false);
});
test("a slider never asks for a new model: the same one before the first adjustment, after it and after Undo, saved or not", () => {
  const HAIR = 41, rules = { wearableAssetTypes: [...W, { id: HAIR, name: "Hair Accessory", maxNumber: 1 }], accessoryRefinementTypes: [8, HAIR] };
  const extras = { ...A(5), meta: { version: 1, headShape: "x" } }; // as from an outfit: its own version stays
  for (const [name, item, saved] of [["new hat", A(3)], ["new hair, with a layer", A(4, HAIR)], ["own version", extras], ["saved without extras", A(1), true]]) {
    const s = makeStage(L(A(1)), rules, { say() {}, saved() {}, change() {} });
    if (!saved) s.toggle(item);
    const key = () => definitionKey(renderBody(lookToV2({ ...s.base, assets: renderAssets(s.draft, s.base.assets) }))), before = key(), one = { X: 1, Y: 1, Z: 1 }, none = { X: 0, Y: 0, Z: 0 };
    for (const X of [0.1, 0.2]) { s.begin(); s.refine(item.id, { position: { ...none, X }, rotation: none, scale: one }); s.end(); assert.equal(key(), before, `${name}: moved to ${X}`); }
    assert.equal(s.draft.find((a) => a.id === item.id).meta.position.X, 0.2);
    s.undo(); s.undo(); assert.equal(key(), before, `${name}: undone`);
    assert.equal(s.edit()(s.base).assets.length, saved ? 1 : 2);
  }
});
test("a slider dragged away and back to where it stood gives the exact saved numbers back, also with snapping", async () => {
  fakePage().body.constructor.prototype.replaceChildren = () => {}; const ui = globalThis.ui = { bars: {} }, el = `const el = () => document.createElement("div");`, kit = (names) => `${el} export const ${names.map((n) => `${n} = () => ({ el: el(), set() {} })`).join(", ")};`;
  const { makeAdjust } = await load("features/avatar/staged/adjust.ts", { stub: {
    "ui": kit(["button", "iconButton"]), "ui/flow.shared": `${el} export const segments = (o) => { ui.mode = o.onChange; return { el: el() }; };`, "ui/icons": `export const iClose = "";`, "features/avatar/view.shared": `${el} export const picture = el;`,
    // like a range input: it holds only multiples of its step
    "ui/forms.shared": `${el} export const toggle = () => ({ el: el() }), textField = () => ({ el: el(), input: el(), set() {} }), slider = (o) => { let at = 0; const e = el(), input = { get value() { return String(at); }, set value(v) { at = Number((Math.round(v / o.step) * o.step).toFixed(6)); } }; e.querySelector = () => input;
      ui.bars[o.label] = { input, get at() { return at; }, drag(v) { input.value = v; o.onInput(at); }, drop: () => o.onChange(at) }; return { el: e, set: (p) => { input.value = p.value; } }; };` } });
  for (const snap of [false, true]) {
    const meta = { version: 1, ...at(0.0137), scale: { X: 0.9, Y: 1, Z: 1.13 } }, { s } = setup(L({ ...A(1), meta })), tool = { mode: "move", snap };
    const on = []; makeAdjust({ on: (el, type, run) => on.push([el, type, run]) }, s, { onBuilt() {}, canMove: () => true, handles() {} }, tool); s.select(1);
    for (const [mode, label] of [["move", "Left and right"], ["scale", "Size"]]) {
      ui.mode(mode); const bar = ui.bars[label], stood = bar.at;
      bar.drag(stood + 0.1); assert.equal(s.dirty(), true); bar.drag(stood); assert.equal(s.dirty(), false, `${mode}, snap ${snap}`); assert.deepEqual(hat(s.draft).meta, meta);
      bar.drag(stood - 0.1); bar.drag(stood); bar.drop(); assert.equal(s.dirty(), false, "twice in one drag"); assert.equal(s.canUndo, false);
      bar.drag(stood + 0.1); bar.drop(); s.undo(); assert.deepEqual(hat(s.draft).meta, meta);
      const say = (type, key) => { for (const [el, t, run] of on) if (el === bar.input && t === type) run({ key }); }, press = (by) => { say("keydown", "ArrowRight"); bar.drag(bar.at + by); bar.drop(); return bar.at; };
      if (snap) assert.deepEqual([press(0.005), press(0.005), press(-0.005), press(-0.005)], mode === "move" ? [0, 0.025, 0, -0.025] : [1.04, 1.08, 1.04, 1], `${mode}: a key goes to the next step`);
      if (snap) { say("pointerdown"); bar.drag(bar.at + 0.005); bar.drop(); assert.equal(bar.at, mode === "move" ? -0.025 : 1, "the mouse still snaps to the nearest"); }
      while (s.canUndo) s.undo();
    }
  }
});
test("staged preview failure labels stale preview, offers Try again, still saves, and recovers on retry or Undo", async () => {
  const page = fakePage("https://www.roblox.com/my/avatar"), El = page.body.constructor;
  El.prototype.replaceChildren = function (...k) { for (const x of [...this.kids]) x.remove?.(); this.kids = []; this.append(...k); };
  El.prototype.insertBefore = function (node, ref) { const i = ref ? this.kids.indexOf(ref) : -1; this.put(i >= 0 ? i : this.kids.length, node); return node; };
  if (!("dataset" in El.prototype)) Object.defineProperty(El.prototype, "dataset", { get() { return this._ds ??= {}; }, configurable: true });
  if (!("classList" in El.prototype)) Object.defineProperty(El.prototype, "classList", { get() { const self = this; return { contains: (c) => (self.getAttribute("class") ?? "").split(/\s+/).includes(c), toggle: (c, on) => { const s = new Set((self.getAttribute("class") ?? "").split(/\s+/).filter(Boolean)); if (on === undefined ? !s.has(c) : on) s.add(c); else s.delete(c); self.setAttribute("class", [...s].join(" ")); } }; }, configurable: true });
  document.createElementNS = (_, tag) => document.createElement(tag);
  const ui = globalThis.ui = { buttons: {}, mounts: 0, failNext: false };
  const el = `const el = () => document.createElement("div");`;
  const mod = await load(null, {
    code: `export { makeModel } from "./features/avatar/staged/model"; export { makeBar } from "./features/avatar/staged/bar";`,
    stub: {
      "ui": `${el} const make = (o) => { const e = el(); const b = { el: e, last: { disabled: !!o.disabled, busy: !!o.busy }, press: () => { if (!b.last.disabled) o.onPress?.(); }, rawPress: () => o.onPress?.(), set(p) { Object.assign(b.last, p); } }; ui.buttons[o.label] = b; return b; }; export const button = make, iconButton = make;`,
      "ui/float.shared": `export const openMenu = () => {}, openPopover = () => {};`,
      "ui/forms.shared": `${el} export const textField = () => ({ el: el(), input: { value: "" }, set() {} });`,
      "ui/icons": `export const iDown = "", iEye = "", iFull = "", iRedo = "", iUndo = "";`,
      "features/avatar/api/avatar.shared": `export const checkOutfitName = () => null, createOutfitStep = () => ({}), MAX_OUTFIT_NAME = 100, preview = async () => ({ error: "x" }), send = async () => ({ state: "done" }), viewer = () => 7;`,
      "features/avatar/net": `export const viewer = () => 7;`,
      "features/avatar/view.shared": `${el} export const away = (x, on) => { x.inert = on; }, picture = el;`,
      "features/avatar/public": `import { Avatar3dError } from "./features/avatar/viewer/model.shared"; export const loadViewer = async () => ({ mountViewer: () => { ui.mounts++; const fail = ui.failNext; return { ready: fail ? Promise.reject(new Avatar3dError("error", "render failed")) : Promise.resolve(), parts: () => [], orbit: () => null, cameraPos: () => null, setPartMatrix() {}, setHighlight() {}, setCamera() {}, resetView() {}, project: () => null, destroy() {} }; } });`,
    },
  });
  const timers = [];
  const ctx = { signal: new AbortController().signal, get: () => true, watch() {}, on() {}, after: (_ms, run) => { const item = { run, on: true }; timers.push(item); return () => { item.on = false; }; } };
  const flushTimers = async () => { for (const t of timers.splice(0)) if (t.on) t.run(); await later(5); };
  const { roblox, s } = setup();
  const m = mod.makeModel(ctx, s, { mode: "move", snap: false });
  mod.makeBar(ctx, s, m, () => {});
  await flushTimers();
  assert.equal(ui.mounts, 1, "initial 3D model built");
  assert.equal(ui.buttons["Save"].last.disabled, true, "not dirty yet");

  // Later render fails after user equips A(3)
  ui.failNext = true;
  s.toggle(A(3));
  await flushTimers();
  assert.equal(ui.mounts, 2);
  assert.equal(typeof m.isStale, "function", "model exposes stale state");
  assert.equal(m.isStale(), true, "model is marked stale after later render fails");
  assert.match(m.el.textContent, /out of date/i, "stale preview is clearly labeled");
  assert.ok(ui.buttons["Try again"], "Try again action is offered");
  assert.equal(ui.buttons["Try again"].el.hidden, false, "Try again button is visible");
  assert.equal(ui.buttons["Save"].last.disabled, false, "without 3D the user can still save");
  assert.equal(ui.buttons["More ways to save"].last.disabled, false);
  assert.equal(ui.buttons["Undo"].last.disabled, false, "Undo remains enabled");
  assert.equal(ui.buttons["Discard"].last.disabled, false, "Discard remains enabled");

  // Clicking Try again recovers the preview
  ui.failNext = false;
  ui.buttons["Try again"].press();
  await later(10);
  assert.equal(m.isStale(), false, "retry clears stale state");
  assert.equal(ui.buttons["Try again"].el.hidden, true, "Try again hides once fresh");
  assert.equal(ui.buttons["Save"].last.disabled, false);

  // Another render fails on A(4), then Undo returns to already-rendered draft A(3)
  ui.failNext = true;
  s.toggle(A(4));
  await flushTimers();
  assert.equal(m.isStale(), true);
  s.undo();
  await later(5);
  assert.equal(m.isStale(), false, "Undo back to already-rendered look clears stale state immediately");
  assert.equal(ui.buttons["Save"].last.disabled, false);

  // During the 700ms debounce delay before build() runs AND while ready is pending, Save stays disabled (fail closed)
  const pendingPrev = ui.buttons["Save"].rawPress;
  s.toggle(A(5));
  assert.equal(typeof m.isReady, "function", "model exposes isReady");
  assert.equal(m.isReady(), false, "not ready while waiting for debounced render");
  assert.equal(ui.buttons["Save"].last.disabled, true, "Save disabled during debounce delay before render");
  assert.equal(ui.buttons["More ways to save"].last.disabled, true, "More ways to save disabled during debounce delay");
  pendingPrev(); await later(5);
  assert.equal(roblox.sent.length, 0, "Save sends 0 writes during debounce delay");
  // Undo back to already-rendered shown draft re-enables immediately
  s.undo();
  await later(5);
  assert.equal(m.isReady(), true, "Undo back to shown draft restores ready immediately");
  assert.equal(ui.buttons["Save"].last.disabled, false);
  // Slider/gizmo refinement (unchanged definitionKey) stays ready and saveable
  s.begin(); s.refine(1, at(0.05)); s.end();
  await later(5);
  assert.equal(m.isReady(), true, "refinement with unchanged definitionKey stays ready");
  assert.equal(ui.buttons["Save"].last.disabled, false);

  // The preview fails for good: Save sends the draft all the same
  ui.failNext = true;
  s.toggle(A(6));
  await flushTimers();
  assert.equal(m.isStale(), true);
  ui.buttons["Save"].press(); await later(50);
  assert.equal(roblox.sent.length, 1, "Save sends without a preview");
});
