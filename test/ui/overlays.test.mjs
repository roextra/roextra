import assert from "node:assert/strict";
import { test } from "node:test";
import { fakePage, load } from "../kit.mjs";

// Keep the actual kit handlers. Simulate layout, a browser without shared sheets, and roots opaque to the page.
const { body, el, stats } = fakePage(), roots = new Map(), watched = new Set();
Object.assign(globalThis, {
  Node: HTMLElement, innerWidth: 1200, innerHeight: 800, cancelAnimationFrame: clearTimeout,
  ShadowRoot: class extends HTMLElement {},
  ResizeObserver: class {
    nodes = new Set();
    observe(e) { watched.add(e); this.nodes.add(e); }
    disconnect() { for (const e of this.nodes) watched.delete(e); this.nodes.clear(); }
  },
});
document.getElementById = (id) => document.querySelector("#" + id);
const proto = HTMLElement.prototype, matches = proto.matches;
Object.defineProperties(proto, {
  isConnected: { get() { const root = this.getRootNode(); return root === document || !!root.host?.isConnected; } },
  childElementCount: { get() { return this.children.length; } },
  lastElementChild: { get() { return this.children.at(-1); } },
  disabled: {
    get() { return this.getAttribute("disabled") !== null; },
    set(on) {
      if (on) this.setAttribute("disabled", ""); else this.removeAttribute("disabled");
      const root = this.getRootNode();
      if (on && root.activeElement === this) root.activeElement = root === document ? body : null;
    },
  },
  id: { get() { return this.getAttribute("id"); }, set(s) { this.setAttribute("id", s); } },
});
Object.assign(proto, {
  classList: { contains() { return false; }, toggle() {}, add() {} }, dataset: {},
  appendChild(k) { this.append(k); }, prepend(k) { this.put(0, k); },
  attachShadow() {
    const root = new ShadowRoot("root");
    root.host = this; root.mode = "closed"; roots.set(this, root);
    return root;
  },
  getRootNode() { return this.parentElement?.getRootNode() ?? this; },
  focus() { if (!this.disabled) this.getRootNode().activeElement = this; },
  matches(s) { return s.startsWith(":") ? !!this.hold : matches.call(this, s); },
  getBoundingClientRect() { return this.rect ?? { width: 60, top: 40, bottom: 80 }; },
  showPopover() {}, showModal() {}, close() {}, scrollIntoView() {},
});
const ui = await load(null, {
  code: `export { each } from "./core"; export * from "./ui/index"; export * from "./ui/dialog"; export * from "./ui/toast"; export * from "./ui/dock"; export * from "./ui/menu";`,
  stub: {
    "ui/index": `export * from "./ui/dom"; export * from "./ui/style";
      export const real = () => true, AWAY = {}, EASE = {}, MS = {}, moving = () => false, run = (_, end) => end?.(), pose = () => ({}), glide = () => {}, oops = () => {}, mask = (e) => e;
      export const icon = () => document.createElement("i"), button = () => ({ el: document.createElement("button") }), iconButton = button;`,
    "ui/flow.shared": "export const reorder = (_, change) => change()",
    "ui/motion/morph": "export const morph = () => {}, unmorph = (_, from, done) => done()",
    "ui/motion/engine": "export const still = () => true",
  },
});
const fire = (target, type, init = {}) => EventTarget.prototype.dispatchEvent.call(target, Object.assign(new Event(type, { cancelable: true }), init));
const mount = (into = body, options = { closed: true }) => {
  const host = el("div"); into.append(host);
  return ui.mount(host, options);
};
const all = (sel) => [...roots].filter(([host]) => host.isConnected).flatMap(([, root]) => root.querySelectorAll(sel));

test("closing a dialog restores the trigger through two opaque roots", () => {
  const outer = mount(), inner = mount(outer.box), trigger = el("button");
  inner.box.append(trigger);
  outer.host.focus(); inner.host.focus(); trigger.focus();
  const dialog = ui.openDialog({ title: "Test", body: "Question" });
  roots.get(inner.host).activeElement = null;
  dialog.close();
  assert.equal(roots.get(inner.host).activeElement === trigger, true);
  outer.destroy();
});

test("fallback style count stays bounded with late kit additions and sealed tokens", () => {
  const a = mount(body, { css: ".local{color:red}" }), b = mount(body, { sealed: true });
  for (let i = 0; i < 5; i++) ui.use(".test" + i + "{color:var(--rx-text)}");
  for (const x of [a, b]) {
    const root = roots.get(x.host);
    assert.ok(root.querySelectorAll("style").length <= 2);
    assert.match(root.textContent, /\.test4/);
    if (x === b) assert.doesNotMatch(root.textContent, /--rx-text/);
    else assert.ok(root.textContent.indexOf(".local") > root.textContent.indexOf(".test4"), "local CSS is last");
    x.destroy();
  }
});

