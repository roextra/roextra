// Focused unit tests for RoExtra 1.2.4 avatar editor rendering, thumbnail queue/cache, idle wakeups, audio suspend, and ready/drawn separation (A08.1, A08.2, A08.3, A08.5, G08.2).
import assert from "node:assert/strict";
import * as esbuild from "esbuild";
import path from "node:path";
import test from "node:test";
import { SRC, tablesPlugin } from "../../build/plugins.mjs";
import { settingsTables } from "../../build/tables.mjs";
import { fakeChrome, fakePage, later, load } from "../kit.mjs";

const page = fakePage("chrome-extension://roxtra-test/avatar/page/index.html");
fakeChrome();
const El = page.body.constructor;
El.prototype.replaceChildren = function (...k) { for (const x of [...this.kids]) x.remove?.(); this.kids = []; this.append(...k); };
Object.defineProperty(El.prototype, "classList", {
  get() {
    const all = new Set((this.getAttribute("class") ?? "").split(/\s+/).filter(Boolean));
    const put = () => this.setAttribute("class", [...all].join(" "));
    return {
      add(c) { all.add(c); put(); },
      remove(c) { all.delete(c); put(); },
      toggle(c, on) { if (on ?? !all.has(c)) all.add(c); else all.delete(c); put(); },
      contains: (c) => all.has(c),
    };
  },
});
document.createElementNS = (_, t) => document.createElement(t);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
globalThis.devicePixelRatio = 1;
globalThis.ResizeObserver = class { constructor(cb) { this.cb = cb; } observe() {} disconnect() {} };
globalThis.FileReader = class {
  readAsDataURL(blob) {
    Promise.resolve(blob.text ? blob.text() : String(blob)).then((t) => {
      this.result = `data:image/webp;base64,${Buffer.from(t).toString("base64")}`;
      this.onload?.();
    });
  }
};

// Spy state shared with the stubbed WebGLRenderer and engine dependencies
const spy = globalThis.__rxEngineSpy = {
  renders: 0,
  shadowUpdates: 0,
  contextLost: false,
  still: false,
  makes: [],
  makeGate: null,
  renderGate: null,
  lastGl: null,
  figure: null,
  clip: null,
  lastBones: null,
  reset() {
    this.renders = 0;
    this.shadowUpdates = 0;
    this.contextLost = false;
    this.still = false;
    this.makes = [];
    this.makeGate = null;
    this.renderGate = null;
    this.lastGl = null;
    this.figure = null;
    this.clip = null;
    this.lastBones = null;
  },
};

const origCreate = document.createElement.bind(document);
document.createElement = (tag) => {
  const el = origCreate(tag);
  if (tag === "canvas") {
    el.width = 150;
    el.height = 150;
    el.getContext = () => ({ drawImage() {} });
    el.toBlob = (cb) => cb(new Blob([`shot:${spy.renders}`], { type: "image/webp" }));
  }
  return el;
};

