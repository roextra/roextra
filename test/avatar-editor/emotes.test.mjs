// Priority 7: separating emote preview from explicit slot assignment.
// Breaks if: clicking an emote card or submitting a link writes a slot without explicit Assign, canceling or leaving does not reset the stage to idle,
// duplicate rapid presses or delayed responses write more than once, a failed preview or remote conflict mutates saved slots, or pane-emotes allows concurrent double-save.
import assert from "node:assert/strict";
import test from "node:test";
import { fakePage, fakeRoblox, later, load } from "../kit.mjs";
import { A, CODE, loadPage, look, ME, worker } from "./frame.mjs";

const page = fakePage("chrome-extension://roxtra-test/avatar/page/index.html"), El = page.body.constructor;
El.prototype.replaceChildren = function (...k) { for (const x of [...this.kids]) x.remove?.(); this.kids = []; this.append(...k); };
const listen = El.prototype.addEventListener;
El.prototype.addEventListener = function (t, f, o) { (this.heard ??= {})[t] = f; listen.call(this, t, f, o); };
const clock = Date.now, step = { ahead: 0 };
Date.now = () => clock() + step.ahead;
await worker();

const ui = globalThis.ui = { cards: [], fields: {}, buttons: {}, seen: true, confirm: () => true };
const UI = "../../../../../ui", UI3 = "../../../ui", EL = `const el = () => document.createElement("div");`;
const uiStub = `${EL} const make = (o) => {
  const state = { label: o.label, disabled: !!o.disabled, busy: !!o.busy, pressed: o.pressed ?? null };
  const handle = { el: el(), state, o, set(p) { Object.assign(state, p); if (p.label) ui.buttons[p.label] = handle; } };
  ui.buttons[o.label] = handle;
  return handle;
}; export const button = make, iconButton = make, icon = el;`;
const flowStub = `${EL} export const emptyState = el, skeleton = el;`;
const stubs = {
  [UI]: uiStub,
  [UI3]: uiStub,
  [`${UI}/forms.shared`]: `${EL} export const textField = (o) => { const input = o.input = Object.assign(el(), { value: "", focus() {}, select() {} }); ui.fields[o.label] = o; return { el: el(), input, set(p) { Object.assign(o, p); if ("value" in p) input.value = p.value; } }; };`,
  [`${UI}/flow.shared`]: flowStub,
  [`${UI3}/flow.shared`]: flowStub,
  [`${UI3}/list.shared`]: `${EL} export const list = (o) => { let all = []; const render = () => { ui.rows = all.map((x) => ({ x, el: o.row(x) })); }; return { el: el(), items(l) { all = l; render(); }, refresh: render }; };`,
  [`${UI3}/window.shared`]: `export const confirm = async (o) => ui.confirm(o);`,
  [`${UI3}/icons`]: `export const iClose = "";`,
  "../../../view.shared": `${EL} export const failed = (t, x, again) => { ui.failed = { t, x, again }; return el(); }, picture = el;`,
  "../view.shared": `${EL} export const failed = (t, x, again) => { ui.failed = { t, x, again }; return el(); }, picture = el;`,
  "../cards": `${EL} export const cardEl = (e, o) => { const c = el(); c.className = o.on ? "it on" : "it"; const sub = el(); sub.className = "sub"; c.append(sub); ui.cards.push({ ...o, el: c, sub }); return c; }, mark = (c, on) => { c.className = on ? "it on" : "it"; };`,
  "../visible": `export const COVERED = "covered", sawIt = async () => ui.seen, watchBar = (x) => x;`,
};
const m = await loadPage(`
export * as emotes from "./features/avatar/editor/page/tools/emotes";
export * as paneEmotes from "./features/avatar/tools/pane-emotes";
export { makeStore } from "./features/avatar/editor/page/state";
export { setMe } from "./features/avatar/editor/page/net";
export { setCode } from "./features/avatar/editor/page/wire";
`, stubs);
m.setCode(CODE);
m.setMe(ME);

