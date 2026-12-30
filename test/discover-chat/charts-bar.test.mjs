// Charts toolbar responsive layout (Priority 10) and list door gating (AUI/03).
import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeChrome, fakePage, later, load } from "../kit.mjs";

test("availableRowWidth and pickBarMode handle desktop, 390px phone, long localized country names, and hysteresis", async () => {
  const { availableRowWidth, pickBarMode } = await load("features/discover-chat/charts/rules.ts");

  // Desktop 1280px: Device (90) + Country (110) in 970px row -> wide fits
  const wideAvail = availableRowWidth(970, 8, [{ top: 100, width: 90 }, { top: 100, width: 110 }]);
  assert.equal(wideAvail, 754);
  assert.equal(pickBarMode(wideAvail, 520, 104, 5, "wide"), "wide");

  // 390px phone English: Device (90) + Country (110) in 358px row -> 142px left -> compact Tools button on same line
  const phoneAvail = availableRowWidth(358, 8, [{ top: 100, width: 90 }, { top: 100, width: 110 }]);
  assert.equal(phoneAvail, 142);
  assert.equal(pickBarMode(phoneAvail, 520, 104, 5, "wide"), "compact");

  // 390px phone long localized country name: Device (95) + "Vereinigte Staaten" (195) -> 52px left -> tight icon+badge on same line
  const longAvail = availableRowWidth(358, 8, [{ top: 100, width: 95 }, { top: 100, width: 195 }]);
  assert.equal(longAvail, 52);
  assert.equal(pickBarMode(longAvail, 520, 104, 5, "compact"), "tight");

  // 390px phone where a very long country pill already wrapped onto line 2 on bare Roblox -> measures remaining room on line 2
  const wrappedAvail = availableRowWidth(358, 8, [{ top: 100, width: 120 }, { top: 140, width: 220 }]);
  assert.equal(wrappedAvail, 130);
  assert.equal(pickBarMode(wrappedAvail, 520, 104, 5, "wide"), "compact");

  // Hysteresis prevents flicker around thresholds
  assert.equal(pickBarMode(525, 520, 104, 5, "compact"), "compact");
  assert.equal(pickBarMode(536, 520, 104, 5, "compact"), "wide");
  assert.equal(pickBarMode(110, 520, 104, 5, "tight"), "tight");
  assert.equal(pickBarMode(120, 520, 104, 5, "tight"), "compact");

  // Single visible tool stays direct (no redundant Tools wrapper); zero/unlaid-out width stays wide
  assert.equal(pickBarMode(120, 520, 104, 1, "wide"), "wide");
  assert.equal(pickBarMode(0, 520, 104, 5, "wide"), "wide");
});

