// Focused UI lifecycle & usability tests for Theme Creator and Theme Packs (Node DOM harness, fake storage, delayed ops).
import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeChrome, later, load } from "../kit.mjs";

function installDom() {
  const beforeUnload = new Set();
  const resizeObservers = new Set();

  class FakeClassList {
    constructor(el) { this.el = el; }
    _list() { return (this.el.getAttribute("class") ?? "").split(/\s+/).filter(Boolean); }
    _set(arr) { if (arr.length) this.el.attrs.set("class", arr.join(" ")); else this.el.attrs.delete("class"); }
    add(...names) { const s = new Set(this._list()); for (const n of names) if (n) s.add(n); this._set([...s]); }
    remove(...names) { const s = new Set(this._list()); for (const n of names) s.delete(n); this._set([...s]); }
    toggle(name, force) {
      const s = new Set(this._list()), has = s.has(name), next = force === undefined ? !has : Boolean(force);
      if (next) s.add(name); else s.delete(name);
      this._set([...s]); return next;
    }
    contains(name) { return this._list().includes(name); }
  }

  class FakeNode extends EventTarget {
    constructor(nodeType) { super(); this.nodeType = nodeType; this.parentNode = null; }
    get parentElement() { return this.parentNode instanceof FakeEl ? this.parentNode : null; }
    get isConnected() { let x = this; while (x.parentNode) x = x.parentNode; return x === doc; }
    getRootNode() { let x = this; while (x.parentNode) x = x.parentNode; return x; }
    remove() {
      const p = this.parentNode;
      if (!p) return;
      const i = p.childNodes.indexOf(this);
      if (i >= 0) p.childNodes.splice(i, 1);
      this.parentNode = null;
    }
  }

  class FakeText extends FakeNode {
    constructor(data) { super(3); this.data = String(data); }
    get textContent() { return this.data; }
    set textContent(v) { this.data = String(v); }
  }

  class FakeComment extends FakeNode {
    constructor(data) { super(8); this.nodeValue = String(data); this.data = String(data); }
    replaceWith(...nodes) {
      const p = this.parentNode;
      if (!p) return;
      const i = p.childNodes.indexOf(this);
      p.childNodes.splice(i, 1);
      this.parentNode = null;
      let at = i;
      for (const n of nodes) {
        const kid = typeof n === "string" ? new FakeText(n) : n;
        if (kid.parentNode) kid.remove();
        p.childNodes.splice(at++, 0, kid);
        kid.parentNode = p;
      }
    }
  }

  class FakeEl extends FakeNode {
    constructor(tag) {
      super(1);
      this.localName = tag.toLowerCase();
      this.childNodes = [];
      this.attrs = new Map();
      this.style = { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } };
      this.classList = new FakeClassList(this);
      this.inert = false;
      this.disabled = false;
      this._value = "";
      this.offsetWidth = 100;
      this.offsetHeight = 32;
      this.offsetLeft = 0;
      this.offsetTop = 0;
      this.clientWidth = 1280;
      this.clientLeft = 0;
      this.clientTop = 0;
      this.scrollLeft = 0;
      this.scrollTop = 0;
      this.dataset = new Proxy({}, {
        get: (_, k) => this.attrs.get(`data-${String(k).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`),
        set: (_, k, v) => { this.attrs.set(`data-${String(k).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`, String(v)); return true; },
        deleteProperty: (_, k) => { this.attrs.delete(`data-${String(k).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`); return true; },
      });
    }
    get tagName() { return this.localName.toUpperCase(); }
    get children() { return this.childNodes.filter((k) => k instanceof FakeEl); }
    get childElementCount() { return this.children.length; }
    get firstChild() { return this.childNodes[0] ?? null; }
    get nextElementSibling() { const a = this.parentNode?.children ?? []; return a[a.indexOf(this) + 1] ?? null; }
    get id() { return this.attrs.get("id") ?? ""; }
    set id(v) { this.attrs.set("id", String(v)); }
    get className() { return this.attrs.get("class") ?? ""; }
    set className(v) { if (v) this.attrs.set("class", String(v)); else this.attrs.delete("class"); }
    get hidden() { return this.attrs.has("hidden"); }
    set hidden(v) { if (v) this.attrs.set("hidden", ""); else this.attrs.delete("hidden"); }
    get value() { return this._value; }
    set value(v) { this._value = String(v); }
    get placeholder() { return this.attrs.get("placeholder") ?? ""; }
    set placeholder(v) { if (v === "" || v == null) this.attrs.delete("placeholder"); else this.attrs.set("placeholder", String(v)); }
    get tabIndex() { return Number(this.attrs.get("tabindex") ?? -1); }
    set tabIndex(v) { this.attrs.set("tabindex", String(v)); }
    get textContent() { return this.childNodes.map((k) => k.textContent ?? "").join(""); }
    set textContent(v) { for (const k of [...this.childNodes]) k.parentNode = null; this.childNodes = v === "" ? [] : [new FakeText(v)]; if (this.childNodes[0]) this.childNodes[0].parentNode = this; }
    getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
    setAttribute(k, v) { this.attrs.set(k, String(v)); if (k === "value") this._value = String(v); if (k === "disabled") this.disabled = true; }
    removeAttribute(k) { this.attrs.delete(k); if (k === "disabled") this.disabled = false; }
    hasAttribute(k) { return this.attrs.has(k); }
    toggleAttribute(k, force) { const on = force === undefined ? !this.attrs.has(k) : Boolean(force); if (on) this.attrs.set(k, ""); else this.attrs.delete(k); return on; }
    appendChild(n) { const kid = typeof n === "string" ? new FakeText(n) : n; if (kid.parentNode) kid.remove(); this.childNodes.push(kid); kid.parentNode = this; return kid; }
    append(...list) { for (const x of list) if (x !== null && x !== undefined && x !== false) this.appendChild(x); }
    prepend(...list) {
      let at = 0;
      for (const x of list) {
        if (x === null || x === undefined || x === false) continue;
        const kid = typeof x === "string" ? new FakeText(x) : x;
        if (kid.parentNode) kid.remove();
        this.childNodes.splice(at++, 0, kid);
        kid.parentNode = this;
      }
    }
    insertBefore(n, ref) {
      if (n.parentNode) n.remove();
      const i = ref ? this.childNodes.indexOf(ref) : -1;
      if (i < 0) this.childNodes.push(n); else this.childNodes.splice(i, 0, n);
      n.parentNode = this;
      return n;
    }
    replaceChildren(...list) { for (const k of [...this.childNodes]) k.parentNode = null; this.childNodes = []; this.append(...list); }
    contains(x) { for (let p = x; p; p = p.parentNode) if (p === this) return true; return false; }
    focus() { const r = this.getRootNode(); r.activeElement = this; }
    scrollIntoView() {}
    checkVisibility() { for (let p = this; p instanceof FakeEl; p = p.parentNode) if (p.hidden) return false; return true; }
    getBoundingClientRect() { return { left: 10, top: 10, right: 110, bottom: 42, width: 100, height: 32 }; }
    matches(sel) { return sel.split(",").some((s) => matchChain(this, s.trim())); }
    closest(sel) { for (let x = this; x instanceof FakeEl; x = x.parentNode) if (x.matches(sel)) return x; return null; }
    querySelectorAll(sel) {
      const out = [];
      const walk = (e) => { for (const k of e.children) { if (k.matches(sel)) out.push(k); walk(k); } };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  }

  function matchSimple(el, part) {
    if (!part) return false;
    let s = part.replace(/^:scope\s*>\s*/, "");
    let m;
    while ((m = /^(?:([a-z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:(=|"=|\*=)(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]|:not\(([^)]+)\)|:focus-within|:empty)/.exec(s))) {
      s = s.slice(m[0].length);
      if (m[1] && el.localName !== m[1].toLowerCase()) return false;
      if (m[2] && el.id !== m[2]) return false;
      if (m[3] && !el.classList.contains(m[3])) return false;
      if (m[4]) {
        const val = el.getAttribute(m[4]);
        if (val === null) return false;
        const expected = m[6] ?? m[7] ?? m[8];
        if (m[5] === "=" && val !== expected) return false;
        if (m[5] === "*=" && !val.includes(expected)) return false;
      }
      if (m[9] && matchSimple(el, m[9])) return false;
      if (m[0] === ":focus-within") { const a = el.getRootNode().activeElement; if (!a || !el.contains(a)) return false; }
      if (m[0] === ":empty" && el.childNodes.length > 0) return false;
    }
    return s === "";
  }
  function matchChain(el, sel) {
    if (sel.startsWith(":scope > ")) return matchSimple(el, sel.slice(9));
    const parts = sel.split(/\s+/).filter(Boolean);
    if (!matchSimple(el, parts.at(-1))) return false;
    let cur = el.parentNode;
    for (let i = parts.length - 2; i >= 0; i--) {
      if (parts[i] === ">") {
        i--;
        if (!(cur instanceof FakeEl) || !matchSimple(cur, parts[i])) return false;
        cur = cur.parentNode;
        continue;
      }
      while (cur instanceof FakeEl && !matchSimple(cur, parts[i])) cur = cur.parentNode;
      if (!(cur instanceof FakeEl)) return false;
      cur = cur.parentNode;
    }
    return true;
  }

  const doc = new FakeEl("#document");
  const html = new FakeEl("html"), head = new FakeEl("head"), body = new FakeEl("body");
  html.append(head, body); doc.append(html);
  Object.assign(doc, {
    documentElement: html, head, body, activeElement: null, hidden: false,
    createElement: (t) => new FakeEl(t),
    createElementNS: (_, t) => new FakeEl(t),
    createTextNode: (t) => new FakeText(t),
    createComment: (t) => new FakeComment(t),
    getElementById: (id) => doc.querySelector(`#${id}`),
    elementFromPoint: () => body,
  });

  const win = new EventTarget();
  const origAdd = win.addEventListener.bind(win), origRem = win.removeEventListener.bind(win);
  const addEventListener = (type, fn, opts) => { if (type === "beforeunload") beforeUnload.add(fn); return origAdd(type, fn, opts); };
  const removeEventListener = (type, fn, opts) => { if (type === "beforeunload") beforeUnload.delete(fn); return origRem(type, fn, opts); };

  class FakeRO {
    constructor(cb) { this.cb = cb; this.targets = new Set(); }
    observe(el) { this.targets.add(el); resizeObservers.add(this); }
    unobserve(el) { this.targets.delete(el); if (!this.targets.size) resizeObservers.delete(this); }
    disconnect() { this.targets.clear(); resizeObservers.delete(this); }
  }

  Object.assign(globalThis, {
    document: doc, window: globalThis, location: new URL("chrome-extension://roxtra-test/options/options.html"),
    innerWidth: 1280, innerHeight: 900,
    Node: FakeNode, Element: FakeEl, HTMLElement: FakeEl, HTMLButtonElement: FakeEl, HTMLInputElement: FakeEl, SVGElement: FakeEl,
    ShadowRoot: class ShadowRoot {},
    ResizeObserver: FakeRO,
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    MutationObserver: class { observe() {} disconnect() {} },
    matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ opacity: "1", filter: "none", position: "static" }),
    addEventListener, removeEventListener, dispatchEvent: win.dispatchEvent.bind(win),
    requestAnimationFrame: (f) => setTimeout(() => f(performance.now()), 0),
    cancelAnimationFrame: clearTimeout,
  });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { locks: { request: (_, fn) => fn() } } });

  const picObservers = () => [...resizeObservers].filter((ro) => [...ro.targets].some((el) => el.classList?.contains("pk-pic")));
  const trust = (el, type, extra = {}) => {
    const ev = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperties(ev, { isTrusted: { value: true }, detail: { value: 0 }, currentTarget: { value: el, configurable: true }, ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, { value: v }])) });
    const origEfp = doc.elementFromPoint;
    doc.elementFromPoint = () => el;
    try { el.dispatchEvent(ev); } finally { doc.elementFromPoint = origEfp; }
    return ev;
  };
  return { doc, body, beforeUnload, resizeObservers, picObservers, trust };
}