let bundleSeq = 0;
const tables = await settingsTables();
async function loadEngineHarness() {
  const realThree = path.resolve(SRC, "../node_modules/three/build/three.module.js");
  const stubs = {
    "ui/index": `export const isStill = () => globalThis.__rxEngineSpy.still; export const icon = () => document.createElement("span"); export const iconButton = () => ({ el: document.createElement("button") }); export const button = () => ({ el: document.createElement("button") });`,
    "ui/menu": `export const openMenu = () => {};`,
    "ui/flow.shared": `export const failed = () => document.createElement("div"); export const skeleton = () => document.createElement("div"); export const swap = async () => {}; export const waitText = () => document.createElement("div");`,
    "ui/toast.shared": `export const copy = () => {};`,
    "ui/window.shared": `export const asking = () => false;`,
    "features/avatar/editor/engine/backdrop": `import { Group } from "three"; export const makeBackdrop = () => ({ root: new Group(), colour: null, step() {}, hang() {}, free() {} });`,
    "features/avatar/editor/engine/glow": `export const makeGlow = () => ({ inks: [], draw() {}, free() {} });`,
    "features/avatar/editor/engine/effects": `import { Group, MeshBasicMaterial } from "three"; export const ink = () => new MeshBasicMaterial(); export const makeEffects = () => ({ root: new Group(), step() { return false; }, muted() {}, clear() {}, free() {} });`,
    "features/avatar/editor/engine/figure": `import { Group } from "three";
      export const bounds = () => ({ tall: 5, reach: 0, mid: [0, 4.6, 0], box: { lo: [-2, 0, -1], hi: [2, 5, 1] }, head: { lo: [-0.6, 4, -0.6], hi: [0.6, 5.2, 0.6] } });
      export const makeStore = () => ({
        first: () => [],
        take: () => [],
        build: (f) => { const bones = f.bones.map(() => new Group()); globalThis.__rxEngineSpy.lastBones = bones; return { root: new Group(), bones, figure: f, hangs: new Map(), shines: false, free() {} }; },
        during: (fn) => fn([]),
        image: () => null,
        forget() {},
        stop() {},
      });`,
    "features/avatar/editor/engine/link": `export const makeLink = () => ({
      async make(look, bg, exact, have, who, aside) {
        const s = globalThis.__rxEngineSpy;
        s.makes.push({ look, aside });
        if (s.makeGate) await s.makeGate(look, aside);
        const f = s.figure ?? { type: "R15", bones: [], geos: [], images: [], pieces: [], hangs: [], tones: [], hip: 2, moves: {}, face: null, calm: false, armed: false, frames: [], clips: [], sparks: [], back: null, lost: [], short: false };
        return { f, late: false, bare: false };
      },
      async clip(id) { return globalThis.__rxEngineSpy.clip ? globalThis.__rxEngineSpy.clip(id) : { clip: null }; },
      async load() { return { bytes: null, gone: true }; },
      retry() {},
    });`,
  };
  const plugin = {
    name: "engine-test-stubs",
    setup(b) {
      b.onResolve({ filter: /^three$/ }, (a) => a.importer === "fake-three" ? { path: realThree } : { path: "fake-three", namespace: "fake-three" });
      b.onLoad({ filter: /.*/, namespace: "fake-three" }, () => ({
        loader: "js",
        resolveDir: SRC,
        contents: `
          export * from ${JSON.stringify(realThree)};
          import { Color } from ${JSON.stringify(realThree)};
          export class WebGLRenderer {
            constructor() {
              this.domElement = document.createElement("canvas");
              this.shadowMap = { enabled: false, type: 0, autoUpdate: true, needsUpdate: false };
              this.capabilities = { getMaxAnisotropy: () => 1 };
              this._clear = new Color(0); this._alpha = 1;
              globalThis.__rxEngineSpy.lastGl = this;
            }
            initTexture() {}
            compileAsync() { return Promise.resolve(); }
            setClearColor(c, a = 1) { this._clear = c instanceof Color ? c : new Color(c); this._alpha = a; }
            getClearColor(t) { return t.copy(this._clear); }
            getClearAlpha() { return this._alpha; }
            setPixelRatio() {}
            setSize() {}
            getContext() { return { isContextLost: () => globalThis.__rxEngineSpy.contextLost }; }
            render() {
              const s = globalThis.__rxEngineSpy;
              s.renders++;
              if (this.shadowMap.needsUpdate) { s.shadowUpdates++; this.shadowMap.needsUpdate = false; }
            }
            dispose() {}
            forceContextLoss() {}
          }
        `,
      }));
      b.onResolve({ filter: /^\.\.?\// }, (a) => {
        const p = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replaceAll("\\", "/").replace(/\.ts$/, "");
        const key = p === "ui" ? "ui/index" : p;
        return key in stubs ? { path: key, namespace: "stub" } : undefined;
      });
      b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: stubs[a.path], resolveDir: SRC, loader: "ts" }));
    },
  };
  const r = await esbuild.build({
    stdin: { contents: `export { startEngine } from "./features/avatar/editor/page/engine"; export { drawnPicture } from "./features/avatar/editor/page/cards";`, resolveDir: SRC, loader: "ts" },
    bundle: true, format: "esm", target: "es2022", write: false, logLevel: "error",
    define: { __RX_F__: '"f"', __RX_TEST__: "true" },
    plugins: [plugin, tablesPlugin({ "rx:settings": tables["rx:settings"], "rx:limits": tables["rx:limits"], "rx:features": { BARE: [] }, "rx:worker": { MODULES: [], PARTS: [] } })],
  });
  return import(`data:text/javascript;base64,${Buffer.from(r.outputFiles[0].text).toString("base64")}#eng${bundleSeq++}`);
}

