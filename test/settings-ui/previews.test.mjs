// The clips on the settings page: a real picture without a press, loaded only when it is near the screen, and nothing moves with reduced motion.
// Also: Highlights is built when it is opened.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeChrome, fakePage, fakeRoblox, later, load } from "../kit.mjs";

const { build } = await load("features/settings-ui/words.ts");
const DATA = build([
  "avatar.studio", "peek.enabled", "servers.enabled", "trades.insights", "search.enabled", "item.insights",
  "discover.quickPlay", "profile.rolimons", "look.style", "item3d.enabled", "profile.viewOutfits", "profile.limiteds",
  "peek.outfits", "games.overview",
].map((id) => `${id}.webm`).concat("theme.amoled.off.avif", "theme.amoled.on.avif"));
const OPTS = DATA.settings;

/** Instrument fakePage() with enough DOM surface to run mountApp, gallery, stage, cards, row, and kit.button with real logic. */
function makeEnv({ width = 1280, height = 800, reduced = false } = {}) {
  fakeChrome();
  const page = fakePage("chrome-extension://roxtra-test/options/options.html");
  const El = page.body.constructor;
  const proto = El.prototype;
  const videos = [];
  proto.decode = async () => {};

  Object.defineProperty(proto, "id", {
    get() { return this.getAttribute("id") ?? ""; },
    set(v) { this.setAttribute("id", String(v)); },
    configurable: true,
  });
  if (!Object.getOwnPropertyDescriptor(proto, "className")) {
    Object.defineProperty(proto, "className", {
      get() { return this.getAttribute("class") ?? ""; },
      set(v) { this.setAttribute("class", v); },
      configurable: true,
    });
  }
  if (!Object.getOwnPropertyDescriptor(proto, "classList")) {
    Object.defineProperty(proto, "classList", {
      get() {
        const self = this;
        const list = () => (self.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
        const save = (a) => { if (a.length) self.setAttribute("class", a.join(" ")); else self.removeAttribute("class"); };
        return {
          add(...xs) { const s = new Set(list()); for (const x of xs) if (x) s.add(x); save([...s]); },
          remove(...xs) { const s = new Set(list()); for (const x of xs) s.delete(x); save([...s]); },
          contains(x) { return list().includes(x); },
          toggle(x, force) {
            const has = list().includes(x);
            const on = force === undefined ? !has : Boolean(force);
            if (on) this.add(x); else this.remove(x);
            return on;
          },
        };
      },
      configurable: true,
    });
  }
  if (!Object.getOwnPropertyDescriptor(proto, "dataset")) {
    Object.defineProperty(proto, "dataset", {
      get() {
        const self = this;
        return new Proxy({}, {
          get(_, k) { return self.getAttribute(`data-${String(k).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`) ?? undefined; },
          set(_, k, v) { self.setAttribute(`data-${String(k).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`, String(v)); return true; },
        });
      },
      configurable: true,
    });
  }
  if (!Object.getOwnPropertyDescriptor(proto, "hidden")) {
    Object.defineProperty(proto, "hidden", {
      get() { return this.attrs.has("hidden"); },
      set(v) { if (v) this.setAttribute("hidden", ""); else this.removeAttribute("hidden"); },
      configurable: true,
    });
  }
  if (!Object.getOwnPropertyDescriptor(proto, "tabIndex")) {
    Object.defineProperty(proto, "tabIndex", {
      get() { return Number(this.getAttribute("tabindex") ?? -1); },
      set(v) { this.setAttribute("tabindex", String(v)); },
      configurable: true,
    });
  }
  if (!Object.getOwnPropertyDescriptor(proto, "value")) {
    Object.defineProperty(proto, "value", {
      get() { return this._value ?? ""; },
      set(v) { this._value = String(v); },
      configurable: true,
    });
  }
  proto.hasAttribute = function (k) { return this.attrs.has(k); };
  proto.toggleAttribute = function (k, force) {
    const has = this.attrs.has(k);
    const on = force === undefined ? !has : Boolean(force);
    if (on) this.setAttribute(k, ""); else this.removeAttribute(k);
    return on;
  };
  proto.appendChild = function (c) { this.put(this.kids.length, c); return c; };
  proto.prepend = function (...xs) { for (let i = xs.length - 1; i >= 0; i--) this.put(0, xs[i]); };
  proto.replaceChildren = function (...xs) { for (const k of [...this.kids]) k.remove?.(); this.kids = []; this.append(...xs); };
  proto.insertBefore = function (node, ref) {
    if (!ref) { this.put(this.kids.length, node); return node; }
    const i = this.kids.indexOf(ref);
    this.put(i < 0 ? this.kids.length : i, node);
    return node;
  };
  proto.replaceWith = function (...xs) {
    const p = this.parentElement;
    if (!p) return;
    const i = p.kids.indexOf(this);
    this.remove();
    for (let j = xs.length - 1; j >= 0; j--) p.put(i, xs[j]);
  };
  proto.getRootNode = function () { return page.document; };
  proto.focus = function () {
    page.document.activeElement = this;
    this.dispatchEvent(new Event("focusin"));
  };
  proto.click = function () { this.dispatchEvent(new Event("click")); };
  proto.scrollIntoView = function () {};
  proto.checkVisibility = function () { return !this.hidden; };
  proto.getBoundingClientRect = function () { return { left: 0, top: 0, right: width, bottom: 200, width, height: 200 }; };
  proto.animate = function () {
    const a = { onfinish: null, cancel() {} };
    queueMicrotask(() => a.onfinish?.());
    return a;
  };
  proto.clientWidth = width;
  proto.offsetWidth = width;
  proto.offsetHeight = 100;

  const origMatches = proto.matches;
  proto.matches = function (sel) {
    if (sel.includes(":focus-within")) return page.document.activeElement ? this.contains(page.document.activeElement) : false;
    if (sel.includes(":not([hidden])")) return !this.hidden && origMatches.call(this, sel.replace(":not([hidden])", ""));
    if (sel.startsWith(":scope >")) return origMatches.call(this, sel.replace(":scope >", "").trim());
    return origMatches.call(this, sel);
  };

  // Support comment/text nodes with remove()/replaceWith()
  const makeLeaf = (nodeType, data) => ({
    nodeType,
    data,
    nodeValue: data,
    parentElement: null,
    remove() {
      const p = this.parentElement;
      if (!p) return;
      const i = p.kids.indexOf(this);
      if (i >= 0) p.kids.splice(i, 1);
      this.parentElement = null;
    },
    replaceWith(...xs) {
      const p = this.parentElement;
      if (!p) return;
      const i = p.kids.indexOf(this);
      this.remove();
      for (let j = xs.length - 1; j >= 0; j--) p.put(i, xs[j]);
    },
  });
  const origPut = proto.put;
  proto.put = function (i, kid) {
    if (kid && typeof kid === "object" && !(kid instanceof El) && "nodeType" in kid) {
      if (kid.parentElement) kid.remove();
      this.kids.splice(Math.min(i, this.kids.length), 0, kid);
      kid.parentElement = this;
      return;
    }
    return origPut.call(this, i, kid);
  };

  const origCreate = page.document.createElement.bind(page.document);
  page.document.createElement = (tag) => {
    const el = origCreate(tag);
    if (String(tag).toLowerCase() === "video") {
      const rec = {
        el,
        srcHistory: [],
        removedSrc: false,
        plays: 0,
        pauses: 0,
        loads: 0,
        preloadAtCreate: null,
      };
      const origSet = el.setAttribute.bind(el);
      const origRem = el.removeAttribute.bind(el);
      el.setAttribute = (k, v) => {
        origSet(k, v);
        if (k === "src") { rec.srcHistory.push(String(v)); rec.removedSrc = false; }
        if (k === "preload") rec.preloadAtCreate = String(v);
      };
      el.removeAttribute = (k) => {
        origRem(k);
        if (k === "src") rec.removedSrc = true;
      };
      Object.defineProperty(el, "src", {
        get() { return el.getAttribute("src") ?? ""; },
        set(v) { el.setAttribute("src", String(v)); },
        configurable: true,
      });
      el.duration = 3.5;
      el.currentTime = 0;
      el.muted = false;
      el.play = () => { rec.plays++; return Promise.resolve(); };
      el.pause = () => { rec.pauses++; };
      el.load = () => { rec.loads++; };
      el._rec = rec;
      videos.push(rec);
    }
    return el;
  };
  page.document.createElementNS = (_ns, tag) => origCreate(tag);
  page.document.createTextNode = (t) => makeLeaf(3, String(t));
  page.document.createComment = (t) => makeLeaf(8, String(t));
  page.document.activeElement = page.body;
  page.document.styleSheets = [];

  if (reduced) page.document.documentElement.setAttribute("data-rx-still", "");

  const ros = [];
  Object.assign(globalThis, {
    Node: El,
    HTMLButtonElement: El,
    ShadowRoot: class {},
    innerWidth: width,
    innerHeight: height,
    scrollTo: () => {},
    getComputedStyle: () => ({ opacity: "1", filter: "none", translate: "none", scale: "none" }),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    ResizeObserver: class {
      constructor(cb) { this.cb = cb; ros.push(this); }
      observe() {}
      disconnect() {}
    },
  });

  // Fake delayed settings-more.json for search tests
  fakeRoblox(async (req) => {
    if (req.url.includes("settings-more.json")) {
      await later(15);
      return { json: DATA.more };
    }
    return { json: {} };
  });

  return { page, videos, ros };
}

/** Load mountApp & stage & css with real UI button/isStill/swap, stubbing only ui/guard.real for synthetic Node clicks. */
async function loadSettingsView() {
  return load(null, {
    code: `
      export { mountApp } from "./features/settings-ui/view/app";
      export { makeGallery } from "./features/settings-ui/view/gallery";
      export { makeStage, film } from "./features/settings-ui/view/stage";
      export { default as APP_CSS } from "./features/settings-ui/view/app-css";
      export { isStill } from "./features/settings-ui/view/kit";
    `,
    stub: {
      "ui/guard": `
        export const seen = () => true;
        export const real = () => true;
        export const tip = (el) => el;
        export const later = {};
        export const mask = (el) => el;
      `,
    },
  });
}

function makeStore(initial = {}) {
  let cur = { ...initial };
  const watchers = new Set();
  return {
    async read() { return { ...cur }; },
    async write(patch) {
      cur = { ...cur, ...patch };
      return { ok: true, values: { ...cur } };
    },
    watch(cb) {
      watchers.add(cb);
      return () => watchers.delete(cb);
    },
    emit(next) {
      cur = { ...cur, ...next };
      for (const cb of watchers) cb({ ...cur });
    },
  };
}

async function openApp(env, mod, { start = "start", initialQuery = "", values = {} } = {}) {
  const host = env.page.el("div");
  env.page.body.append(host);
  const ac = new AbortController();
  const store = makeStore(values);
  let q = initialQuery;
  const went = [];
  const app = await mod.mountApp({
    box: host,
    signal: ac.signal,
    inRoblox: false,
    all: OPTS,
    store,
    friends: {},
    themes: async () => ({ themePacks: () => env.page.el("div") }),
    open: null,
    start,
    went: (k) => went.push(k),
    search: {
      get: () => q,
      set: (v) => { q = v; },
      focus: () => {},
    },
  });
  return { app, host, ac, store, went, setQuery: (v) => { q = v; } };
}

const at = (v) => [v.el.getAttribute("src")?.match(/clips\/(.+)\.webm$/)?.[1] ?? "", v.plays, v.el.currentTime];
/** The browser has read the clip's length. */
const read = (v) => v.el.dispatchEvent(new Event("loadedmetadata"));

test("Highlights is built only when it is opened, also after a change from outside", async () => {
  for (const cfg of [{ start: "profiles" }, { start: "changed" }, { start: "manage" }, { start: "start", initialQuery: "night" }]) {
    const env = makeEnv(), mod = await loadSettingsView(), { app, host, ac, store } = await openApp(env, mod, cfg);
    await later(40);
    store.emit({ "avatar.studio": true });
    await later(10);
    assert.equal(host.querySelectorAll("#start .hl").length, 0, JSON.stringify(cfg));
    app.go("start");
    assert.equal(host.querySelectorAll("#start .hl").length, 12, JSON.stringify(cfg));
    ac.abort();
  }
});

test("Highlights: a clip near the screen rests on its last picture, and lets go of it when it is gone", async () => {
  const env = makeEnv(), mod = await loadSettingsView(), { host, ac } = await openApp(env, mod);
  const films = host.querySelectorAll("#start .show"), v = env.videos[0];
  assert.deepEqual(env.videos.map((x) => at(x)[0]), Array(12).fill(""), "what is off the screen is not loaded");
  env.page.scrollTo(films[0]); read(v);
  assert.deepEqual(at(v), ["avatar.studio", 0, 3.45], "its picture, without a press");
  assert.equal(env.videos.filter((x) => at(x)[0]).length, 1);
  env.page.notSeen(films[0]);
  assert.equal(at(v)[0], ""); assert.equal(v.loads, 1, "its memory is free");
  env.page.scrollTo(films[0]); read(v);
  assert.deepEqual(at(v), ["avatar.studio", 0, 3.45], "and it comes back");
  ac.abort();
  assert.equal(at(v)[0], "");
});

test("Highlights: Preview plays one clip at a time, three times, and Stop also cancels a waiting hover", async () => {
  const env = makeEnv(), mod = await loadSettingsView(), { host, ac } = await openApp(env, mod);
  const card = host.querySelector('.hl[data-id="avatar.studio"]'), [one, two] = host.querySelectorAll("#start .sides .k-btn"), [a, b] = env.videos;
  one.click(); two.click();
  assert.deepEqual([a.plays, a.pauses, a.el.currentTime, b.plays], [1, 1, 3.45, 1], "the first rests when the second starts");
  for (let i = 0; i < 3; i++) b.el.dispatchEvent(new Event("ended"));
  assert.deepEqual([b.plays, b.el.currentTime, two.getAttribute("aria-pressed")], [3, 3.45, "false"]);
  card.dispatchEvent(new Event("pointerenter"));
  one.click(); one.click();
  await later(200);
  assert.equal(a.plays, 2, "the hover does not start it again");
  one.click(); card.dispatchEvent(new Event("pointerleave"));
  assert.equal(a.pauses, 2, "a pressed Preview plays on without the pointer");
  env.page.show(false);
  assert.equal(a.pauses, 3, "not in a hidden tab");
  env.page.show(true);
  ac.abort();
});

test("beside the list the chosen setting's clip plays by itself, also for the keyboard; the old one is let go", async () => {
  const env = makeEnv(), mod = await loadSettingsView(), { app, host, ac } = await openApp(env, mod, { start: "profiles" });
  assert.equal(env.videos.length, 1); const first = env.videos[0];
  assert.ok(at(first)[0]);
  first.el.dispatchEvent(new Event("loadeddata")); await later(20);
  assert.equal(first.plays, 1, "without a press");
  host.querySelector('.row[data-id="profile.rolimons"]').focus();
  const next = env.videos[1];
  assert.equal(at(next)[0], "profile.rolimons"); assert.ok(at(first)[0], "the old picture stays until the new one is there");
  next.el.dispatchEvent(new Event("loadeddata")); await later(400);
  assert.equal(next.plays, 1); assert.equal(host.querySelector(".stage video"), next.el); assert.equal(at(first)[0], "");
  app.go("start");
  assert.deepEqual([next.pauses, next.el.currentTime], [1, 3.45], "it rests when its section is left");
  ac.abort();
  assert.equal(at(next)[0], "");
});

test("reduced motion: the picture is there and only a press on Preview plays", async () => {
  const env = makeEnv({ reduced: true }), mod = await loadSettingsView(), { app, host, ac } = await openApp(env, mod);
  const card = host.querySelector(".hl"), high = env.videos[0];
  env.page.scrollTo(card.querySelector(".show")); read(high);
  card.dispatchEvent(new Event("pointerenter")); await later(200);
  assert.deepEqual(at(high), ["avatar.studio", 0, 3.45]);
  app.go("profiles");
  const v = env.videos[12]; read(v); v.el.dispatchEvent(new Event("loadeddata")); await later(20);
  assert.equal(v.plays, 0); assert.equal(v.el.currentTime, 3.45);
  host.querySelector(".stage .sides .k-btn").click();
  assert.equal(v.plays, 1);
  ac.abort();
});

test("a narrow page: the clip under a row plays, and closing the row lets go of it", async () => {
  const env = makeEnv({ width: 600 }), mod = await loadSettingsView(), { host, ac } = await openApp(env, mod, { start: "games" });
  assert.equal(env.videos.length, 0);
  const info = host.querySelector('.row[data-id="games.overview"] .info');
  info.click();
  assert.deepEqual(at(env.videos[0]).slice(0, 2), ["games.overview", 1]);
  info.click();
  assert.equal(at(env.videos[0])[0], "");
  ac.abort();
});

const compared = (host) => { const el = host.querySelector(".compare"), [before, after] = el.querySelectorAll(".sides .k-btn"); return { el, before, after, divider: el.querySelector("input"), at: () => el.style.getPropertyValue("--at"), pressed: () => [before, after].map((b) => b.getAttribute("aria-pressed")).join() }; };
test("before and after: it shows Before, goes to After by itself, and both are the same setting's pictures", async () => {
  const env = makeEnv(), mod = await loadSettingsView(), { host, ac } = await openApp(env, mod, { start: "look" });
  host.querySelector('.row[data-id="theme.amoled"]').focus(); await later(50);
  const c = compared(host);
  assert.deepEqual([...c.el.querySelectorAll("img")].map((i) => i.getAttribute("src").split("/").pop()), ["theme.amoled.off.avif", "theme.amoled.on.avif"]);
  assert.deepEqual([c.at(), c.pressed()], ["100%", "true,false"]);
  await later(950);
  assert.deepEqual([c.at(), c.pressed()], ["0%", "false,true"]);
  ac.abort();
});
test("before and after: dragging the divider stops the show and stays where it was put, the two buttons go all the way", async () => {
  const env = makeEnv(), mod = await loadSettingsView(), { host, ac } = await openApp(env, mod, { start: "look" });
  host.querySelector('.row[data-id="theme.amoled"]').focus(); await later(50);
  const c = compared(host);
  c.divider.value = "40"; c.divider.dispatchEvent(new Event("input"));
  await later(950);
  assert.deepEqual([c.at(), c.pressed()], ["40%", "false,false"]);
  c.before.click(); assert.deepEqual([c.at(), c.divider.value], ["100%", "100"]);
  c.after.click(); assert.deepEqual([c.at(), c.divider.value], ["0%", "0"]);
  ac.abort();
});
test("before and after with reduced motion: After is there at once and nothing moves by itself", async () => {
  const env = makeEnv({ reduced: true }), mod = await loadSettingsView(), { host, ac } = await openApp(env, mod, { start: "look" });
  host.querySelector('.row[data-id="theme.amoled"]').focus(); await later(50);
  const c = compared(host);
  assert.equal(c.at(), "0%"); await later(950); assert.equal(c.at(), "0%");
  ac.abort();
});
test("the list at the left keeps its rows, whatever section is open; the section's groups stand above it", async () => {
  const env = makeEnv(), mod = await loadSettingsView(), { app, host, ac } = await openApp(env, mod, { start: "profiles" });
  const rows = () => [...host.querySelector("#nav").children].map((b) => b.id).join(), first = rows(), groups = () => [...host.querySelector("#groups").children].map((b) => b.textContent.trim());
  assert.deepEqual(groups(), ["Quick look", "Avatar and outfit", "Inventory and worth", "About the player", "Page layout", "Tags beside names"]);
  for (const key of ["games", "start", "look", "manage"]) { app.go(key); assert.equal(rows(), first); assert.equal(host.querySelector("#groups").hidden, key === "start" || key === "manage"); }
  ac.abort();
});
