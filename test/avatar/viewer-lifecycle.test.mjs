// Focused unit tests for G08.3: avatar/viewer observer cleanup on context-loss pause/reload and ImageBitmap.close() on eviction/abort.
import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { fakeChrome, fakePage, later, load } from "../kit.mjs";

fakeChrome();
const page = fakePage("https://www.roblox.com/catalog/1/Hat");
const El = page.body.constructor;
El.prototype.replaceChildren = function (...k) { for (const x of [...this.kids]) x.remove?.(); this.kids = []; this.append(...k); };
Object.defineProperty(El.prototype, "dataset", { get() { return this._ds ??= {}; } });
El.prototype.clientWidth = 300;
El.prototype.clientHeight = 300;
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
globalThis.devicePixelRatio = 1;

// ── G08.3 (scene.ts): ImageBitmap.close() on eviction, abort, and !whole ─────
test("G08.3: viewer/scene.ts closes ImageBitmaps on cache eviction, build abort, and incomplete scene release", async () => {
  const prevFetch = globalThis.fetch, prevBmp = globalThis.createImageBitmap, prevSession = globalThis.sessionStorage;
  const closed = [], created = [];
  const objText = "v 0 0 0\nv 1 0 0\nv 0 1 0\nusemtl m\nf 1 2 3\n";
  let bmpGate = null;
  globalThis.sessionStorage = { getItem: () => null, setItem() {} };
  globalThis.fetch = async (url, { signal }) => {
    const s = String(url);
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const makeRes = (body) => new Response(body, { status: 200 });
    if (s.includes("manifest_")) {
      const id = s.split("manifest_")[1];
      return makeRes(JSON.stringify({ obj: `obj_${id}`, mtl: `mtl_${id}` }));
    }
    if (s.includes("obj_")) return makeRes(objText);
    if (s.includes("mtl_")) {
      const id = s.split("mtl_")[1];
      if (id === "partial") return makeRes("newmtl m\nmap_Kd img_ok\nnewmtl m2\nmap_Kd img_missing\n");
      if (id === "abort") return makeRes("newmtl m\nmap_Kd img_fast\nnewmtl m2\nmap_Kd img_slow\n");
      return makeRes(`newmtl m\nmap_Kd img_${id}\n`);
    }
    if (s.includes("img_missing")) return new Response("nope", { status: 500 });
    return makeRes("pixels");
  };
  globalThis.createImageBitmap = async (blob) => {
    const id = created.length;
    const bmp = { id, closed: false, close() { if (!this.closed) { this.closed = true; closed.push(id); } } };
    created.push(bmp);
    if (bmpGate) await bmpGate(id);
    return bmp;
  };

  try {
    const S = await load("features/avatar/viewer/scene.ts");
    const life = new AbortController();
    const scenes = S.makeScenes({ signal: life.signal }, async () => ({ fail: "error" }));

    // 1. Eviction: load 7 distinct scenes (MAX_SCENES = 6), releasing each after ready
    const held = [];
    for (let i = 1; i <= 7; i++) {
      const handle = scenes(`manifest_${i}`, false);
      await handle.scene;
      handle.release();
      held.push(i);
    }
    assert.ok(closed.includes(0), "evicted oldest scene (bitmap 0) was closed when 7th scene loaded");
    assert.ok(!closed.includes(6), "newest cached scene bitmap stays open");

    // 2. Abort mid-build: first bitmap finishes, second is still pending when released
    let releaseSlow;
    const beforeAbort = created.length;
    bmpGate = async (id) => {
      if (id === beforeAbort + 1) await new Promise((ok) => { releaseSlow = ok; });
    };
    const aborted = scenes("manifest_abort", false);
    aborted.scene.catch(() => {});
    for (let i = 0; i < 40 && !releaseSlow; i++) await later(5);
    assert.ok(releaseSlow, "second bitmap is in flight");
    aborted.release();
    releaseSlow();
    await later(20);
    assert.ok(created[beforeAbort].closed, "already-created bitmap closed on build abort");
    assert.ok(created[beforeAbort + 1].closed, "late-resolving bitmap closed on build abort");
    bmpGate = null;

    // 3. Incomplete scene (!whole): stays open while viewer holds it, closes on release
    const beforePartial = created.length;
    const partial = scenes("manifest_partial", false);
    const sc = await partial.scene;
    assert.equal(sc.whole, false);
    assert.equal(created[beforePartial].closed, false, "partial scene bitmap stays open while viewer holds ref");
    partial.release();
    assert.equal(created[beforePartial].closed, true, "partial scene bitmap closes once viewer releases it");

    life.abort();
  } finally {
    globalThis.fetch = prevFetch;
    globalThis.createImageBitmap = prevBmp;
    globalThis.sessionStorage = prevSession;
  }
});