test("bar.feature.ts collapses to ONE Tools button at narrow width with active filter count, Roulette, keyboard/Escape, and restores wide bar", async () => {
  fakeChrome();
  const page = fakePage("https://www.roblox.com/charts");
  let rowW = 970, sibWidths = [90, 110], roCb = null, openedRoul = [], popups = [];

  globalThis.ResizeObserver = class {
    constructor(cb) { roCb = cb; }
    observe() {}
    disconnect() {}
  };
  globalThis.MutationObserver = class {
    observe() {}
    disconnect() {}
  };
  globalThis.cancelAnimationFrame = () => {};
  globalThis.requestAnimationFrame = () => 0;
  globalThis.getComputedStyle = () => ({ paddingLeft: "0px", paddingRight: "0px", columnGap: "8px", gap: "8px" });
  const addLayout = (el, getW, getTop = () => 100) => {
    Object.defineProperty(el, "clientWidth", { get: getW, configurable: true });
    el.getBoundingClientRect = () => ({ left: 0, top: getTop(), right: getW(), bottom: getTop() + 32, width: getW(), height: 32 });
    el.classList = {
      _s: new Set((el.getAttribute("class") ?? "").split(/\s+/).filter(Boolean)),
      toggle(c, on) { if (on === undefined ? !this._s.has(c) : on) this._s.add(c); else this._s.delete(c); el.setAttribute("class", [...this._s].join(" ")); },
      contains(c) { return this._s.has(c); },
    };
    return el;
  };

  const row = addLayout(page.el("div", { class: "filter-items-container" }), () => rowW);
  const dev = addLayout(page.el("button", {}, "Computer"), () => sibWidths[0]);
  const country = addLayout(page.el("button", {}, "United States"), () => sibWidths[1]);
  const slotHost = addLayout(page.el("div"), () => 100);
  row.append(dev, country, slotHost);
  page.body.append(row);

  globalThis.__rxBarTest = {
    popups,
    openedRoul,
    makeBtn(o) {
      const tx = page.el("span", { class: "k-tx" }, o.label);
      const el = addLayout(page.el("button", { type: "button" }, tx), () => 100);
      el._press = o.onPress;
      el._label = o.label;
      el._pressed = o.pressed ?? null;
      el.focus = () => { globalThis.document.activeElement = el; };
      return {
        el,
        set(p) {
          if (p.label !== undefined) { el._label = p.label; tx.textContent = p.label; }
          if (p.pressed !== undefined) { el._pressed = p.pressed; el.setAttribute("aria-pressed", p.pressed === null ? "" : String(p.pressed)); }
        },
      };
    },
    makeSelect(o) {
      const el = addLayout(page.el("button", { type: "button", "aria-label": `${o.label}: ${o.value}` }, o.label), () => 140);
      el._value = o.value;
      el._onChange = o.onChange;
      return { el, set(p) { if (p.value !== undefined) el._value = p.value; } };
    },
    mount(host) {
      const box = page.el("div", { class: "rx" });
      host._shadow = box;
      return { box };
    },
    openPopover(anchor, o) {
      let resolveClosed;
      const closed = new Promise((r) => { resolveClosed = r; });
      let open = true;
      anchor.setAttribute("aria-expanded", "true");
      const p = {
        anchor,
        label: o.label,
        body: o.body,
        get open() { return open; },
        closed,
        close() {
          if (!open) return;
          open = false;
          anchor.setAttribute("aria-expanded", "false");
          anchor.focus?.(); // simulates float.ts focus return on Escape / close
          resolveClosed();
        },
      };
      popups.push(p);
      return p;
    },
  };

  const m = await load("", {
    code: `export * as bar from "./features/discover-chat/charts/bar.feature";
export { setView, START } from "./features/discover-chat/charts/view.shared";`,
    stub: {
      "core": `export const h = (tag, props = {}, ...kids) => {
        const el = document.createElement(tag);
        el.hidden = false;
        if (props) for (const [k, v] of Object.entries(props)) {
          if (k === "hidden") el.hidden = !!v;
          else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
          else if (v != null && v !== false) el.setAttribute(k, v === true ? "" : String(v));
        }
        el.assignedElements = () => [];
        el.classList = {
          _s: new Set((el.getAttribute("class") ?? "").split(/\\s+/).filter(Boolean)),
          toggle(c, on) { if (on === undefined ? !this._s.has(c) : on) this._s.add(c); else this._s.delete(c); el.setAttribute("class", [...this._s].join(" ")); },
          contains(c) { return this._s.has(c); },
        };
        for (const k of kids.flat()) if (k != null && k !== false) el.append(k);
        return el;
      };`,
      "ui": `export const button = (o) => globalThis.__rxBarTest.makeBtn(o);
export const mount = (host) => globalThis.__rxBarTest.mount(host);`,
      "ui/float.shared": `export const select = (o) => globalThis.__rxBarTest.makeSelect(o);
export const openPopover = (a, o) => globalThis.__rxBarTest.openPopover(a, o);`,
      "ui/icons": `export const iFilter = "", iDice = "";`,
      "features/discover-chat/lists/store.shared": `export const countLists = async (run) => { run(2); return () => {}; };`,
      "features/servers/public": `export const openRoulette = async (ctx, from) => { globalThis.__rxBarTest.openedRoul.push({ from, aborted: ctx.signal.aborted }); };`,
    },
  });

  const ac = new AbortController();
  const settings = { "discover.chartTools": true, "discover.playlists": true, "discover.hide": true, "discover.roulette": true };
  const watchers = [];
  await m.bar.start({
    slot: slotHost,
    signal: ac.signal,
    get: (id) => !!settings[id],
    watch: (ids, run) => watchers.push({ ids, run }),
    undo: (fn) => ac.signal.addEventListener("abort", fn),
    each: () => {},
    place: () => {},
  });
  await later(10);

  const [wideBar, compactBar] = slotHost._shadow.children;
  const toolsBtn = compactBar.children[0];
  assert.equal(wideBar.hidden, false, "wide toolbar shown on desktop");
  assert.equal(compactBar.hidden, true, "compact Tools button hidden on desktop");
  assert.match(slotHost.style.cssText, /flex:1 1 auto/);

  // Narrow to 390px phone -> collapses to ONE Tools button in filter row
  rowW = 358;
  roCb();
  assert.equal(wideBar.hidden, true, "wide toolbar hidden at 390px");
  assert.equal(compactBar.hidden, false, "compact Tools button shown at 390px");
  assert.equal(compactBar.classList.contains("tight"), false, "standard 390px keeps Tools label");
  assert.match(slotHost.style.cssText, /flex:0 0 auto/, "compact host takes only button width so native filters stay on line 1");
  assert.equal(toolsBtn.getAttribute("aria-label"), "Tools");

  // Long localized country name at 390px -> tight mode, still accessible as "Tools"
  sibWidths = [95, 195];
  roCb();
  assert.equal(compactBar.classList.contains("tight"), true, "long localized country name activates tight mode");
  assert.equal(toolsBtn.getAttribute("aria-label"), "Tools");

  // Active filter count badge displayed on Tools button when closed
  m.setView({ filter: { q: "obby", minPlayers: 100, minRating: 0 } });
  assert.equal(toolsBtn._label, "Tools (2)");
  assert.equal(toolsBtn.getAttribute("aria-label"), "Tools (2)");
  assert.equal(toolsBtn._pressed, true);
  assert.equal(toolsBtn.querySelector(".cnt").textContent, "2");

  // Open Tools popover -> contains Filter, Sort, Roulette, Playlists, Hidden
  toolsBtn._press();
  assert.equal(popups.length, 1);
  const pop = popups[0];
  assert.equal(pop.label, "RoExtra tools for these games");
  const menuItems = pop.body.children;
  assert.equal(menuItems[0]._label, "Filter (2)");
  assert.equal(menuItems[2]._label, "Roulette");
  assert.equal(menuItems[2].getAttribute("aria-haspopup"), "dialog");
  assert.equal(menuItems[3]._label, "Playlists (2)");
  assert.equal(menuItems[4]._label, "Hidden");

  // Pressing Roulette closes popover (focus returns to toolsBtn) and opens Roulette anchored to toolsBtn
  await menuItems[2]._press();
  assert.equal(pop.open, false, "Tools popover closes before opening Roulette dialog");
  assert.equal(globalThis.document.activeElement, toolsBtn, "focus returns to Tools button");
  assert.equal(openedRoul.length, 1);
  assert.equal(openedRoul[0].from, toolsBtn);

  // Reopen Tools, then turn Roulette off live -> Roulette hides inside open popover
  toolsBtn._press();
  assert.equal(popups.length, 2);
  settings["discover.roulette"] = false;
  for (const w of watchers) if (w.ids.includes("discover.roulette")) w.run();
  assert.equal(popups[1].body.children[2].hidden, true, "Roulette hides live when setting turns off");

  // Resize back to desktop -> popover closes and wide toolbar returns
  rowW = 970; sibWidths = [90, 110];
  roCb();
  assert.equal(popups[1].open, false, "open compact popover closes when returning to wide mode");
  assert.equal(wideBar.hidden, false);
  assert.equal(compactBar.hidden, true);
  assert.match(slotHost.style.cssText, /flex:1 1 auto/);

  m.setView(m.START);
  ac.abort();
});

