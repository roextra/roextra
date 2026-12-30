import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeChrome, load, startWorker } from "../kit.mjs";

const key = "roxtra.layout", settings = "roxtra.settings", flag = "bar.hidePlus";
const model = await load("features/look/layout/model");
const legacy = () => model.normalizeLayout({ sidebar: { order: ["/home", "/plus", "/plus#2"], hidden: ["/plus", "/plus#2"],
  links: [{ key: "custom:1", label: "Keep", url: "/plus" }] } });

test("localized rows and numbered duplicates keep their saved places", () => {
  const row = model.keyFromHref("https://www.roblox.com/pt-br/plus/?from=menu");
  const cfg = model.normalizeLayout({ sidebar: { order: ["/fr/plus#2", "/home", "/fr/plus"], hidden: ["/fr/plus#2"] } });
  assert.equal(row, "/plus");
  assert.deepEqual(cfg.sidebar.order, ["/plus#2", "/home", row]);
  assert.deepEqual(cfg.sidebar.hidden, ["/plus#2"]);
  assert.deepEqual(model.importLayout(model.exportLayout(cfg, true)).cfg.sidebar.hidden, ["/plus#2", "/plus"]);
});

test("a previous layout hide takes effect even with an explicit Cleanup off, preserving every other choice", async () => {
  const local = { [key]: legacy(), [settings]: { [flag]: false, "bar.sidebarTiny": true } };
  local[key].sidebar.hidden[0] = "/fr/plus";
  fakeChrome({ local }).declarativeNetRequest = { getDynamicRules: async () => [] };
  const { mod } = await startWorker(`export { worker } from "./features/look/worker";`);
  await mod.worker.started?.("update");
  assert.deepEqual(local[settings], { [flag]: true, "bar.sidebarTiny": true });
  const want = legacy();
  want.sidebar.hidden.shift();
  assert.deepEqual(local[key], want);
  local[settings][flag] = false;
  await mod.worker.started?.(null);
  assert.equal(local[settings][flag], false, "a later Show survives restart");
});

async function editing() {
  const local = { [key]: legacy(), [settings]: { [flag]: true } };
  fakeChrome({ local }).declarativeNetRequest = { getDynamicRules: async () => [] };
  const { post } = await startWorker(`export { worker } from "./features/look/worker";`);
  chrome.runtime.sendMessage = async (msg) => {
    const page = globalThis.document;
    delete globalThis.document;
    try { return await post(msg); } finally { globalThis.document = page; }
  };
  const { editLayout, undoLayout } = await load("features/look/editor/store");
  globalThis.document = { querySelectorAll: () => [], querySelector: () => null };
  globalThis.location = new URL("https://www.roblox.com/home");
  return { local, editLayout, undoLayout };
}

test("reset and undo update the sidebar and Plus as one change, refusing a stale undo", async () => {
  const { local, editLayout, undoLayout } = await editing();
  const reset = () => editLayout(() => ({ sidebar: model.emptyList() }), false);
  const done = await reset();
  assert.equal(local[settings][flag], false);
  assert.deepEqual(local[key].sidebar, model.emptyList());
  assert.ok(await undoLayout(done));
  assert.equal(local[settings][flag], true);
  assert.deepEqual(local[key].sidebar.order, legacy().sidebar.order);
  const again = await reset();
  local[settings][flag] = true;
  assert.equal(await undoLayout(again), false);
  assert.deepEqual(local[key].sidebar, model.emptyList());
});

test("Reset all commits Home order with Plus and the layout, including Undo", async () => {
  const { local, editLayout, undoLayout } = await editing(), writes = [];
  chrome.storage.onChanged.addListener((change, area) => { if (area === "local" && key in change) writes.push(Object.keys(change).sort()); });
  const reset = () => editLayout(() => model.normalizeLayout(null), false, false);
  const done = await reset();
  assert.deepEqual(local[settings], { [flag]: false, "home.order": false });
  assert.deepEqual(writes, [[key, settings]]);
  assert.ok(await undoLayout(done));
  assert.deepEqual(local[settings], { [flag]: true, "home.order": true }, "unset order defaults to enabled");
  const next = await reset();
  local[settings]["home.order"] = true;
  assert.equal(await undoLayout(next), false, "another tab changed order");
  assert.deepEqual(local[key], model.normalizeLayout(null));
  assert.equal(local[settings][flag], false);
});

test("a lost reset race or failed save cannot partially change settings or layout", async () => {
  const { local, editLayout } = await editing(), post = chrome.runtime.sendMessage;
  const reset = () => editLayout(() => model.normalizeLayout(null), false, false);
  chrome.runtime.sendMessage = (msg) => { local[settings]["home.order"] = false; return post(msg); };
  await assert.rejects(reset(), /changed in another tab/);
  assert.deepEqual(local[key], legacy());
  assert.deepEqual(local[settings], { [flag]: true, "home.order": false });
  chrome.runtime.sendMessage = (msg) => { local[key].home.order = ["sort:continue"]; return post(msg); };
  local[settings]["home.order"] = true;
  await assert.rejects(reset(), /changed in another tab/);
  assert.deepEqual(local[key].home.order, ["sort:continue"]);
  assert.equal(local[settings]["home.order"], true);
  chrome.runtime.sendMessage = post;
  chrome.storage.local.set = async () => { throw new Error("storage unavailable"); };
  await assert.rejects(reset(), /storage unavailable/);
  assert.deepEqual(local[settings], { [flag]: true, "home.order": true });
  assert.deepEqual(local[key].home.order, ["sort:continue"]);
});

test("Home reset and Undo leave concurrent sidebar and unrelated choices alone", async () => {
  const { local, editLayout, undoLayout } = await editing(), post = chrome.runtime.sendMessage;
  chrome.runtime.sendMessage = (msg) => {
    local[settings][flag] = false;
    local[settings]["bar.sidebarTiny"] = true;
    return post(msg);
  };
  const done = await editLayout(() => ({ home: model.emptyList() }), undefined, false);
  assert.deepEqual(local[settings], { [flag]: false, "bar.sidebarTiny": true, "home.order": false });
  assert.ok(await undoLayout(done));
  assert.deepEqual(local[settings], { [flag]: false, "bar.sidebarTiny": true, "home.order": true });
  assert.deepEqual(local[key], legacy());
});