const E = await loadEngineHarness();
const DOC = (tag) => ({ look: { type: "R15", assets: [{ id: tag, name: `Item ${tag}`, assetType: { id: 8, name: "Hat" } }], colors: null, scales: { height: 1, width: 1, head: 1, depth: 1, proportion: 0, bodyType: 0 } }, bg: null });

// ── A08.1: Discard stale thumbnail work & prioritize Keep ────────────────────
test("A08.1: disconnected cards and aborted screens are discarded at dequeue, and urgent Keep runs ahead of queued cards", async () => {
  spy.reset();
  const stop = new AbortController(), box = page.el("div");
  page.body.append(box);
  const engine = await E.startEngine(box, { effects: false, muted: true, exact: false, dark: true }, () => {}, stop.signal);
  try {
    let releaseFirst;
    const order = [];
    spy.makeGate = async (look, aside) => {
      if (!aside) return;
      const id = look.assets[0].id;
      order.push(id);
      if (id === 1) await new Promise((ok) => { releaseFirst = ok; });
    };
    const row1 = { id: 1 }, row2 = { id: 2 }, row3 = { id: 3 };
    let card2Connected = true, screenAborted = false, get2 = 0, get3 = 0;

    // 1 starts immediately and blocks on releaseFirst
    const p1 = engine.picture(row1, async () => DOC(1), { want: () => true });
    // 2 and 3 queue behind 1
    const p2 = engine.picture(row2, async () => { get2++; return DOC(2); }, { want: () => card2Connected });
    const p3 = engine.picture(row3, async () => { get3++; return DOC(3); }, { want: () => !screenAborted });
    // 4 is a visible card that stays connected
    const row4 = { id: 4 };
    const p4 = engine.picture(row4, async () => DOC(4), { want: () => true });
    // 99 is an explicit Keep save (urgent, uncached)
    const pKeep = engine.picture(null, async () => DOC(99), { quality: 0.6, urgent: true });

    await later(10);
    // Scroll card 2 out of list and abort card 3's screen BEFORE they dequeue
    card2Connected = false;
    screenAborted = true;
    releaseFirst();

    const [r1, r2, r3, r4, rKeep] = await Promise.all([p1, p2, p3, p4, pKeep]);
    assert.ok(r1 && r1.startsWith("data:image/webp"), "in-flight card 1 finishes");
    assert.equal(r2, null, "disconnected card 2 is skipped");
    assert.equal(r3, null, "aborted-screen card 3 is skipped");
    assert.equal(get2, 0, "disconnected card 2 never called get()");
    assert.equal(get3, 0, "aborted-screen card 3 never called get()");
    assert.ok(rKeep && rKeep.startsWith("data:image/webp"), "Keep snapshot succeeds");
    assert.ok(r4 && r4.startsWith("data:image/webp"), "connected card 4 succeeds");
    assert.deepEqual(order, [1, 99, 4], "Keep (99) runs ahead of queued card 4, while stale 2 and 3 never run");
  } finally {
    stop.abort();
    box.remove();
  }
});

