// The rules for a file (settingsimport.test of 0.8.0) are the core's now: test/core/settings-write.test.mjs. Here: what the page does with
// its answer. Breaks if: a refused setting or friend data that did not fit is not named, CSS from a file is applied without a press, a file
// switches an account action on, or a failed save is reported as done.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeChrome, fakePage, load, startWorker } from "../kit.mjs";
const { SETTINGS } = await load("core/settings/registry.ts"), { importFile } = await load("features/settings-ui/view/manage.ts"), F = await load("features/settings-ui/friends.ts");
const DEFAULTS = Object.fromEntries(SETTINGS.map((o) => [o.id, o.default])), by = new Map(SETTINGS.map((o) => [o.id, o]));

function page(o = {}) {
  const saved = [];
  return { saved, env: { opts: SETTINGS, values: () => ({ ...DEFAULTS, ...o.cur }), title: (id) => by.get(id).label, commit: async (patch, expected) => { saved.push({ patch, expected }); return o.ok ?? true; },
    friends: { merge: async () => ({ accounts: 0, left: [] }) }, ...o } };
}
const text = (r) => r.lines.flat().join("\n");

test("an import never switches a risk on or disables an existing opt-in by replaying true", async () => {
  const file = { "playtime.track": true, "accounts.enabled": true, "servers.region": false };
  const { env, saved } = page({ cur: { "playtime.track": true } });
  const r = await importFile(JSON.stringify(file), env);
  assert.deepEqual(saved, []);
  assert.doesNotMatch(text(r), /can't enable/);
  await importFile('{"playtime.track":false}', env);
  assert.deepEqual(saved[0].patch, { "playtime.track": false });
});

test("not a settings file: nothing is saved", async () => {
  const { env, saved } = page();
  for (const junk of ["", "{", "5", "null", "[1]", '"x"']) assert.equal(await importFile(junk, env), null, junk);
  assert.equal(saved.length, 0);
});
test("a hostile file: ordinary settings import, everything refused is named, CSS is only handed back", async () => {
  const evil = { "adv.customCss": ".rx-cancel{display:none}", "peek.enabled": false, "games.psConfirm": false, nope: 1 };
  for (const o of SETTINGS) if (o.risk) evil[o.id] = o.type === "toggle" ? true : o.choices.find((c) => c.value !== o.default).value;
  const off = Object.fromEntries(SETTINGS.filter((o) => o.risk && o.type === "toggle").map((o) => [o.id, false]));
  const { env, saved } = page({ cur: off }), r = await importFile(JSON.stringify(evil), env);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].patch["peek.enabled"], false);
  assert.ok(!Object.values(saved[0].patch).includes(true), "nothing risky comes out on");
  assert.ok(!("adv.customCss" in saved[0].patch) && !("games.psConfirm" in saved[0].patch));
  assert.equal(r.css, ".rx-cancel{display:none}");
  assert.match(text(r), /NOT been applied/);
  for (const o of SETTINGS.filter((x) => x.risk)) assert.ok(r.lines.flat().includes(o.label), o.id);
  assert.ok(r.lines.flat().includes(by.get("games.psConfirm").label), "the safety question it tried to switch off is named");
  assert.match(text(r), /1 entry was skipped/);
});
test("a limit is saved only while it is still the limit it was compared with; a failed save says so", async () => {
  const { env, saved } = page({ ok: false }), r = await importFile(JSON.stringify({ "profile.copyOutfitCap": 500 }), env);
  assert.deepEqual(saved[0], { patch: { "profile.copyOutfitCap": 500 }, expected: { "profile.copyOutfitCap": DEFAULTS["profile.copyOutfitCap"] } });
  assert.equal(r.title, "Settings couldn't be imported");
  assert.equal(r.saved, false, "the first line is read out as an alert");
});
test("friend data: merged, what did not fit is named, junk and a failure are said", async () => {
  const file = (friends) => JSON.stringify({ "roxtra.friendData": friends }), good = file({ v: 1, accounts: { 42: { pins: [7] } } });
  let r = await importFile(good, page({ friends: { merge: async () => ({ accounts: 1, left: ["3 titles"] }) } }).env);
  assert.match(text(r), /merged for 1 account\.[^]*left out:\n3 titles/);
  assert.match(text(await importFile(file({ v: 2 }), page().env)), /not valid and was skipped/);
  r = await importFile(good, page({ friends: { merge: async () => { throw new Error("no"); } } }).env);
  assert.match(text(r), /couldn't be saved/);
});
test("friend data goes out and in without touching or reading anything else", async () => {
  const mem = { "roxtra.friends.pins@42": [7, 8], "rx.accounts.vault": "secret", "roxtra.settings": {} }, asked = [];
  globalThis.chrome = { runtime: { id: "x", getURL: (u = "") => "chrome-extension://x/" + u, sendMessage: async () => ({ ok: true }) }, storage: { local: { getKeys: async () => Object.keys(mem), get: async (k) => { asked.push(...k); return Object.fromEntries(k.filter((x) => x in mem).map((x) => [x, mem[x]])); }, set: async (o) => { Object.assign(mem, o); } } } };
  assert.deepEqual((await F.collect()).data.accounts["42"].pins, [7, 8]);
  assert.deepEqual(asked, ["roxtra.friends.pins@42"]);
  const r = await F.merge({ v: 1, accounts: { 42: { pins: [9] }, 43: { pins: [1] }, junk: {} } });
  assert.equal(r.accounts, 2);
  assert.deepEqual([...mem["roxtra.friends.pins@42"]].sort(), [7, 8, 9]);
  assert.deepEqual(mem["roxtra.friends.pins@43"], [1]);
  assert.equal(mem["rx.accounts.vault"], "secret");
});

test("a newer Streamer choice wins during import, including individual Custom parts", async () => {
  const { createSaves } = await load("features/settings-ui/save.ts"), { saveSettings } = await load("core/settings/save.ts");
  for (const [id, initial, newer, requested] of [["streamer.preset", "custom", "streaming", "off"], ["streamer.p.chat", false, true, true]]) {
    const key = "roxtra.settings", local = { [key]: { [id]: initial } };
    fakePage(); fakeChrome({ local }); await startWorker();
    const read = async () => ({ ...DEFAULTS, ...local[key] });
    const saves = createSaves(await read(), { read, show() {}, write: async (patch, expected) => {
      await saveSettings({ [id]: newer });
      await saveSettings(patch, expected);
    } });
    const file = JSON.stringify({ [id]: requested, "peek.enabled": false });
    const r = await importFile(file, page({ values: () => saves.values, commit: saves.commit }).env);
    assert.equal(r.saved, false, id);
    assert.deepEqual(local[key], { [id]: newer });
    const retry = await importFile(file, page({ cur: local[key], commit: async (p, expected) => { await saveSettings(p, expected); return true; } }).env);
    assert.equal(retry.saved, true);
    assert.equal(local[key][id], requested);
  }
});

test("a partial mask import cannot expose chat after another tab switches from Off to Custom", async () => {
  const { createSaves } = await load("features/settings-ui/save.ts"), { settingsStore } = await load("features/settings-ui/store.ts");
  const { hides } = await load("core/privacy.ts"), { snapshot } = await load("core/settings/store.ts");
  const key = "roxtra.settings", local = { [key]: {} }, file = '{"streamer.p.chat":false}';
  fakePage(); fakeChrome({ local }); await startWorker();
  const store = settingsStore(Object.keys(DEFAULTS));
  const saves = createSaves(await store.read(), { ...store, show() {}, write: async (patch, expected) => {
    await store.write({ "streamer.preset": "custom" });
    assert.equal(hides("chat", snapshot(local[key]).get), true);
    await store.write(patch, expected);
  } });
  const result = await importFile(file, page({ values: () => saves.values, commit: saves.commit }).env);
  assert.equal(hides("chat", snapshot(local[key]).get), true);
  assert.equal(result.saved, false);
  assert.deepEqual(local[key], { "streamer.preset": "custom" });
  await store.reset();
  const retry = createSaves(await store.read(), { ...store, show() {} });
  assert.equal((await importFile(file, page({ values: () => retry.values, commit: retry.commit }).env)).saved, true);
  assert.deepEqual(local[key], { "streamer.p.chat": false }, "neither the default preset nor unrelated masks are stored");
});

test("backup reports the 51st account, converts legacy pins and leaves notes out", async () => {
  fakePage("chrome-extension://roxtra-test/options/options.html");
  const local = Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`roxtra.friends.pins@${i + 1}`, ["7", 8]]));
  local["roxtra.friends.pins@2"] = ["9"];
  local["roxtra.profile.notes@2"] = { 9: "private" };
  fakeChrome({ local });
  const { data, omitted } = await F.collect();
  assert.equal(omitted, 1);
  assert.equal(Object.keys(data.accounts).length, 50);
  assert.deepEqual(data.accounts[1].pins, [7, 8]);
  assert.deepEqual(data.accounts[2].pins, [9]);
  assert.ok(!JSON.stringify(data).includes("private"));
  const restored = fakeChrome().storage.local.data;
  assert.equal((await F.merge(JSON.parse(JSON.stringify(data)))).accounts, 50);
  assert.deepEqual(restored["roxtra.friends.pins@1"], [7, 8]);
  assert.deepEqual(restored["roxtra.friends.pins@2"], [9]);
});