const until = async (ok, tries = 150) => { for (let i = 0; i < tries && !ok(); i++) await later(20); };
const resetUi = () => { ui.cards = []; ui.fields = {}; ui.buttons = {}; ui.rows = []; ui.seen = true; ui.confirm = () => true; ui.failed = undefined; };
const makeCtx = () => {
  const ac = new AbortController(), undos = [];
  return {
    signal: ac.signal,
    undo(fn) { undos.push(fn); },
    back() {},
    again: (fn) => fn().catch(() => {}),
    close() { ac.abort(); for (const fn of undos.splice(0)) fn(); },
  };
};
function makeEditor(actImpl) {
  step.ahead += 60_000;
  const doc = { look: look([A(1)]), bg: null }, store = m.makeStore(doc);
  store.reset(doc);
  const said = [], acts = [], hosted = [];
  return {
    store, me: ME, ctx: makeCtx(), said, acts, hosted,
    loaded: () => store.ready,
    issues: () => [],
    say: (text, kind) => said.push({ text, kind }),
    oops: (text, x) => said.push({ text, kind: "bad", x }),
    host: (x) => hosted.push(x),
    stage: {
      act(what, type) {
        acts.push({ what, type });
        if (actImpl) actImpl(what, type);
      },
    },
  };
}
const findBtn = (re) => {
  const k = Object.keys(ui.buttons).find((label) => re.test(label));
  return k ? ui.buttons[k] : null;
};
const slotBtn = (box, n) => box.querySelectorAll("button").find((b) => (b.getAttribute("aria-label") ?? "").startsWith(`Slot ${n}:`));
const clickSlot = (box, n) => slotBtn(box, n).heard.click({ isTrusted: true });

test("previewing via card click, slot click, or link lookup makes 0 writes; cancel/close/reopen leaves all 8 slots untouched and resets stage to idle", async () => {
  resetUi();
  let lookupResolve;
  const lookupGate = new Promise((ok) => { lookupResolve = ok; });
  const initial = [{ assetId: 101, assetName: "Wave", position: 1 }, { assetId: 102, assetName: "Cheer", position: 2 }];
  let serverEmotes = structuredClone(initial);
  const sent = [];
  fakeRoblox(async (q) => {
    const u = new URL(q.url);
    if (u.pathname.endsWith("/users/authenticated")) return { json: { id: ME } };
    if (q.method === "PATCH") { sent.push(q.body); return { json: { success: true } }; }
    if (u.pathname === "/v2/avatar/avatar") return { json: { playerAvatarType: "R15", assets: [], emotes: serverEmotes } };
    if (/items\/details/.test(u.pathname)) {
      const id = q.body?.items?.[0]?.id;
      if (id === 778) await lookupGate;
      return { json: { data: [{ id, itemType: "Asset", assetType: 61, name: id === 777 ? "Salute" : "LateBow" }] } };
    }
    return { json: { avatarInventoryItems: [801, 802, 803].map((id) => ({ itemId: id, itemName: `E${id}`, itemCategory: { itemType: 1, itemSubType: 61 } })) } };
  });

  const e = makeEditor(), c1 = makeCtx();
  const box1 = m.emotes.screen(e, c1);
  await until(() => ui.cards.length === 3 && !!slotBtn(box1, 1));

  // Slot click previews existing slot emote with 0 writes
  clickSlot(box1, 1);
  assert.deepEqual(e.acts.at(-1)?.what, { emote: 101 });
  assert.equal(sent.length, 0);

  // Card click previews emote with 0 writes
  ui.cards.find((c) => c.name === "E801").press();
  await later(40);
  assert.deepEqual(e.acts.at(-1)?.what, { emote: 801 });
  assert.equal(sent.length, 0, "clicking an emote card must not write a slot");

  // Link lookup previews emote with 0 writes
  ui.fields["Emote by link or ID"].onSubmit("777");
  await until(() => e.acts.at(-1)?.what?.emote === 777);
  await later(40);
  assert.equal(sent.length, 0, "submitting an emote link/ID must preview without writing");

  // Stop preview resets stage to idle with 0 writes
  const stopBtn = findBtn(/stop preview|cancel/i);
  assert.ok(stopBtn, "an explicit Stop preview / Cancel control must exist");
  stopBtn.o.onPress();
  assert.deepEqual(e.acts.at(-1)?.what, { move: "idle" });
  assert.equal(sent.length, 0);

  // Stale slow lookup aborted by switching away does not play or write
  ui.fields["Emote by link or ID"].onSubmit("778");
  await later(20);
  ui.cards.find((c) => c.name === "E802").press();
  assert.deepEqual(e.acts.at(-1)?.what, { emote: 802 });
  c1.close();
  assert.deepEqual(e.acts.at(-1)?.what, { move: "idle" }, "closing panel resets stage to idle");
  lookupResolve();
  await later(40);
  assert.equal(sent.length, 0);
  assert.deepEqual(e.acts.at(-1)?.what, { move: "idle" }, "late lookup after close must not restart playback");

  // Reopen: all 8 saved slots untouched
  resetUi();
  const c2 = makeCtx();
  const box2 = m.emotes.screen(e, c2);
  await until(() => !!slotBtn(box2, 8));
  assert.equal(slotBtn(box2, 1).getAttribute("aria-label"), "Slot 1: Wave");
  assert.equal(slotBtn(box2, 2).getAttribute("aria-label"), "Slot 2: Cheer");
  for (let n = 3; n <= 8; n++) assert.equal(slotBtn(box2, n).getAttribute("aria-label"), `Slot ${n}: empty`);
  assert.equal(sent.length, 0);
  c2.close();
});