// ── A08.2: WeakMap keyed by row object & bypass cache for Keep ───────────────
test("A08.2: WeakMap expires replaced outfit rows with identical id/date/name and skips caching Keep snapshots", async () => {
  spy.reset();
  const stop = new AbortController(), box = page.el("div");
  page.body.append(box);
  const engine = await E.startEngine(box, { effects: false, muted: true, exact: false, dark: true }, () => {}, stop.signal);
  try {
    const oldRow = { id: 42, date: 1000, name: "Summer", buffer: "OLD" };
    const sameRowAgain = oldRow;
    const replacedRow = { id: 42, date: 1000, name: "Summer", buffer: "NEW" };

    const pic1 = await engine.picture(oldRow, async () => DOC(10));
    const makesAfter1 = spy.makes.length;
    const pic2 = await engine.picture(sameRowAgain, async () => DOC(10));
    assert.equal(spy.makes.length, makesAfter1, "unchanged row object hits WeakMap cache");
    assert.equal(pic2, pic1);

    // Cross-tab replacement creates a new object with identical id/date/name
    const pic3 = await engine.picture(replacedRow, async () => DOC(20));
    assert.equal(spy.makes.length, makesAfter1 + 1, "replaced row object misses WeakMap cache and redraws");
    assert.notEqual(pic3, pic1, "replaced row gets newly rendered image");

    // One-use Keep snapshots (key: null) must not reuse cache
    const k1 = await engine.picture(null, async () => DOC(30), { quality: 0.6, urgent: true });
    const makesAfterK1 = spy.makes.length;
    const k2 = await engine.picture(null, async () => DOC(30), { quality: 0.6, urgent: true });
    assert.equal(spy.makes.length, makesAfterK1 + 1, "Keep snapshot bypasses cache");
    assert.ok(k1 && k2);
  } finally {
    stop.abort();
    box.remove();
  }
});

// ── A08.3 + G08.2: Scoped wakeups, held/isStill throttling, shadow dirty flag ─
test("A08.3 + G08.2: a moving mouse keeps the figure alive, held & isStill skip wake draws, explicit edits draw once, and shadow map is dirty-flagged", async () => {
  spy.reset();
  const stop = new AbortController(), box = page.el("div");
  page.body.append(box);
  const engine = await E.startEngine(box, { effects: false, muted: true, exact: false, dark: true }, () => {}, stop.signal);
  try {
    engine.show(DOC(1));
    await later(40);
    // Pause animation (`motion.held = true`) and let any queued frame settle
    engine.hold(true);
    await later(40);
    const rendersHeld = spy.renders;

    // Moving pointer / scrolling on window OR on stage box while held must not draw
    window.dispatchEvent(new Event("pointermove"));
    window.dispatchEvent(new Event("wheel"));
    box.dispatchEvent(new Event("pointermove"));
    box.dispatchEvent(new Event("wheel"));
    await later(40);
    assert.equal(spy.renders, rendersHeld, "pointer/wheel events do not trigger renders while motion.held is true");

    // First studio() enters studio mode (starts 250ms view glide when !isStill), then a pure background edit while held draws exactly 1 frame WITHOUT re-rendering shadow map
    engine.studio({ fov: 55, sun: { color: "#ffffff", power: 1 }, moon: { color: "#ffffff", power: 0.5 }, ambient: true, shadow: true, clear: false, back: "#123456" });
    await later(300);
    const rendersBeforeBg = spy.renders, shadowsBeforeBg = spy.shadowUpdates;
    engine.studio({ fov: 55, sun: { color: "#ffffff", power: 1 }, moon: { color: "#ffffff", power: 0.5 }, ambient: true, shadow: true, clear: false, back: "#654321" });
    await later(40);
    assert.equal(spy.renders, rendersBeforeBg + 1, "explicit studio background edit draws exactly one frame while held");
    assert.equal(spy.shadowUpdates, shadowsBeforeBg, "pure background/lighting edit does not re-render 1024x1024 shadow map");

    // Twisting the figure (rotates root.rotation.y) DOES refresh the shadow map
    const shadowsBeforeTurn = spy.shadowUpdates;
    engine.turn(30);
    await later(40);
    assert.equal(spy.shadowUpdates, shadowsBeforeTurn + 1, "turning the figure updates shadow map");

    // Aiming the sun DOES refresh the shadow map
    const shadowsBeforeSun = spy.shadowUpdates;
    engine.aim("sun", true);
    await later(40);
    assert.equal(spy.shadowUpdates, shadowsBeforeSun + 1, "aiming sun updates shadow map");

    // Under isStill()=true (unpaused), pointermove/wheel on stage must NOT start a 1.5s 60fps loop
    spy.still = true;
    engine.hold(false);
    await later(40);
    const rendersStill = spy.renders;
    box.dispatchEvent(new Event("pointermove"));
    box.dispatchEvent(new Event("wheel"));
    window.dispatchEvent(new Event("pointermove"));
    await later(60);
    assert.equal(spy.renders, rendersStill, "isStill() keeps alive=false and renders 0 frames on pointer/wheel movement");

    // Explicit edit under isStill() still renders a single frame
    engine.options({ dark: false });
    await later(40);
    assert.equal(spy.renders, rendersStill + 1, "explicit options edit renders 1 frame under isStill() and stops");

    // Unpaused, the mouse anywhere in the editor wakes the figure: over the list too, or it would freeze in mid-move
    spy.still = false;
    const rendersBeforeWindow = spy.renders;
    window.dispatchEvent(new Event("pointermove"));
    await later(40);
    assert.ok(spy.renders > rendersBeforeWindow, "a mouse over the list wakes the figure");
  } finally {
    stop.abort();
    box.remove();
  }
});