test("Escape while composing keeps the dialog open", () => {
  const d = ui.openDialog({ title: "Test", body: "Name" });
  try {
    fire(d.el, "keydown", { key: "Escape", isComposing: true });
    assert.equal(d.el.inert, undefined);
    fire(d.el, "keydown", { key: "Escape" });
    assert.equal(d.el.inert, true);
  } finally { d.close(); }
});

test("scrim consumes a wheel event without blocking zoom", () => {
  const d = ui.openDialog({ title: "Test", body: "Name" });
  try {
    const scrim = d.el.querySelector(".k-sc");
    assert.equal(fire(scrim, "wheel"), false);
    assert.equal(fire(scrim, "wheel", { ctrlKey: true }), true);
  } finally { d.close(); }
});

test("a composing Escape does not close the list", () => {
  const pick = ui.select({ label: "Role", value: "0", choices: [{ value: "0", label: "All" }] });
  body.append(pick.el);
  fire(pick.el, "click");
  dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape", isComposing: true }));
  const state = pick.el.getAttribute("aria-expanded");
  dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape" }));
  assert.equal(state, "true");
  assert.equal(pick.el.getAttribute("aria-expanded"), "false");
});

test("a delayed role replacement or disable closes stale choices", async () => {
  const choices = [{ value: "0", label: "All" }, { value: "1", label: "Guest" }], calls = [];
  const pick = ui.select({ label: "Role", value: "0", choices, onChange: (id) => calls.push(id) });
  body.append(pick.el);
  for (const change of [{ choices: choices.slice(0, 1) }, { disabled: true }]) {
    fire(pick.el, "click");
    assert.equal(pick.el.getAttribute("aria-expanded"), "true");
    const removed = all("[role=option]").at(-1);
    pick.set(await Promise.resolve(change));
    fire(removed, "click");
    assert.equal(pick.el.getAttribute("aria-expanded"), "false");
    assert.equal(document.activeElement === (change.disabled ? body : pick.el), true);
  }
  assert.deepEqual(calls, []);
});

test("temporary notices cannot evict persistent actions", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const notes = ["A", "B", "C", "Temp", "D", "Temp2", "Temp3", "Temp4"].map((text) =>
    ui.toast({ text, ms: text.startsWith("Temp") ? 5000 : 0, action: { label: "Bring back", onPress() {} } }));
  try {
    assert.deepEqual(all(".k-ts").map((e) => e.textContent), ["Temp4", "Temp3", "Temp2", "D", "C", "B", "A"]);
    t.mock.timers.tick(5001);
    assert.deepEqual(all(".k-ts").map((e) => e.textContent), ["D", "C", "B", "A"]);
  } finally { notes.forEach((n) => n.close()); t.mock.timers.tick(400); }
});

test("plain notices collapse only within the same lifetime", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const notes = [0, 0, 5000, 5000].map((ms) => ui.toast({ text: "Same", ms }));
  try {
    assert.equal(all(".k-ts").length, 2);
    t.mock.timers.tick(5000);
    assert.equal(all(".k-ts").length, 1);
    for (let i = 0; i < 2; i++) notes.push(ui.toast({ text: "Same", ms: 0, action: { label: "Undo", onPress() {} } }));
    notes.push(ui.toast({ text: "Same", ms: 0 }));
    assert.equal(all(".k-ts").length, 3, "identical actions stay separate");
  } finally { notes.forEach((n) => n.close()); t.mock.timers.tick(400); }
});

test("Undo expiry waits for both pointer and focus to leave", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const undo = ui.undoable("Removed", () => {}), note = all(".k-ts")[0];
  try {
    note.hold = true;
    fire(note, "focusin"); fire(note, "pointerleave");
    undo.set({ text: "Removed again" });
    t.mock.timers.tick(8100);
    assert.equal(all(".k-ts").length, 1);
    note.hold = false; fire(note, "focusout");
    t.mock.timers.tick(8100);
    assert.equal(all(".k-ts").length, 0);
  } finally { undo.close(); t.mock.timers.tick(400); }
});