// ── G08.3 (mount.ts): child AbortController cleanup on pause & reload ────────
test("G08.3: viewer/mount.ts cleans up IO, RO, listeners, and scene refcount on context-loss pause and Reload", async () => {
  let activeIO = 0, activeRO = 0;
  const visListeners = new Set();
  const origDocAdd = document.addEventListener.bind(document), origDocRem = document.removeEventListener.bind(document);
  document.addEventListener = (type, fn, opts) => {
    if (type === "visibilitychange") {
      visListeners.add(fn);
      opts?.signal?.addEventListener("abort", () => { visListeners.delete(fn); }, { once: true });
    }
    return origDocAdd(type, fn, opts);
  };
  document.removeEventListener = (type, fn, opts) => {
    if (type === "visibilitychange") visListeners.delete(fn);
    return origDocRem(type, fn, opts);
  };
  const prevIO = globalThis.IntersectionObserver, prevRO = globalThis.ResizeObserver;
  globalThis.IntersectionObserver = class {
    constructor(cb) { this.cb = cb; this.on = false; }
    observe() { if (!this.on) { this.on = true; activeIO++; } }
    disconnect() { if (this.on) { this.on = false; activeIO--; } }
  };
  globalThis.ResizeObserver = class {
    constructor(cb) { this.cb = cb; this.on = false; }
    observe() { if (!this.on) { this.on = true; activeRO++; } }
    disconnect() { if (this.on) { this.on = false; activeRO--; } }
  };

  let users = 0, paintCalls = 0, loseCalls = 0;
  const fakeScene = {
    mesh: { min: { x: -1, y: 0, z: -1 }, max: { x: 1, y: 5, z: 1 }, tris: 1, batches: [] },
    mats: new Map(), images: new Map(), whole: true,
  };
  const scenes = () => {
    users++;
    let held = true;
    return { scene: Promise.resolve(fakeScene), release() { if (held) { held = false; users--; } } };
  };

  const M = await load("features/avatar/viewer/mount.ts", {
    stub: {
      "core": `
        export const setting = () => false;
        export function h(tag, props, ...kids) {
          const el = document.createElement(tag);
          for (const [k, v] of Object.entries(props ?? {})) {
            if (v == null || v === false) continue;
            if (k === "style" && typeof v === "object") Object.assign(el.style, v);
            else el.setAttribute(k, v === true ? "" : String(v));
          }
          for (const kid of kids.flat(9)) if (kid != null && kid !== false) el.append(kid);
          return el;
        }
      `,
      "ui": `
        export const button = (o) => {
          const el = document.createElement("button");
          el.textContent = o.label;
          el.addEventListener("click", () => o.onPress?.());
          return { el, set() {} };
        };
        export const enter = () => {};
        export const isStill = () => true;
        export const mount = (host) => ({ box: host });
      `,
      "features/avatar/viewer/gl": `
        export const IDENT = new Float32Array(16);
        export const openGl = (canvas) => ({ getExtension: () => ({ loseContext() { globalThis.__rxMountSpy.lose(); } }) });
        export const makePainter = () => () => { globalThis.__rxMountSpy.paint(); };
        export const persp = () => new Float32Array(16);
        export const lookAt = () => new Float32Array(16);
        export const times = () => [0, 0, 0, 1];
      `,
      "features/avatar/viewer/input": `
        export const clampPitch = (v) => v;
        export const control = () => () => false;
      `,
    },
  });
  globalThis.__rxMountSpy = { paint: () => paintCalls++, lose: () => loseCalls++ };

  mock.timers.enable({ apis: ["setTimeout"] });
  const host = page.el("div");
  page.body.append(host);
  const ctx = { signal: new AbortController().signal };
  try {
    const viewer = M.makeViewer(scenes);
    const handle = viewer.mountViewer(ctx, host, "hash1");
    await handle.ready;
    assert.deepEqual([activeIO, activeRO, visListeners.size, users], [1, 1, 1, 1], "initial open holds exactly 1 of each resource");

    // Force context loss > LOST_MS (5000 ms), then Reload twice
    for (let cycle = 1; cycle <= 2; cycle++) {
      const canvas = host.querySelector("canvas");
      assert.ok(canvas, `cycle ${cycle}: canvas exists`);
      const ev = new Event("webglcontextlost");
      ev.preventDefault = () => {};
      canvas.dispatchEvent(ev);
      mock.timers.tick(5_500);

      // While paused, previous attempt's observers, visibilitychange, and scene refcount must ALL be released
      assert.deepEqual([activeIO, activeRO, visListeners.size, users], [0, 0, 0, 0], `cycle ${cycle}: paused cleans up all observers, listeners, and refcount`);

      // A late webglcontextrestored on the detached old canvas must NOT paint
      const beforeLate = paintCalls;
      canvas.dispatchEvent(new Event("webglcontextrestored"));
      assert.equal(paintCalls, beforeLate, `cycle ${cycle}: stale canvas webglcontextrestored does nothing`);

      // Click "Reload 3D view"
      const reloadBtn = host.querySelector("button");
      assert.ok(reloadBtn && reloadBtn.textContent.includes("Reload"), `cycle ${cycle}: Reload button shown`);
      reloadBtn.dispatchEvent(new Event("click"));
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
      assert.deepEqual([activeIO, activeRO, visListeners.size, users], [1, 1, 1, 1], `cycle ${cycle}: Reload restores exactly 1 of each resource`);
    }

    handle.destroy();
    assert.deepEqual([activeIO, activeRO, visListeners.size, users], [0, 0, 0, 0], "destroy cleans up everything");
  } finally {
    mock.timers.reset();
    host.remove();
    document.addEventListener = origDocAdd;
    document.removeEventListener = origDocRem;
    globalThis.IntersectionObserver = prevIO;
    globalThis.ResizeObserver = prevRO;
  }
});