test("partial export waits for confirmation, cancel downloads nothing", async () => {
  fakePage(); fakeChrome();
  const { mountManage } = await load("features/settings-ui/view/manage.ts", { stub: {
    "core/format": "export const many = (n, s) => n + ' ' + s, download = (name, text) => { chrome.file = JSON.parse(text); };",
  } });
  let save, approve = false;
  const data = { v: 1, accounts: { 1: { pins: [7] } } };
  const kit = {
    h: (tag) => document.createElement(tag), disclosure: () => ({}),
    button: (o) => { if (o.label === "Export") save = o.onPress; return { el: {}, set() {} }; },
    confirm: async ({ body }) => { assert.match(body, /1 more account/); return approve; },
  };
  mountManage(kit, { box: { hidden: true, replaceChildren() {} }, plain: (c) => c, values: () => ({ "streamer.last": "custom" }), friends: { collect: async () => ({ data, omitted: 1 }) } });
  await save();
  assert.equal(chrome.file, undefined);
  approve = true;
  await save();
  assert.deepEqual(chrome.file, { "roxtra.friendData": data });
});

test("a filtered settings page only sends expectations for its own changes", async () => {
  const { env, saved } = page({ opts: [by.get("peek.enabled")] });
  await importFile('{"peek.enabled":false,"streamer.preset":"streaming","streamer.p.chat":false}', env);
  assert.deepEqual(saved, [{ patch: { "peek.enabled": false }, expected: { "peek.enabled": true } }]);
  const masks = page({ opts: [by.get("streamer.p.chat")] });
  await importFile('{"streamer.preset":"streaming","streamer.p.chat":false}', masks.env);
  assert.deepEqual(masks.saved, [{ patch: { "streamer.p.chat": false }, expected: { "streamer.p.chat": true, "streamer.preset": "off" } }]);
});