test("G02.6: Theme Creator disconnects ResizeObserver and removes beforeunload on Close, abort, and panel signal abort", async () => {
  const { body, beforeUnload, picObservers, trust } = installDom();
  fakeChrome();
  const { openCreator } = await load("features/look/pack/creator.ts");

  // Case A: Abort signal tears down ResizeObserver & beforeunload even with unsaved edits
  const ac1 = new AbortController();
  let resolveApply;
  const el1 = openCreator({
    start: null, mode: "visual", signal: ac1.signal,
    apply: () => new Promise((r) => { resolveApply = r; }),
    save: () => {}, close: () => {},
  });
  body.append(el1);
  assert.equal(picObservers().length, 1, "Visual mode registers one ResizeObserver on preview");
  const nameInput1 = el1.querySelector('input[aria-label="Name"]');
  nameInput1.value = "Edited";
  trust(nameInput1, "input");
  assert.equal(beforeUnload.size, 1, "dirty draft attaches beforeunload");

  // Start an in-flight Apply, then abort before it settles
  const applyBtn1 = [...el1.querySelectorAll("button")].find((b) => b.textContent === "Apply to Roblox");
  trust(applyBtn1, "click");
  ac1.abort();
  assert.equal(picObservers().length, 0, "abort disconnects ResizeObserver");
  assert.equal(beforeUnload.size, 0, "abort removes beforeunload");
  // Delayed apply resolves after abort: must NOT re-attach beforeunload
  nameInput1.value = "AfterAbort";
  resolveApply(true);
  await later(10);
  assert.equal(beforeUnload.size, 0, "late apply resolution after abort does not re-add beforeunload");
  el1.remove();

  // Case B: Closing via Close -> Discard changes disconnects ResizeObserver & removes beforeunload
  const ac2 = new AbortController();
  let closed = 0;
  const el2 = openCreator({
    start: null, mode: "visual", signal: ac2.signal,
    apply: async () => true, save: () => {}, close: () => { closed++; el2.remove(); },
  });
  body.append(el2);
  assert.equal(picObservers().length, 1);
  const nameInput2 = el2.querySelector('input[aria-label="Name"]');
  nameInput2.value = "Unsaved";
  trust(nameInput2, "input");
  assert.equal(beforeUnload.size, 1);
  const closeBtn = [...el2.querySelectorAll("button")].find((b) => b.textContent === "Close");
  trust(closeBtn, "click");
  assert.equal(closed, 0, "first click asks before discarding");
  trust(closeBtn, "click");
  assert.equal(closed, 1, "second click closes");
  assert.equal(picObservers().length, 0, "Close disconnects ResizeObserver");
  assert.equal(beforeUnload.size, 0, "Close removes beforeunload");

  // Case C: panel.ts forwards o.signal into openCreator
  const ac3 = new AbortController();
  const { themePacks } = await load("features/look/pack/panel.ts");
  const panelEl = themePacks({ get: () => "visual", signal: ac3.signal, picture: () => "" });
  body.append(panelEl);
  const createBtn = [...panelEl.querySelectorAll("button")].find((b) => b.textContent === "Create a theme");
  trust(createBtn, "click");
  await later(30);
  const creatorInPanel = panelEl.querySelector("#rx-theme-creator");
  assert.ok(creatorInPanel, "panel opens theme creator");
  assert.equal(picObservers().length, 1, "creator ResizeObserver active inside panel");
  const nameInPanel = creatorInPanel.querySelector('input[aria-label="Name"]');
  nameInPanel.value = "Panel draft";
  trust(nameInPanel, "input");
  assert.equal(beforeUnload.size, 1, "dirty creator inside panel adds beforeunload");
  ac3.abort();
  assert.equal(picObservers().length, 0, "aborting panel signal disconnects creator ResizeObserver");
  assert.equal(beforeUnload.size, 0, "aborting panel signal removes creator beforeunload");
});