test("explicit assignment persists strictly once under duplicate rapid clicks and delayed responses", async () => {
  resetUi();
  let releasePatch;
  let patchGate = null;
  let serverEmotes = [];
  let silentMode = false;
  let applyWhenSilent = true;
  const sent = [];

  fakeRoblox(async (q) => {
    const u = new URL(q.url);
    if (u.pathname.endsWith("/users/authenticated")) return { json: { id: ME } };
    if (q.method === "PATCH") {
      const models = q.body.avatarDefinition.updateAvatarConfig.emoteRequestModels;
      sent.push(models.map((x) => [x.assetId, x.position]));
      if (patchGate) await patchGate;
      if (silentMode) {
        if (applyWhenSilent) serverEmotes = models.map((x) => ({ ...x, assetName: `E${x.assetId}` }));
        return "lost";
      }
      serverEmotes = models.map((x) => ({ ...x, assetName: `E${x.assetId}` }));
      return { json: { success: true } };
    }
    if (u.pathname === "/v2/avatar/avatar") return { json: { playerAvatarType: "R15", assets: [], emotes: serverEmotes } };
    return { json: { avatarInventoryItems: [801, 802].map((id) => ({ itemId: id, itemName: `E${id}`, itemCategory: { itemType: 1, itemSubType: 61 } })) } };
  });

  const e = makeEditor(), c = makeCtx();
  const box = m.emotes.screen(e, c);
  await until(() => ui.cards.length === 2 && !!slotBtn(box, 1));

  // Select E801 (preview only)
  ui.cards.find((x) => x.name === "E801").press();
  assert.equal(sent.length, 0);

  // Rapid triple click on Assign while PATCH is delayed -> strictly 1 write
  const assignBtn = findBtn(/assign to slot 1|save to slot 1/i);
  assert.ok(assignBtn, "explicit Assign to slot 1 button must exist");
  patchGate = new Promise((ok) => { releasePatch = ok; });
  assignBtn.o.onPress();
  assignBtn.o.onPress();
  assignBtn.o.onPress();
  await until(() => sent.length === 1);
  await later(40);
  assert.equal(sent.length, 1, "rapid duplicate clicks must queue strictly 1 write");
  releasePatch();
  patchGate = null;
  await until(() => slotBtn(box, 1).getAttribute("aria-label") === "Slot 1: E801");
  assert.deepEqual(sent, [[[801, 1]]]);

  // Pressing Assign again without selecting another emote does nothing
  assignBtn.o.onPress();
  await later(40);
  assert.equal(sent.length, 1);

  // Covered button blocks write
  ui.cards.find((x) => x.name === "E802").press();
  ui.seen = false;
  const assign2 = findBtn(/assign to slot 2|save to slot 2/i);
  assert.ok(assign2);
  await assign2.o.onPress();
  await later(40);
  assert.equal(sent.length, 1, "covered button must not send");
  ui.seen = true;

  // Delayed/lost ("unknown") response where server DID apply: reconciled once, never replayed
  step.ahead += 60_000;
  silentMode = true;
  applyWhenSilent = true;
  assign2.o.onPress();
  await until(() => slotBtn(box, 2).getAttribute("aria-label") === "Slot 2: E802");
  assert.equal(sent.length, 2, "unknown response reconciled via read, never replayed");
  silentMode = false;

  // Rapid duplicate clicks on Empty slot 1 -> strictly 1 write
  step.ahead += 60_000;
  clickSlot(box, 1);
  const emptyBtn = findBtn(/^Empty slot 1$/);
  assert.ok(emptyBtn);
  patchGate = new Promise((ok) => { releasePatch = ok; });
  emptyBtn.o.onPress();
  emptyBtn.o.onPress();
  await until(() => sent.length === 3);
  releasePatch();
  patchGate = null;
  await until(() => slotBtn(box, 1).getAttribute("aria-label") === "Slot 1: empty");
  assert.equal(sent.length, 3);
  assert.deepEqual(sent[2], [[802, 2]]);

  // Already in slot 2: Assign to slot 2 stays disabled; switching to slot 1 enables Assign and moves it in 1 write
  ui.cards.find((x) => x.name === "E802").press();
  clickSlot(box, 2);
  const assignSame = findBtn(/^Assign to slot 2$/);
  assert.equal(assignSame.state.disabled, true, "assigning an emote already in that slot must stay disabled");
  assignSame.o.onPress();
  await later(40);
  assert.equal(sent.length, 3);
  clickSlot(box, 1);
  const assignMove = findBtn(/^Assign to slot 1$/);
  assert.equal(assignMove.state.disabled, false);
  step.ahead += 60_000;
  assignMove.o.onPress();
  await until(() => slotBtn(box, 1).getAttribute("aria-label") === "Slot 1: E802");
  assert.equal(sent.length, 4);
  assert.deepEqual(sent[3], [[802, 1]]);

  // Unknown response where server did NOT apply: reconciled via read, never replayed
  step.ahead += 60_000;
  ui.cards.find((x) => x.name === "E801").press();
  silentMode = true;
  applyWhenSilent = false;
  findBtn(/^Assign to slot 2$/).o.onPress();
  await until(() => sent.length === 5 && findBtn(/^Assign to slot 2$/).state.busy === false);
  await later(40);
  assert.equal(sent.length, 5, "unknown response without server apply must not replay");
  assert.equal(slotBtn(box, 2).getAttribute("aria-label"), "Slot 2: empty");
  silentMode = false;
  c.close();
});