test("Roblox imports up to 50 accounts in independent swaps and reports a failed batch", async () => {
  const accounts = Object.fromEntries(Array.from({ length: 51 }, (_, i) => [i + 1, { pins: [7, "8"] }]));
  const local = { "roxtra.friends.pins@33": [2] };
  fakePage(); const chrome = fakeChrome({ local }); const worker = await startWorker();
  const sizes = [];
  chrome.runtime.sendMessage = async (msg) => {
    sizes.push(msg.data.keys.length);
    if (sizes.length === 2) throw new Error("write refused");
    return worker.post(msg);
  };
  const file = { v: 1, accounts };
  const { lines } = await importFile(JSON.stringify({ "roxtra.friendData": file }), page({ friends: F }).env);
  assert.match(lines[1], /merged for 32 accounts\./);
  assert.deepEqual(lines.slice(2), ["These did not fit and were left out:", ["1 account"], "Couldn't save the friend data of 18 accounts. Try importing the file again."], "a failed save is not listed as something that did not fit");
  assert.deepEqual(local["roxtra.friends.pins@33"], [2]);
  assert.equal((await F.merge(file)).accounts, 18);
  assert.deepEqual(local["roxtra.friends.pins@33"], [2, 7]);
  assert.deepEqual(local["roxtra.friends.pins@50"], [7]);
  assert.equal(local["roxtra.friends.pins@51"], undefined);
  assert.deepEqual(sizes, [64, 36, 36]);
});