// ── G08.2: sound.ts AudioContext suspends on document.hidden ─────────────────
test("G08.2: sound.ts suspends AudioContext on hidden tab, resumes when visible if unmuted, and cleans up visibilitychange on free()", async () => {
  const S = await load("features/avatar/editor/engine/sound.ts");
  const prevAudio = globalThis.AudioContext, prevNav = globalThis.navigator;
  const calls = [];
  class FakeAudioContext {
    destination = {};
    createGain() { return { gain: { value: 1 }, connect() { return this; } }; }
    createBufferSource() { return { buffer: null, loop: false, playbackRate: { value: 1 }, connect() { return this; }, start() {} }; }
    async decodeAudioData(b) { return b; }
    async suspend() { calls.push("suspend"); }
    async resume() { calls.push("resume"); }
    async close() { calls.push("close"); }
  }
  globalThis.AudioContext = FakeAudioContext;
  Object.defineProperty(globalThis, "navigator", { value: { userActivation: { hasBeenActive: true } }, configurable: true });
  document.hidden = false;
  try {
    const sound = S.makeSounds([{ kind: "sound", bone: 0, ref: 1, volume: 0.5, pitch: 1 }], async () => new ArrayBuffer(8), false);
    await later(5);
    page.show(false);
    assert.deepEqual(calls, ["suspend"], "hiding tab suspends AudioContext");
    page.show(true);
    assert.deepEqual(calls, ["suspend", "resume"], "returning to tab resumes AudioContext when unmuted");

    sound.muted(true);
    calls.length = 0;
    page.show(false);
    page.show(true);
    assert.ok(!calls.includes("resume"), "returning to tab while muted does not resume AudioContext");

    sound.muted(false);
    calls.length = 0;
    sound.free();
    assert.deepEqual(calls, ["close"]);
    calls.length = 0;
    page.show(false);
    page.show(true);
    assert.deepEqual(calls, [], "visibilitychange listener is cleaned up on free()");
  } finally {
    document.hidden = false;
    globalThis.AudioContext = prevAudio;
    Object.defineProperty(globalThis, "navigator", { value: prevNav, configurable: true });
  }
});

// ── A08.5: Separate avatar readiness from first successful figure draw ───────
test("A08.5: engine emits ready before draw and drawn only after first successful figure paint (not during context loss)", async () => {
  spy.reset();
  const stop = new AbortController(), box = page.el("div");
  page.body.append(box);
  const events = [];
  // Defer rAF manually so we can observe the gap between "ready" and actual paint()
  const prevRaf = globalThis.requestAnimationFrame;
  const rafs = [];
  globalThis.requestAnimationFrame = (fn) => { rafs.push(fn); return rafs.length; };
  const flushFrame = () => { const batch = rafs.splice(0); for (const fn of batch) fn(performance.now()); };
  const engine = await E.startEngine(box, { effects: false, muted: true, exact: false, dark: true }, (s) => events.push(s.state), stop.signal);
  try {
    // Initial empty draw (now === null) must NOT emit "drawn"
    flushFrame();
    assert.ok(!events.includes("drawn"), "empty scene paint before figure does not emit drawn");

    // Context lost before first figure draw: "ready" fires, paint runs while lost -> must NOT emit "drawn"
    spy.contextLost = true;
    engine.show(DOC(7));
    await later(20);
    assert.ok(events.includes("ready"), "ready emitted once figure is built");
    assert.ok(!events.includes("drawn"), "drawn has NOT emitted before frame runs");
    flushFrame();
    assert.ok(!events.includes("drawn"), "paint while context is lost does NOT emit drawn");

    // Context restored / healthy draw completes -> "drawn" fires exactly once
    spy.contextLost = false;
    engine.options({ dark: false });
    flushFrame();
    assert.equal(events.filter((s) => s === "drawn").length, 1, "drawn emits after first successful figure paint");
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
    stop.abort();
    box.remove();
  }
});