test("link Preview button previews without writing, and reopening waits for an in-flight explicit save", async () => {
  resetUi();
  let releasePatch;
  const patchGate = new Promise((ok) => { releasePatch = ok; });
  let serverEmotes = [];
  const sent = [];
  fakeRoblox(async (q) => {
    const u = new URL(q.url);
    if (u.pathname.endsWith("/users/authenticated")) return { json: { id: ME } };
    if (q.method === "PATCH") {
      const models = q.body.avatarDefinition.updateAvatarConfig.emoteRequestModels;
      sent.push(models.map((x) => [x.assetId, x.position]));
      await patchGate;
      serverEmotes = models.map((x) => ({ ...x, assetName: "Salute" }));
      return { json: { success: true } };
    }
    if (u.pathname === "/v2/avatar/avatar") return { json: { playerAvatarType: "R15", assets: [], emotes: serverEmotes } };
    if (/items\/details/.test(u.pathname)) return { json: { data: [{ id: 777, itemType: "Asset", assetType: 61, name: "Salute" }] } };
    return { json: { avatarInventoryItems: [] } };
  });

  const e = makeEditor(), c1 = makeCtx();
  const box1 = m.emotes.screen(e, c1);
  await until(() => !!slotBtn(box1, 1));
  ui.fields["Emote by link or ID"].input.value = "https://www.roblox.com/catalog/777/Salute";
  findBtn(/^Preview$/).o.onPress();
  await until(() => e.acts.at(-1)?.what?.emote === 777);
  assert.equal(sent.length, 0);

  // Explicit assign, then close panel mid-flight and reopen immediately
  findBtn(/^Assign to slot 1$/).o.onPress();
  await until(() => sent.length === 1);
  c1.close();
  assert.deepEqual(e.acts.at(-1)?.what, { move: "idle" });

  resetUi();
  const c2 = makeCtx();
  const box2 = m.emotes.screen(e, c2);
  await later(30);
  assert.equal(slotBtn(box2, 1), undefined, "reopened panel waits for in-flight save before reading slots");
  releasePatch();
  await until(() => !!slotBtn(box2, 1));
  assert.equal(slotBtn(box2, 1).getAttribute("aria-label"), "Slot 1: Salute");
  assert.equal(sent.length, 1);
  assert.deepEqual(e.said, [{ text: "Salute is in slot 1", kind: "good" }]);
  c2.close();
});