test("right dock tracks late, replaced, resized and removed chat, then stops observing", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const before = stats.observers, stop = ui.each(".unrelated", () => {}), shared = stats.observers;
  const item = el("button"), leave = ui.dock(item, "right"), col = item.parentElement;
  const frame = async () => { await Promise.resolve(); t.mock.timers.tick(1); };
  const chat = (height) => Object.assign(el("div", { id: "chat-container" }), { rect: { top: 800 - height, bottom: 800, left: 920, width: 280, height } });
  const a = chat(200), b = chat(340);
  try {
    assert.equal(stats.observers, shared, "no second page observer while chat is absent");
    body.append(a); await frame();
    assert.equal(col.style.marginBottom, "200px");
    a.remove(); body.append(b); await frame();
    assert.equal(col.style.marginBottom, "340px");
    assert.ok(watched.has(b) && !watched.has(a));
    b.rect.top = 400; dispatchEvent(new Event("resize"));
    assert.equal(col.style.marginBottom, "400px");
    const child = chat(480);
    child.removeAttribute("id");
    b.append(child); await Promise.resolve();
    assert.equal(col.style.marginBottom, "480px");
    child.remove(); await Promise.resolve();
    assert.equal(col.style.marginBottom, "400px");
    b.remove(); await frame();
    assert.equal(col.style.marginBottom, "");
    assert.equal(stats.observers, shared);
  } finally { leave(); t.mock.timers.tick(400); stop(); }
  assert.equal(stats.observers, before);
  assert.equal(watched.size, 0);
  body.append(a); await Promise.resolve(); dispatchEvent(new Event("resize"));
  assert.equal(col.style.marginBottom, "", "resize listener is gone");
  a.remove();
});

test("removing the dock host also disconnects chat listeners", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const before = stats.observers, chat = el("div", { class: "react-chat-root" }), item = el("button");
  body.append(chat);
  const leave = ui.dock(item, "right");
  try {
    assert.ok(watched.has(chat));
    item.getRootNode().host.remove(); await Promise.resolve(); t.mock.timers.tick(1);
    assert.equal(stats.observers, before);
    assert.equal(watched.size, 0);
  } finally { leave(); t.mock.timers.tick(400); chat.remove(); }
});

test("side window keeps the real header clear as it grows", () => {
  const header = el("header", { id: "header" });
  header.rect = { bottom: 40 }; body.append(header);
  const panel = ui.openDialog({ title: "Layout", at: "side", body: "Edit" });
  try {
    assert.equal(panel.el.style.top, "40px");
    header.rect.bottom = 82;
    dispatchEvent(new Event("resize"));
    assert.equal(panel.el.style.top, "82px");
    assert.equal(panel.el.style.height, "calc(100% - 82px)");
    panel.close(); header.rect.bottom = 20; dispatchEvent(new Event("resize"));
    assert.equal(panel.el.style.top, "82px", "resize listener is gone");
  } finally { panel.close(); header.remove(); }
});

test("Sidebar moves back on screen when narrow and returns beside the menu when wide", async () => {
  const nav = el("nav", { id: "left-navigation-container" });
  nav.rect = { width: 289, height: 600, left: 0, right: 289 }; body.append(nav);
  globalThis.getComputedStyle = () => ({ visibility: "visible" });
  const editor = await load("features/look/editor/editor.ts", { stub: {
    "features/look/editor/store": "export const editLayout = null, undoLayout = null, homeBox = null",
    "ui/list.shared": "export const sortable = null",
    "features/look/public": "export const watchLayout = () => {}",
    "ui/flow.shared": "export const tabs = (o) => ({ set: (p) => o.panel(p.value) }), disclosure = () => ({}), reorder = null",
    "ui": "export const button = () => ({}), EASE = {}, MS = {}, icon = null, iconButton = null, run = null",
    "ui/forms.shared": "export const toggle = () => ({ set() {} }), textField = () => ({})",
    "ui/window.shared": "export const confirm = null, openDialog = (opts) => globalThis.panel = { el: document.createElement('dialog'), root: {host: {}}, close: opts.onClose }",
    "ui/toast.shared": "export const copy = null, undoable = null, toast = () => { throw Error('editor failed'); }",
    "core": "export const watchSettings = () => () => {}, setting = () => true, motion = {}, report = null, h = () => null, hides = null, wrote = null",
  } });
  await editor.open("sidebar");
  try {
    assert.equal(panel.el.style.left, "289px");
    globalThis.innerWidth = 480; dispatchEvent(new Event("resize"));
    assert.equal(panel.el.style.left, "");
    globalThis.innerWidth = 1200; dispatchEvent(new Event("resize"));
    assert.equal(panel.el.style.left, "289px");
    await editor.open("more");
    globalThis.innerWidth = 480; dispatchEvent(new Event("resize"));
    assert.equal(panel.el.style.left, "");
    globalThis.innerWidth = 1200; dispatchEvent(new Event("resize"));
    assert.equal(panel.el.style.left, "", "More no longer needs to stand beside Sidebar");
  } finally { panel.close(); nav.remove(); globalThis.innerWidth = 1200; }
});
