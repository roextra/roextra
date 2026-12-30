import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeChrome, fakePage, later, load } from "../kit.mjs";

const layout = "roxtra.communityLayout", settings = "roxtra.settings";
const hidden = { global: { hidden: ["group-games"] } };
async function fixture(path = "/communities/12/name", saved = hidden) {
  const page = fakePage("https://www.roblox.com" + path);
  const cache = new Map([["rx.gl.room", "88"], ["rx.cl", JSON.stringify({ on: true, cfg: saved })]]);
  globalThis.localStorage = { getItem: (k) => cache.get(k), setItem: (k, v) => cache.set(k, v), removeItem: (k) => cache.delete(k) };
  const styles = new Map();
  document.head.append = (el) => styles.set(el.id, el);
  document.createElement = () => ({ remove() { styles.delete(this.id); } });
  document.getElementById = (id) => styles.get(id);
  document.documentElement.toggleAttribute = (k, on) => on ? document.documentElement.setAttribute(k, "") : document.documentElement.removeAttribute(k);
  const { storage } = fakeChrome({ local: { [layout]: saved } });
  const early = await load("", { code: `export { run as paint } from "./features/communities/layout.early"; export { run as reserve } from "./features/communities/list.early";` });
  return { ...page, storage: storage.local, start() { early.paint(); early.reserve(); } };
}
const has = (id) => !!document.getElementById(id), home = () => document.documentElement.getAttribute("data-rx-cab") !== null;
const clean = () => assert.deepEqual([has("rx-cl"), home(), has("rx-gl-room")], [false, false, false]);

test("a switch-off in another tab before the header or sidebar arrives undoes both early styles", async () => {
  const p = await fixture();
  p.start();
  assert.match(document.getElementById("rx-cl").textContent, /group-games.*display:none/);
  assert.ok(home() && has("rx-gl-room"));
  await later();
  await p.storage.set({ [settings]: { "groups.layout": false, "groups.listTools": false } });
  await later();
  clean();
});
test("a pending early read cannot paint over a newer switch-off or a route change", async () => {
  for (const leave of [false, true]) {
    const p = await fixture(), get = p.storage.get;
    const wait = Promise.withResolvers();
    p.storage.get = async (keys) => { const got = await get(keys); await wait.promise; return got; };
    p.start();
    if (leave) p.go("/home");
    else await p.storage.set({ [settings]: { "groups.layout": false, "groups.listTools": false } });
    wait.resolve();
    await later();
    clean();
  }
});
test("community tabs, empty layouts and Configure without a header", async () => {
  const p = await fixture();
  p.start();
  await later();
  p.go("#!/store");
  assert.ok(!home());
  p.go("#!/about");
  assert.ok(home());
  p.go("/communities/configure?id=12");
  clean();
  (await fixture("/de/groups/configure?id=12")).start();
  clean();
  (await fixture("/groups/12", {})).start();
  await later();
  assert.ok(!home() && !has("rx-cl"));
});