test("failed preview/movement and diffEmotes conflict leave saved slots unchanged", async () => {
  resetUi();
  let serverEmotes = [{ assetId: 101, assetName: "Wave", position: 1 }];
  const sent = [];
  fakeRoblox(async (q) => {
    const u = new URL(q.url);
    if (u.pathname.endsWith("/users/authenticated")) return { json: { id: ME } };
    if (q.method === "PATCH") { sent.push(q.body); return { json: { success: true } }; }
    if (u.pathname === "/v2/avatar/avatar") return { json: { playerAvatarType: "R15", assets: [], emotes: serverEmotes } };
    return { json: { avatarInventoryItems: [801, 802].map((id) => ({ itemId: id, itemName: `E${id}`, itemCategory: { itemType: 1, itemSubType: 61 } })) } };
  });

  let failPreview = true;
  const e = makeEditor((what) => { if (failPreview && "emote" in what) throw new Error("movement failed"); });
  const c = makeCtx();
  const box = m.emotes.screen(e, c);
  await until(() => ui.cards.length === 2 && !!slotBtn(box, 1));

  // Failed preview leaves saved slots untouched (0 writes)
  ui.cards.find((x) => x.name === "E801").press();
  await later(40);
  assert.equal(sent.length, 0);
  assert.equal(slotBtn(box, 1).getAttribute("aria-label"), "Slot 1: Wave");
  assert.equal(slotBtn(box, 2).getAttribute("aria-label"), "Slot 2: empty");

  // Remote conflict detected via diffEmotes: 0 writes, slots refreshed to remote state
  failPreview = false;
  ui.cards.find((x) => x.name === "E802").press();
  serverEmotes = [{ assetId: 900, assetName: "RemoteDance", position: 1 }];
  const assign2 = findBtn(/assign to slot 2|save to slot 2/i);
  assert.ok(assign2);
  assign2.o.onPress();
  await until(() => /changed somewhere else/i.test(box.querySelector("[role=status]").textContent));
  assert.equal(sent.length, 0, "diffEmotes conflict must send 0 writes");
  assert.equal(slotBtn(box, 1).getAttribute("aria-label"), "Slot 1: RemoteDance");
  assert.equal(slotBtn(box, 2).getAttribute("aria-label"), "Slot 2: empty");
  c.close();
});