// ── A08.1 (cards.ts): drawnPicture passes live connection + screen signal ────
test("A08.1: cards.ts drawnPicture checks card connection and screen abort signal before and after draw", async () => {
  const screen = new AbortController();
  let calls = 0, passedWant = null;
  const pic1 = E.drawnPicture({ signal: screen.signal }, async (want) => { calls++; passedWant = want; return "data:image/webp;base64,AA=="; });
  // Trigger whenNear while disconnected: must not invoke draw()
  page.scrollTo(pic1);
  await later(5);
  assert.equal(calls, 0, "disconnected card never starts draw()");

  // Connect a second card, trigger whenNear, then disconnect before draw finishes
  let finishDraw;
  const pic2 = E.drawnPicture({ signal: screen.signal }, async (want) => {
    calls++;
    passedWant = want;
    assert.equal(want(), true, "want() is true while connected and screen active");
    await new Promise((ok) => { finishDraw = ok; });
    return null;
  });
  page.body.append(pic2);
  page.scrollTo(pic2);
  await later(5);
  assert.equal(calls, 1);
  pic2.remove();
  assert.equal(passedWant(), false, "want() turns false once card disconnects");
  finishDraw();
  await later(5);
  assert.equal(pic2.querySelector(".none"), null, "disconnected card does not append noPicture fallback");

  // Screen abort also flips want() to false even while connected
  const pic3 = E.drawnPicture({ signal: screen.signal }, async (want) => { passedWant = want; return "data:image/webp;base64,BB=="; });
  page.body.append(pic3);
  page.scrollTo(pic3);
  await later(5);
  assert.equal(passedWant(), true);
  screen.abort();
  assert.equal(passedWant(), false, "want() turns false once screen aborts");
  pic3.remove();
});

// ── P2 reduced-motion emote selection shows static pose ──────────────────────
test("reduced motion (isStill) shows static emote pose immediately when emote is selected", async () => {
  spy.reset();
  const ident = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];
  const makeClip = (id, y) => ({
    id, names: ["RightUpperArm"], controls: [], rate: 30, steps: 2, long: 1, hip: 2, strong: false, marks: [],
    table: Float32Array.from([0, y, 0, 0, 0, 0, 1, 0, y, 0, 0, 0, 0, 1]),
    face: new Float32Array(0),
  });
  spy.still = true;
  spy.figure = {
    type: "R15",
    bones: [{ name: "RightUpperArm", up: -1, c0: ident, c1: ident }],
    geos: [], images: [], pieces: [], hangs: [], tones: [], hip: 2,
    moves: { idle: [[900, 1]] }, face: null, calm: true, armed: false,
    frames: [], clips: [], sparks: [], back: null, lost: [], short: false,
  };
  spy.clip = async (id) => ({ clip: id === 901 ? makeClip(901, 0.4) : makeClip(900, 0.1) });

  const stop = new AbortController(), box = page.el("div");
  page.body.append(box);
  const engine = await E.startEngine(box, { effects: false, muted: true, exact: false, dark: true }, () => {}, stop.signal);
  try {
    engine.show(DOC(1));
    await later(40);
    const arm = spy.lastBones[0];
    assert.ok(Math.abs(arm.matrix.elements[13] - 0.1) < 1e-4, `expected idle arm y=0.1, got ${arm.matrix.elements[13]}`);

    engine.play({ emote: 901 });
    await later(40);
    assert.ok(Math.abs(arm.matrix.elements[13] - 0.4) < 1e-4, `expected static emote arm y=0.4 under reduced motion, got ${arm.matrix.elements[13]}`);

    // Must not keep running a 60fps loop under reduced motion
    const rendersAfter = spy.renders;
    await later(60);
    assert.equal(spy.renders, rendersAfter, "no continuous loop after showing static emote pose under isStill()");
  } finally {
    stop.abort();
    box.remove();
  }
});