test("Theme Creator: in-toolbar Visual / Classic switch preserves draft, undo history, and dirty state", async () => {
  const { body, trust } = installDom();
  const { openCreator } = await load("features/look/pack/creator.ts");
  const ac = new AbortController();
  const el = openCreator({
    start: null, mode: "visual", signal: ac.signal,
    apply: async () => true, save: () => {}, close: () => {},
  });
  body.append(el);
  assert.equal(el.querySelector(".pc-view").hasAttribute("data-visual"), true);

  // Edit name and a color in Visual mode
  const nameInput = el.querySelector('input[aria-label="Name"]');
  nameInput.value = "My Forest";
  trust(nameInput, "input");
  const bgCode = el.querySelector('[data-field="background"] input[type="text"]');
  bgCode.value = "#112233";
  trust(bgCode, "input");

  const undoBtn = [...el.querySelectorAll("button")].find((b) => b.textContent === "Undo");
  assert.equal(undoBtn.disabled, false, "Undo enabled after edits");

  // Switch to Classic via in-toolbar radio
  const classicRadio = [...el.querySelectorAll('[role="radio"]')].find((b) => b.textContent === "Classic");
  assert.ok(classicRadio, "Classic mode radio exists in toolbar");
  trust(classicRadio, "click");
  assert.equal(el.querySelector(".pc-view").hasAttribute("data-visual"), false, "Visual attribute cleared in Classic");
  assert.ok(el.querySelectorAll("[data-field]").length >= 34, "Classic renders all color & size fields");
  assert.equal(el.querySelector('input[aria-label="Name"]').value, "My Forest", "draft name preserved");
  assert.equal(el.querySelector('[data-field="background"] input[type="text"]').value, "#112233", "draft color preserved");
  assert.equal(undoBtn.disabled, false, "Undo history preserved across mode switch");

  // Switch back to Visual and verify Undo still undoes the color edit
  const visualRadio = [...el.querySelectorAll('[role="radio"]')].find((b) => b.textContent === "Visual");
  assert.ok(visualRadio, "Visual mode radio exists in toolbar");
  trust(visualRadio, "click");
  assert.equal(el.querySelector(".pc-view").hasAttribute("data-visual"), true, "Visual attribute restored");
  trust(undoBtn, "click");
  assert.notEqual(el.querySelector('[data-field="background"] input[type="text"]').value, "#112233", "Undo still reverts color edit after mode switches");
  ac.abort();
});