test("pane-emotes: draft edits make 0 writes, Undo reverts, and concurrent Review and save writes strictly once", async () => {
  resetUi();
  let serverEmotes = [{ assetId: 101, assetName: "Wave", position: 1 }];
  const sent = [];
  let releaseConfirm;
  ui.confirm = () => new Promise((ok) => { releaseConfirm = () => ok(true); });
  fakeRoblox(async (q) => {
    const u = new URL(q.url);
    if (u.pathname.endsWith("/users/authenticated")) return { json: { id: ME } };
    if (q.method === "PATCH") {
      const models = q.body.avatarDefinition.updateAvatarConfig.emoteRequestModels;
      sent.push(models.map((x) => [x.assetId, x.position]));
      serverEmotes = models.map((x) => ({ ...x, assetName: `E${x.assetId}` }));
      return { json: { success: true } };
    }
    if (u.pathname === "/v2/avatar/avatar") return { json: { playerAvatarType: "R15", assets: [], emotes: serverEmotes } };
    return { json: { avatarInventoryItems: [{ itemId: 801, itemName: "Dance", itemCategory: { itemType: 1, itemSubType: 61 } }] } };
  });

  step.ahead += 60_000;
  const kept = new Map(), says = [], c = makeCtx();
  const desk = { uid: ME, keep: (k, init) => { if (!kept.has(k)) kept.set(k, init()); return kept.get(k); }, say: (text, kind) => says.push({ text, kind }) };
  m.paneEmotes.pane(c, desk);
  await until(() => ui.buttons["Put in slot 2"]);

  // Draft edit + Undo makes 0 writes
  ui.buttons["Put in slot 2"].o.onPress();
  assert.equal(sent.length, 0);
  assert.equal(ui.buttons["Undo changes"].state.disabled, false);
  ui.buttons["Undo changes"].o.onPress();
  assert.equal(sent.length, 0);
  assert.equal(ui.buttons["Undo changes"].state.disabled, true);

  // Edit again and trigger Review and save twice rapidly while confirm is pending -> strictly 1 write
  ui.buttons["Put in slot 2"].o.onPress();
  const saveBtn = ui.buttons["Review and save"];
  const confirmCalls = [];
  let pendingConfirm;
  ui.confirm = () => { confirmCalls.push(1); return new Promise((ok) => { pendingConfirm = () => ok(true); }); };
  saveBtn.o.onPress();
  saveBtn.o.onPress();
  await later(20);
  assert.equal(confirmCalls.length, 1, "rapid double press on Review and save must not open two confirms");
  pendingConfirm();
  await until(() => sent.length === 1);
  await later(40);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], [[101, 1], [801, 2]]);

  // Remote conflict in pane-emotes: sends 0 writes, updates saved state so Undo changes reveals remote slots
  step.ahead += 60_000;
  ui.buttons["Empty slot 2"].o.onPress();
  serverEmotes = [{ assetId: 999, assetName: "RemoteWave", position: 1 }];
  ui.confirm = () => true;
  ui.buttons["Review and save"].o.onPress();
  await until(() => says.some((s) => /changed somewhere else/i.test(s.text)));
  assert.equal(sent.length, 1, "remote conflict in pane-emotes must send 0 writes");
  ui.buttons["Undo changes"].o.onPress();
  assert.equal(kept.get("emotes").draft[0]?.assetId, 999);
  c.close();
});

test("stale valid link lookup resolving after an invalid link submission never clears error or enables Assign", async () => {
  resetUi();
  let release778;
  const sent = [];
  fakeRoblox(async (q) => {
    const u = new URL(q.url);
    if (u.pathname.endsWith("/users/authenticated")) return { json: { id: ME } };
    if (q.method === "PATCH") { sent.push(q.body); return { json: { success: true } }; }
    if (u.pathname === "/v2/avatar/avatar") return { json: { playerAvatarType: "R15", assets: [], emotes: [] } };
    if (/items\/details/.test(u.pathname)) {
      await new Promise((ok) => { release778 = ok; });
      return { json: { data: [{ id: 778, itemType: "Asset", assetType: 61, name: "LateBow" }] } };
    }
    return { json: { avatarInventoryItems: [] } };
  });

  const e = makeEditor(), c = makeCtx();
  const box = m.emotes.screen(e, c);
  await until(() => !!slotBtn(box, 1));

  // Start slow valid lookup for 778, then submit invalid link before 778 responds
  ui.fields["Emote by link or ID"].onSubmit("778");
  await until(() => !!release778);
  ui.fields["Emote by link or ID"].onSubmit("not-a-link");
  assert.equal(ui.fields["Emote by link or ID"].error, "That is not an emote");

  // Resolve 778 late: error must stay and Assign must remain disabled
  release778();
  await later(40);
  assert.equal(ui.fields["Emote by link or ID"].error, "That is not an emote", "late 778 must not clear invalid-link error");
  assert.equal(findBtn(/^Assign to slot 1$/).state.disabled, true, "late 778 must not enable Assign");
  assert.equal(e.acts.some((a) => a.what?.emote === 778), false, "late 778 must not preview");
  assert.equal(sent.length, 0);
  c.close();
});

