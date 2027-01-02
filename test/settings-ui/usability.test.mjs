// Focused usability, accessibility, empty-stage, import-review, inactive-controls, and discovery tests for Settings UI.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeChrome, later, load } from "../kit.mjs";

function installDom() {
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
    get isConnected() { let x = this; while (x.parentNode || x.host) x = x.parentNode ?? x.host; return x === doc; }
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
      this.style = { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; }, cssText: "" };
      this.classList = new FakeClassList(this);
      this.inert = false;
      this.disabled = false;
      this._value = "";
      this.open = false;
      this.offsetWidth = 100;
      this.offsetHeight = 32;
      this.clientWidth = 1280;
      this.dataset = new Proxy({}, {
        get: (_, k) => this.attrs.get(`data-${String(k).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`),
        set: (_, k, v) => { this.attrs.set(`data-${String(k).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`, String(v)); return true; },
        deleteProperty: (_, k) => { this.attrs.delete(`data-${String(k).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`); return true; },
      });
    }
    get tagName() { return this.localName.toUpperCase(); }
    get children() { return this.childNodes.filter((k) => k instanceof FakeEl); }
    get childElementCount() { return this.children.length; }
    get nextElementSibling() { const a = this.parentNode?.children ?? []; return a[a.indexOf(this) + 1] ?? null; }
    get id() { return this.attrs.get("id") ?? ""; }
    set id(v) { this.attrs.set("id", String(v)); }
    get className() { return this.attrs.get("class") ?? ""; }
    set className(v) { if (v) this.attrs.set("class", String(v)); else this.attrs.delete("class"); }
    get hidden() { return this.attrs.has("hidden"); }
    set hidden(v) { if (v) this.attrs.set("hidden", ""); else this.attrs.delete("hidden"); }
    get value() { return this._value; }
    set value(v) { this._value = String(v); }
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
    showModal() { this.open = true; this.attrs.set("open", ""); }
    showPopover() {}
    close() { this.open = false; this.attrs.delete("open"); }
    attachShadow() {
      const sr = new FakeEl("#shadow-root");
      sr.host = this; sr.adoptedStyleSheets = []; sr.mode = "open";
      sr.elementFromPoint = () => sr;
      this.shadowRoot = sr;
      return sr;
    }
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
    while ((m = /^(?:([a-z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:(=|\*=)(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]|:not\(([^)]+)\)|:focus-within|:modal|:popover-open|:empty)/.exec(s))) {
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
      if (m[0] === ":modal" && !el.open) return false;
      if (m[0] === ":popover-open") return false;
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
  Object.assign(globalThis, {
    document: doc, window: globalThis, location: new URL("chrome-extension://roxtra-test/options/options.html"),
    innerWidth: 1280, innerHeight: 900, scrollTo: () => {},
    Node: FakeNode, Element: FakeEl, HTMLElement: FakeEl, HTMLButtonElement: FakeEl, HTMLInputElement: FakeEl, HTMLDialogElement: FakeEl, SVGElement: FakeEl,
    ShadowRoot: FakeEl,
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    MutationObserver: class { observe() {} disconnect() {} },
    navigation: new EventTarget(),
    matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: (el) => ({ opacity: el?.style?.opacity || "1", filter: "none", position: "static" }),
    addEventListener: win.addEventListener.bind(win), removeEventListener: win.removeEventListener.bind(win), dispatchEvent: win.dispatchEvent.bind(win),
    requestAnimationFrame: (f) => setTimeout(() => f(performance.now()), 0),
    cancelAnimationFrame: clearTimeout,
  });

  const fire = (el, type, { trusted = true, detail = 0 } = {}) => {
    const ev = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperties(ev, { isTrusted: { value: trusted }, detail: { value: detail }, currentTarget: { value: el, configurable: true } });
    const root = el.getRootNode();
    const orig = root.elementFromPoint;
    root.elementFromPoint = () => el;
    try { el.dispatchEvent(ev); } finally { root.elementFromPoint = orig; }
    return ev;
  };
  return { doc, body, fire };
}

test("blocked(): explains disabled toggle children, textarea parents, and overridden settings without discarding values", async () => {
  const P = await load("features/settings-ui/view/pick.ts");
  const { build } = await load("features/settings-ui/words.ts");
  const data = build(), opts = data.settings, map = new Map(opts.map((o) => [o.id, o]));
  const DEFAULTS = Object.fromEntries(opts.map((o) => [o.id, o.default]));

  // Direct toggle child explains parent toggle
  const delay = map.get("peek.delay");
  const delayOff = P.blocked(delay, { ...DEFAULTS, "peek.enabled": false }, map);
  assert.equal(delayOff.off, true);
  assert.deepEqual(delayOff.why, { text: `Turn on ${map.get("peek.enabled").title}`, to: "peek.enabled" });

  // Textarea parent (theme.background): disabled when empty, ACTIVE when populated!
  const blur = map.get("theme.backgroundBlur");
  const blurEmpty = P.blocked(blur, { ...DEFAULTS, "theme.background": "" }, map);
  assert.equal(blurEmpty.off, true);
  assert.equal(blurEmpty.why?.to, "theme.background");
  assert.match(blurEmpty.why?.text ?? "", /Background picture/);
  assert.deepEqual(P.blocked(blur, { ...DEFAULTS, "theme.background": "https://tr.rbxcdn.com/bg.png" }, map), { off: false });

  // Overridden controls: theme.backgroundBlur by perf.lighter, look.accent by theme.accentOn, home.friendsArrows by home.rows, ui.smoothMotion by perf.reduceMotion, bar.sidebarPinned by bar.sidebarHidden
  const blurLighter = P.blocked(blur, { ...DEFAULTS, "theme.background": "https://tr.rbxcdn.com/bg.png", "perf.lighter": true }, map);
  assert.equal(blurLighter.off, true);
  assert.equal(blurLighter.why?.to, "perf.lighter");
  assert.match(blurLighter.why?.text ?? "", /Use fewer visual effects/);

  const lookAccent = P.blocked(map.get("look.accent"), { ...DEFAULTS, "look.style": "stage", "theme.accentOn": true }, map);
  assert.equal(lookAccent.off, true);
  assert.equal(lookAccent.why?.to, "theme.accentOn");
  assert.match(lookAccent.why?.text ?? "", /Custom highlight color/);

  const arrows = P.blocked(map.get("home.friendsArrows"), { ...DEFAULTS, "home.rows": "2" }, map);
  assert.equal(arrows.off, true);
  assert.equal(arrows.why?.to, "home.rows");
  assert.match(arrows.why?.text ?? "", /Friend rows/);

  const smooth = P.blocked(map.get("ui.smoothMotion"), { ...DEFAULTS, "perf.reduceMotion": true }, map);
  assert.equal(smooth.off, true);
  assert.equal(smooth.why?.to, "perf.reduceMotion");

  const pinned = P.blocked(map.get("bar.sidebarPinned"), { ...DEFAULTS, "bar.sidebarToggle": true, "bar.sidebarHidden": true }, map);
  assert.equal(pinned.off, true);
  assert.equal(pinned.why?.to, "bar.sidebarHidden");
});

test("row.ts: blocked row surfaces explanation inline and in aria-description while preserving saved value", async () => {
  const { body } = installDom();
  const { makeRow } = await load("features/settings-ui/view/row.ts");
  const { build } = await load("features/settings-ui/words.ts");
  const opt = build().settings.find((o) => o.id === "peek.delay");
  const row = makeRow(opt, 1, 0, { set: async () => true, jump: () => {}, done: () => {}, reset: () => {}, fold: () => {}, about: () => {}, inRoblox: false });
  body.append(row.el);
  row.draw(700);
  row.block(true, { text: "Turn on Hover cards", to: "peek.enabled" });
  const input = row.el.querySelector("input");
  const need = row.el.querySelector(".need");
  assert.equal(input.disabled, true, "control disabled");
  assert.equal(input.value, "700", "saved value preserved while disabled");
  assert.equal(need.hidden, false, "inline explanation button visible");
  assert.equal(need.textContent, "Turn on Hover cards");
  assert.match(input.getAttribute("aria-description") ?? "", /Turn on Hover cards/, "aria-description includes block reason");
});

test("search destinations: Accounts, Activity, Playtime, and Presets & backup are discoverable from search", async () => {
  const P = await load("features/settings-ui/view/pick.ts");
  assert.ok(P.pickDestinations("accounts").some((d) => d.id === "accounts"));
  assert.ok(P.pickDestinations("activity").some((d) => d.id === "activity"));
  assert.ok(P.pickDestinations("playtime").some((d) => d.id === "playtime"));
  assert.ok(P.pickDestinations("backup").some((d) => d.id === "manage"));
  assert.ok(P.pickDestinations("presets").some((d) => d.id === "manage"));
  assert.deepEqual(P.pickDestinations("zzzqqq"), []);
  assert.deepEqual(P.pickDestinations(""), []);
});

test("app.ts: empty search & empty Your changes collapse stage column; Clear search restores section and stage; search reaches destinations; Alerts links Activity", async () => {
  const { body, fire } = installDom();
  fakeChrome();
  const { build } = await load("features/settings-ui/words.ts");
  const built = build();
  const { mountApp } = await load("features/settings-ui/view/app.ts", {
    stub: {
      "features/settings-ui/view/parts": `
        export const loadMore = async () => (${JSON.stringify(built.more)});
        export const loadManage = async () => ({ mountManage: () => ({ sync() {}, about() {} }) });
        export const once = (fn) => { let p; return () => (p ??= fn()); };
        export const packPicture = () => "";
        export const clip = () => "", beforePicture = clip, afterPicture = clip;
      `,
    },
  });
  const ac = new AbortController();
  let query = "", focusedSearch = 0;
  const openedPages = [];
  const box = document.createElement("div");
  body.append(box);
  const store = {
    read: async () => ({}),
    write: async () => {},
    reset: async () => {},
    watch: () => () => {},
  };
  const app = await mountApp({
    box, signal: ac.signal, inRoblox: false, all: built.settings, store,
    friends: { collect: async () => null, merge: async () => ({ accounts: 0, left: [] }) },
    search: { get: () => query, set: (v) => { query = v; }, focus: () => { focusedSearch++; } },
    themes: async () => ({ themePacks: () => document.createElement("div") }),
    open: (p) => openedPages.push(p),
    start: "games", went: () => {},
  });

  const panes = box.querySelector(".panes");
  const stage = box.querySelector(".stage");
  assert.equal(stage.hidden, false, "section view shows stage");
  assert.equal(panes.classList.contains("no-stage"), false);

  // Zero-match search collapses stage column
  query = "zzzqqq";
  app.search();
  await later(10);
  assert.equal(box.querySelector(".empty").hidden, false, "empty state shown");
  assert.equal(stage.hidden, true, "blank stage column hidden on zero-match search");
  assert.equal(panes.classList.contains("no-stage"), true, "panes collapses grid column on zero-match search");

  // Clear search restores Games section, stage, and search focus
  const clearBtn = box.querySelector(".empty button");
  fire(clearBtn, "click");
  await later(10);
  assert.equal(query, "", "Clear search clears query");
  assert.equal(box.querySelector("h1").textContent, "Games", "Clear search returns to prior section");
  assert.equal(stage.hidden, false, "stage restored when matches return");
  assert.equal(panes.classList.contains("no-stage"), false);
  assert.equal(focusedSearch, 1, "Clear search returns focus to search");

  // Empty Your changes also collapses stage
  app.go("changed");
  assert.equal(box.querySelector(".empty").hidden, false);
  assert.equal(stage.hidden, true, "blank stage hidden on empty Your changes");
  assert.equal(panes.classList.contains("no-stage"), true);

  // "Presets" also matches the account setup instructions. Narrow the search to the backup page.
  query = "presets minimal";
  app.search();
  await later(10);
  assert.equal(box.querySelector(".empty").hidden, true, "destination match avoids empty state");
  const pageRes = box.querySelector("#page-results");
  assert.ok(pageRes && !pageRes.hidden, "#page-results visible for presets search");
  assert.match(pageRes.textContent, /Presets & backup/);
  assert.equal(stage.hidden, true, "stage stays collapsed when only page destinations match");

  // Search for "activity" reaches Activity destination
  query = "activity";
  app.search();
  await later(10);
  assert.ok(!pageRes.hidden && /Activity/.test(pageRes.textContent), "search reaches Activity page");
  const actBtn = [...pageRes.querySelectorAll("button,a")].find((b) => /Activity/.test(b.textContent));
  fire(actBtn, "click");
  assert.deepEqual(openedPages, ["activity"], "clicking Activity destination opens Activity page");

  // Alerts group in Friends & communities links Activity; Accounts group links Manage accounts
  app.go("people");
  const alertsCard = box.querySelector('.grp[data-group="people/alerts"]');
  const alertsLink = [...alertsCard.querySelectorAll("button,a")].find((b) => /Activity/i.test(b.textContent));
  assert.ok(alertsLink, "Alerts group includes direct link to Activity");

  app.go("privacy");
  const accountsCard = box.querySelector('.grp[data-group="privacy/accounts"]');
  const accountsLink = [...accountsCard.querySelectorAll("button,a")].find((b) => /Manage accounts/i.test(b.textContent));
  assert.ok(accountsLink, "Accounts group includes direct link to Manage accounts");
  ac.abort();
});

test("manage.ts: import dialog with Custom CSS + long blocked list keeps Close primary default, puts CSS review above blocked list, and preserves real(ev, 0.95)", async () => {
  const { doc, body, fire } = installDom();
  fakeChrome();
  const { SETTINGS } = await load("core/settings/registry.ts");
  const { build } = await load("features/settings-ui/words.ts");
  const opts = build().settings;
  const DEFAULTS = Object.fromEntries(opts.map((o) => [o.id, o.default]));
  const by = new Map(opts.map((o) => [o.id, o]));
  const kit = await load("features/settings-ui/view/kit.ts");
  const { mountManage } = await load("features/settings-ui/view/manage.ts");

  const box = document.createElement("div");
  body.append(box);
  const ac = new AbortController();
  const commits = [];
  const offRisk = Object.fromEntries(SETTINGS.filter((o) => o.risk && o.type === "toggle").map((o) => [o.id, false]));
  mountManage(kit, {
    box, signal: ac.signal, opts, open: null,
    store: { read: async () => offRisk, write: async () => {}, reset: async () => {}, watch: () => () => {} },
    friends: { collect: async () => null, merge: async () => ({ accounts: 0, left: [] }) },
    defaults: DEFAULTS, values: () => ({ ...DEFAULTS, ...offRisk }),
    apply: async () => true,
    commit: async (patch) => { commits.push(patch); return true; },
    offer: () => {}, title: (id) => by.get(id)?.title ?? id, plain: (c) => c,
  });

  // Trigger hostile import with many blocked settings + Custom CSS
  const evil = { "adv.customCss": ".evil{display:none}", "peek.enabled": false };
  for (const o of SETTINGS) if (o.risk && o.type === "toggle") evil[o.id] = true;
  const fileInput = box.querySelector("#file");
  fileInput.files = [{ size: 1024, text: async () => JSON.stringify(evil) }];
  fire(fileInput, "change");
  await later(20);

  // Dialog is mounted in a shadow root appended to document.body
  const host = [...body.children].find((c) => c.shadowRoot?.querySelector("#imp"));
  assert.ok(host, "import dialog opened");
  const sr = host.shadowRoot;
  const imp = sr.querySelector("#imp");
  const impBody = sr.querySelector("#imp-body");
  const impClose = sr.querySelector("#imp-close");
  const impCss = sr.querySelector("#imp-css");
  assert.ok(imp && impBody && impClose && impCss, "existing IDs #imp, #imp-body, #imp-close, #imp-css preserved");

  // Close is primary default (and initial focus target); Apply CSS is NOT primary
  assert.equal(impClose.classList.contains("k-primary"), true, "Close stays primary default when custom CSS is present");
  assert.equal(impClose.hasAttribute("data-rx-first"), true, "Close is initial focus target");
  assert.equal(impCss.classList.contains("k-primary"), false, "Apply custom CSS is not primary CTA");

  // Custom CSS warning, read-only preview, and Apply button appear inside #imp-body BEFORE the long blocked list
  const area = impBody.querySelector("textarea[readonly]");
  const blockedList = impBody.querySelector("ul.changes");
  assert.ok(area && area.value === ".evil{display:none}", "read-only CSS preview present");
  assert.ok(impBody.contains(impCss), "Apply CSS button sits beside preview/warning in review section");
  assert.ok(blockedList, "blocked list present");
  const allNodes = [];
  const walk = (n) => { allNodes.push(n); for (const c of n.children ?? []) walk(c); };
  walk(impBody);
  assert.ok(allNodes.indexOf(area) < allNodes.indexOf(blockedList), "CSS preview appears before long blocked list");
  assert.ok(allNodes.indexOf(impCss) < allNodes.indexOf(blockedList), "Apply CSS button appears before long blocked list");

  // Safety guard: untrusted click and faded-host click on #imp-css are rejected; trusted visible click applies CSS
  commits.length = 0;
  fire(impCss, "click", { trusted: false });
  await later(10);
  assert.equal(commits.length, 0, "untrusted click does not apply custom CSS");
  imp.style.opacity = "0.8";
  fire(impCss, "click", { trusted: true });
  await later(10);
  assert.equal(commits.length, 0, "faded dialog (<0.95 opacity) rejects custom CSS apply");
  imp.style.opacity = "";
  fire(impCss, "click", { trusted: true });
  await later(10);
  assert.deepEqual(commits, [{ "adv.customCss": ".evil{display:none}" }], "trusted visible click applies custom CSS");
  ac.abort();
});

test("feature-local copy accuracy: settings.inRoblox, look.hero, look.accent, theme.backgroundBlur", async () => {
  const { TEXT } = await load("features/settings-ui/text/index.ts");
  assert.match(TEXT["settings.inRoblox"].short, /toolbar/i, "settings.inRoblox names toolbar Settings as way back");
  assert.match(TEXT["look.hero"].short, /Continue/i, "look.hero mentions Continue");
  assert.match(TEXT["look.accent"].short, /theme pack|Custom highlight color/i, "look.accent mentions override");
  assert.match(TEXT["theme.backgroundBlur"].short, /Use fewer visual effects/i, "theme.backgroundBlur mentions Use fewer visual effects");
});