test("openAddToPlaylist and openBlockList reject immediately when their setting is off (never wait 8s)", async () => {
  fakeChrome({ local: { "roxtra.settings": { "discover.playlists": false, "discover.hide": false } } });
  fakePage("https://www.roblox.com/home");
  const pub = await load("features/discover-chat/public.ts");
  const from = Date.now();
  await assert.rejects(
    Promise.race([
      pub.openAddToPlaylist(/** @type {any} */ ({}), { universeId: 1, placeId: 2, name: "A" }),
      later(500).then(() => { throw new Error("HUNG"); }),
    ]),
    /playlists|turned off/i,
  );
  assert.ok(Date.now() - from < 400, "openAddToPlaylist must reject fast without waiting 8s");

  const from2 = Date.now();
  await assert.rejects(
    Promise.race([
      pub.openBlockList(),
      later(500).then(() => { throw new Error("HUNG"); }),
    ]),
    /hide|hidden|turned off/i,
  );
  assert.ok(Date.now() - from2 < 400, "openBlockList must reject fast without waiting 8s");
});

test("windows.feature.ts gates Add when discover.playlists is off even while discover.hide is on", async () => {
  fakeChrome({ local: { "roxtra.settings": { "discover.playlists": false, "discover.hide": true } } });
  fakePage("https://www.roblox.com/charts");
  let openedAdd = 0, openedBlock = 0;
  globalThis.__rxWinTest = {
    openAdd: async (sig) => { if (sig.aborted) return; openedAdd++; },
    openBlock: async (ctx) => { if (ctx.signal.aborted) return; openedBlock++; },
  };
  const m = await load("", {
    code: `export * as win from "./features/discover-chat/lists/windows.feature";
export { lists } from "./features/discover-chat/lists/doors.shared";
export { openAddToPlaylist, openBlockList } from "./features/discover-chat/public";`,
    stub: {
      "features/discover-chat/lists/add": `export const openAdd = (sig, a, g, all) => globalThis.__rxWinTest.openAdd(sig, a, g, all);`,
      "features/discover-chat/lists/hide": `export const openHidden = async () => {}, openBlock = (ctx) => globalThis.__rxWinTest.openBlock(ctx);`,
      "features/discover-chat/lists/manage": `export const openPlaylists = async () => {};`,
      "ui/toast.shared": `export const toast = () => {};`,
    },
  });
  const ac = new AbortController();
  const state = { "discover.playlists": false, "discover.hide": true };
  const watchers = [];
  m.win.start({
    signal: ac.signal,
    get: (id) => state[id],
    watch: (ids, run) => watchers.push({ ids, run }),
    undo: (fn) => ac.signal.addEventListener("abort", fn),
  });
  const door = await m.lists.get();
  await assert.rejects(door.add(/** @type {any} */ ({}), { universeId: 1, placeId: 2, name: "A" }), /playlists|turned off/i);
  assert.equal(openedAdd, 0, "openAdd must not open when discover.playlists is off");
  door.block();
  await later(10);
  assert.equal(openedBlock, 1, "openBlock still opens when discover.hide is on");
  // Toggle playlists ON live -> add now succeeds
  state["discover.playlists"] = true;
  for (const w of watchers) if (w.ids.includes("discover.playlists")) w.run();
  await door.add(/** @type {any} */ ({}), { universeId: 1, placeId: 2, name: "A" });
  assert.equal(openedAdd, 1, "openAdd works once discover.playlists is toggled back on");
  ac.abort();
});