test("real async missing clip failure from motion.ts clears Previewing, keeps Assign, and leaves a newer selection alone", async () => {
  resetUi();
  const { makeMotion } = await load("features/avatar/editor/engine/motion.ts");
  const sent = [];
  fakeRoblox(async (q) => {
    const u = new URL(q.url);
    if (u.pathname.endsWith("/users/authenticated")) return { json: { id: ME } };
    if (q.method === "PATCH") { sent.push(q.body); return { json: { success: true } }; }
    if (u.pathname === "/v2/avatar/avatar") return { json: { playerAvatarType: "R15", assets: [], emotes: [] } };
    return { json: { avatarInventoryItems: [801, 802].map((id) => ({ itemId: id, itemName: `E${id}`, itemCategory: { itemType: 1, itemSubType: 61 } })) } };
  });

  const unmoved = new Set(), clipGates = {};
  const validClip = { id: 802, names: [], controls: [], rate: 30, steps: 1, long: 0, hip: 2, strong: false, marks: [], table: new Float32Array(0), face: new Float32Array(0) };
  const motion = makeMotion(
    (id) => id === 801 ? new Promise((ok) => { clipGates[801] = () => ok({ clip: null }); }) : Promise.resolve({ clip: validClip }),
    () => {},
    (play) => { for (const fn of unmoved) fn(play); },
  );
  await motion.take({ figure: { type: "R15", bones: [], moves: { idle: [[900, 1]] }, face: null, calm: true, armed: false, hip: 2 }, bones: [] });

  const e = makeEditor();
  e.stage.onUnmoved = (fn, signal) => { unmoved.add(fn); signal.addEventListener("abort", () => unmoved.delete(fn), { once: true }); };
  e.stage.act = (what, type) => { e.acts.push({ what, type }); motion.play(what); return what; };

  const c = makeCtx();
  const box = m.emotes.screen(e, c);
  await until(() => ui.cards.length === 2 && !!slotBtn(box, 1));

  // Click E801: initially previewing, then async motion.ts clip failure arrives
  const card801 = ui.cards.find((x) => x.name === "E801");
  card801.press();
  await until(() => !!clipGates[801]);
  assert.equal(findBtn(/^Assign to slot 1$/).state.disabled, false);
  clipGates[801]();
  await later(40);
  assert.equal(findBtn(/^Assign to slot 1$/).state.disabled, false, "an emote you own can be assigned without its preview");
  assert.match(box.querySelector("[role=status]").textContent, /couldn't preview E801.*to save it anyway/i);
  assert.equal(sent.length, 0);

  // Stale missing clip for 801 must not clobber newer selection 802
  clipGates[801] = undefined;
  card801.press();
  await until(() => !!clipGates[801]);
  ui.cards.find((x) => x.name === "E802").press();
  clipGates[801]();
  await later(40);
  assert.equal(findBtn(/^Assign to slot 1$/).state.disabled, false, "newer E802 selection stays assignable");
  assert.match(box.querySelector("[role=status]").textContent, /Previewing E802/);

  // The one without a preview is really sent
  clipGates[801] = undefined;
  card801.press();
  await until(() => !!clipGates[801]);
  clipGates[801]();
  await later(40);
  findBtn(/^Assign to slot 1$/).o.onPress();
  await until(() => sent.length === 1);
  assert.match(JSON.stringify(sent[0]), /801/);
  c.close();
});