test("Theme Creator: unset browser-default swatch is visually/structurally distinct from explicitly set #969696", async () => {
  const { body, trust } = installDom();
  const { openCreator } = await load("features/look/pack/creator.ts");
  const ac = new AbortController();
  const el = openCreator({
    start: null, mode: "visual", signal: ac.signal,
    apply: async () => true, save: () => {}, close: () => {},
  });
  body.append(el);

  // "page" part is selected initially and includes "scrollbar" (browser-default token with no fixed hex)
  const field = el.querySelector('[data-field="scrollbar"]');
  assert.ok(field, "scrollbar field is shown on page part");
  const well = field.querySelector(".k-co");
  const colorInput = field.querySelector('input[type="color"]');
  const codeInput = field.querySelector('input[type="text"]');

  // Unset state: marked unset, hex input does NOT pretend to be #969696, accessible label preserved
  assert.equal(well.getAttribute("data-unset"), "true", "unset swatch carries data-unset=true");
  assert.equal(codeInput.value, "", "unset code input is empty instead of ambiguous #969696");
  assert.ok(codeInput.placeholder, "unset code input has non-hex placeholder");
  assert.equal(colorInput.getAttribute("aria-label"), "Scrollbar", "color picker retains accessible label");

  // Explicitly set #969696: no longer unset, displays #969696
  codeInput.value = "#969696";
  trust(codeInput, "input");
  assert.equal(well.getAttribute("data-unset"), null, "explicit #969696 clears data-unset");
  assert.equal(codeInput.value, "#969696", "explicit #969696 shows #969696");
  assert.match(field.textContent, /This theme's/);

  // Reset returns to unset state
  const resetBtn = [...field.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Reset Scrollbar");
  trust(resetBtn, "click");
  assert.equal(well.getAttribute("data-unset"), "true", "Reset restores data-unset=true");
  assert.equal(codeInput.value, "", "Reset clears #969696 back to empty");
  ac.abort();
});

test("Theme Packs: preview panel starts collapsed and closes cleanly without leaving an empty pane", async () => {
  const { body, trust } = installDom();
  fakeChrome();
  const { themePacks } = await load("features/look/pack/panel.ts");
  const ac = new AbortController();
  const panelEl = themePacks({ get: () => "visual", signal: ac.signal, picture: () => "" });
  body.append(panelEl);
  const look = panelEl.querySelector(".pp-look");
  assert.equal(look.hidden, true, "preview container starts hidden");

  const cardBtn = [...panelEl.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? "").startsWith("Look at "));
  trust(cardBtn, "click");
  assert.equal(look.hidden, false, "preview opens on pack click");
  assert.ok(look.querySelector("h3"), "preview renders pack heading");

  const cancelBtn = [...look.querySelectorAll("button")].find((b) => b.textContent === "Cancel");
  trust(cancelBtn, "click");
  await later(10);
  assert.equal(look.hidden, true, "Cancel hides preview container cleanly");
  ac.abort();
});
