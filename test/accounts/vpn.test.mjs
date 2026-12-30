// A VPN location per account. Every login here is made up, and the VPN is a pretend one that writes down which login the browser had while each connection was on.
// Breaks if: a login is ever in the browser while the other account's connection is on, a switch goes on without the right connection, or a failure leaves another login or connection behind.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { fakeChrome, load } from "../kit.mjs";

const V = await load("", { code: `export * from "./features/accounts/vault/crypto"; export * from "./features/accounts/vault/format";` });
const PASS = "made-up passphrase", login = (t) => "_|SYNTHETIC-NOT-A-LOGIN|_" + t.repeat(30);
const PEOPLE = { Aa01: 101, Bb02: 102, Cc03: 103 }, tagOf = (value) => Object.keys(PEOPLE).find((t) => value === login(t)) ?? null;
const { lock, key } = await V.makeLock(PASS, 2000);
const rec = async (tag, extra = {}) => { const userId = PEOPLE[tag], id = `account0${userId}`; return { id, userId, name: "user" + userId, displayName: "User " + userId, avatar: "", label: "", color: "#888888", added: 1, enc: await V.seal(key, login(tag), id), ...extra }; };
const PAGE = { id: "roxtra-test", url: "chrome-extension://roxtra-test/options/accounts.html", frameId: 0 };
const cookie = (tag) => ({ name: ".ROBLOSECURITY", value: login(tag), domain: ".roblox.com", path: "/", sameSite: "lax" });
const A = "account0101", B = "account0102", C = "account0103";

// steady() waits a second between two requests: not in here
const wait = setTimeout; globalThis.setTimeout = (f, ms, ...a) => wait(f, ms === 1000 ? 0 : ms, ...a);
let jar, W, net, seen, opened, die;
const local = () => chrome.storage.local.data, vpnOf = (id) => local()["rx.accounts"].accounts.find((a) => a.id === id).vpn, who = () => tagOf(jar?.value);
const send = (op, extra = {}) => W.handle({ op, ...extra }, PAGE);
const boot = async () => { W = await load("features/accounts/worker/ops.ts", { worker: true }); await W.start(); };
/** The logins each connection has seen: every moment at which a login was in the browser counts. */
const note = () => { if (jar) (seen[net.on] ??= new Set()).add(who()); };
const sawOnly = (want) => assert.deepEqual(Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, [...v].sort()])), want);
beforeEach(async () => {
  fakeChrome({ local: { "rx.accounts": { v: 1, lock, accounts: [await rec("Aa01"), await rec("Bb02", { vpn: "Canada" }), await rec("Cc03", { vpn: "Japan" })] } }, session: { "rx.accounts.key": key } });
  jar = cookie("Aa01"); net = { locations: ["Canada", "Japan"], on: "", game: false, dead: [], asked: [] }; seen = {}; opened = []; die = () => {};
  globalThis.__rxVpn = async (use) => {
    if (net.gone) throw new Error("not connected");
    if (use !== undefined) { note(); net.asked.push(use); die("vpn"); net.on = use; note(); if (net.dead.includes(use)) throw new Error("no connection"); }
    return { locations: net.locations, on: net.on, game: net.game };
  };
  chrome.cookies = { get: async () => jar, set: async (c) => { jar = { ...cookie("Aa01"), ...c }; note(); die("set"); return jar; }, remove: async () => { jar = null; } };
  chrome.tabs = { query: async () => [{ id: 1 }], reload: async () => {}, create: async (p) => { opened.push([p.url, net.on, who()]); }, update: async () => {} };
  chrome.webNavigation = { getFrame: async () => null };
  globalThis.fetch = async (url) => { if (String(url).includes("thumbnails")) return Response.json({ data: [] }); note(); const id = PEOPLE[who()]; return id ? Response.json({ id, name: "user" + id, displayName: "User " + id }) : new Response("{}", { status: 401 }); };
  await boot(); note();
});

test("each account is only ever seen through its own connection, there and back", async () => {
  for (const [id, tag, on] of [[B, "Bb02", "Canada"], [C, "Cc03", "Japan"], [A, "Aa01", ""], [C, "Cc03", "Japan"]]) {
    const r = await send("switch", { id }); assert.equal(r.ok, true, r.error); assert.equal(who(), tag); assert.equal(net.on, on);
  }
  sawOnly({ "": ["Aa01"], Canada: ["Bb02"], Japan: ["Cc03"] });
  assert.equal("rx.accounts.restore" in local(), false);
  assert.equal((await W.mcp.switchTo({ userId: 102 })).userId, 102); assert.equal(net.on, "Canada", "a chat's switch goes the same way");
  sawOnly({ "": ["Aa01"], Canada: ["Bb02"], Japan: ["Cc03"] });
});
test("a dead location, an open game, a helper that is not there: nothing changes", async () => {
  net.dead = ["Canada"];
  let r = await send("switch", { id: B }); assert.equal(r.code, "vpn"); assert.match(r.error, /Canada/); assert.equal(who(), "Aa01"); assert.equal(net.on, "");
  net.game = true; net.asked = [];
  r = await send("switch", { id: C }); assert.equal(r.code, "vpn"); assert.match(r.error, /Quit Roblox/); assert.deepEqual(net.asked, []);
  net.game = false; net.locations = ["Canada"];
  r = await send("switch", { id: C }); assert.equal(r.code, "vpn"); assert.deepEqual(net.asked, []);
  net.gone = true;
  r = await send("switch", { id: B }); assert.equal(r.code, "vpn"); assert.match(r.error, /helper/);
  assert.equal(who(), "Aa01"); assert.equal("rx.accounts.restore" in local(), false);
  sawOnly({ "": ["Aa01"] });
  net.gone = false; net.locations = ["Canada", "Japan"]; jar = null; net.asked = [];
  r = await send("switch", { id: B }); assert.equal(r.code, "vpn"); assert.equal(jar, null); assert.deepEqual([net.on, net.asked], ["", ["Canada", ""]], "also with nobody signed in");
});
test("a login Roblox refuses: the old account comes back through its own connection", async () => {
  await send("switch", { id: B }); const ask = fetch;
  globalThis.fetch = async (u) => who() === "Cc03" ? new Response("{}", { status: 401 }) : ask(u);
  const r = await send("switch", { id: C }); assert.equal(r.code, "expired"); assert.equal(who(), "Bb02"); assert.equal(net.on, "Canada");
  sawOnly({ "": ["Aa01"], Canada: ["Bb02"], Japan: ["Cc03"] });
});
test("the worker dies in the middle: the next start puts connection and login back, in that order", async () => {
  // with the new login in the browser: repaired without a question
  die = (at) => { if (at === "set" && who() === "Bb02") { chrome.storage.local.remove = async () => { throw new Error("dead"); }; throw new Error("dead"); } };
  const remove = chrome.storage.local.remove; await send("switch", { id: B });
  chrome.storage.local.remove = remove; die = () => {};
  if (who() !== "Bb02") { jar = cookie("Bb02"); net.on = "Canada"; } // as it was at that moment
  await boot(); assert.equal(who(), "Aa01"); assert.equal(net.on, ""); assert.equal("rx.accounts.restore" in local(), false);
});
test("dead between the two: nobody is signed in, and Restore brings the old connection first", async () => {
  await send("switch", { id: B });
  const h = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(login("Cc03")))), (b) => b.toString(16).padStart(2, "0")).join("");
  local()["rx.accounts.restore"] = { had: true, target: h, enc: await V.seal(key, login("Bb02"), "restore:" + h), vpn: "Canada" }; jar = null; net.on = "Japan";
  await boot(); assert.equal(who(), null, "not by itself");
  let q = (await send("state")).recovery; assert.equal(q.canRestore, true);
  net.dead = ["Canada"];
  net.gone = true;
  let r = await send("resolveRecovery", { ticket: q.ticket, action: "restore" }); assert.equal(r.code, "vpn"); assert.equal(who(), null); assert.ok(local()["rx.accounts.restore"], "the way back stays");
  net.gone = false; q = (await send("state")).recovery;
  r = await send("resolveRecovery", { ticket: q.ticket, action: "restore" }); assert.equal(r.ok, true, r.error); assert.equal(who(), "Bb02"); assert.equal(net.on, "Canada");
  sawOnly({ "": ["Aa01"], Canada: ["Bb02"] });
});
test("choosing: another account only saves it, the one signed in moves at once, and a failure saves nothing", async () => {
  let r = await send("chooseVpn", { id: B, vpn: "Japan" }); assert.equal(r.ok, true, r.error); assert.equal(vpnOf(B), "Japan"); assert.equal(net.on, "");
  r = await send("chooseVpn", { id: A, vpn: "Canada" }); assert.equal(r.ok, true, r.error); assert.equal(net.on, "Canada"); assert.equal(who(), "Aa01"); assert.equal(vpnOf(A), "Canada");
  net.dead = ["Japan"];
  r = await send("chooseVpn", { id: A, vpn: "Japan" }); assert.equal(r.code, "vpn"); assert.equal(vpnOf(A), "Canada"); assert.equal(net.on, "Canada"); assert.equal(who(), "Aa01");
  for (const id of [B, C]) await send("chooseVpn", { id, vpn: "" });
  r = await send("chooseVpn", { id: A, vpn: "" }); assert.equal(r.ok, true, r.error); assert.equal(net.on, "", "the last one off takes the connection down"); assert.equal(vpnOf(A), undefined);
  for (const vpn of ["Mars", "../x", 7, undefined]) assert.equal((await send("chooseVpn", { id: A, vpn })).ok, false);
  r = await send("patch", { id: A, label: "x", vpn: "Japan" }); assert.equal(r.ok, true); assert.equal(vpnOf(A), undefined, "only chooseVpn may set it");
});
test("a new account: its first login already goes through its location, and it keeps it", async () => {
  await send("remove", { id: C });
  let r = await send("addAnother", { vpn: "Japan" }); assert.equal(r.ok, true, r.error);
  assert.deepEqual(opened, [["https://www.roblox.com/login", "Japan", null]]);
  jar = cookie("Cc03"); note();
  r = await send("saveCurrent"); assert.equal(r.account.vpn, "Japan");
  sawOnly({ "": ["Aa01"], Japan: ["Cc03"] });
  await send("switch", { id: A }); await send("remove", { id: r.account.id });
  r = await send("preview", { cookie: login("Cc03"), vpn: "Canada" }); assert.equal(r.ok, true, r.error); assert.equal(who(), "Aa01"); assert.equal(net.on, "");
  r = await send("confirmAdd", { ticket: r.ticket }); assert.equal(r.account.vpn, "Canada");
  sawOnly({ "": ["Aa01"], Canada: ["Cc03"], Japan: ["Cc03"] });
});
test("nobody uses a VPN: no helper needed; one that is still on goes off at the next switch", async () => {
  for (const id of [B, C]) await send("chooseVpn", { id, vpn: "" });
  net.gone = true;
  let r = await send("switch", { id: B }); assert.equal(r.ok, true, r.error);
  net.gone = false; net.on = "Japan";
  r = await send("switch", { id: A }); assert.equal(r.ok, true, r.error); assert.equal(net.on, "");
});

// ── found in review ──
test("log in to another: a login that appears meanwhile stays, and a dead location gives the old login and connection back", async () => {
  await send("switch", { id: B });
  const usual = globalThis.__rxVpn; let looks = 0;
  net.dead = ["Japan"];
  let r = await send("addAnother", { vpn: "Japan" }); assert.equal(r.code, "vpn"); assert.equal(who(), "Bb02"); assert.equal(net.on, "Canada"); assert.deepEqual(opened, []);
  net.dead = [];
  globalThis.__rxVpn = async (use) => { const n = await usual(use); if (use === undefined && ++looks) jar = cookie("Aa01"); return n; }; // another tab signs in while Windows is asked
  r = await send("addAnother", { vpn: "Japan" }); assert.equal(r.code, "changed"); assert.equal(who(), "Aa01"); assert.ok(looks);
});
test("log in again to an expired account goes through its own location", async () => {
  const r = await send("addAnother", { id: C }); assert.equal(r.ok, true, r.error);
  assert.deepEqual(opened, [["https://www.roblox.com/login", "Japan", null]]);
});
test("the helper is gone while a location may be on: No VPN and a new account are refused, not guessed", async () => {
  await send("switch", { id: B }); await send("remove", { id: C }); net.gone = true;
  let r = await send("chooseVpn", { id: B, vpn: "" }); assert.equal(r.code, "vpn"); assert.equal(vpnOf(B), "Canada");
  await send("remove", { id: B }); r = await send("switch", { id: A, force: true, from: 102 }); assert.equal(r.code, "vpn", "nobody uses one any more, but Canada is still on"); assert.equal(who(), "Bb02");
  r = await send("saveCurrent"); assert.equal(r.code, "vpn", "it would lose its location");
  net.gone = false; r = await send("saveCurrent"); assert.equal(r.account.vpn, "Canada");
});
test("cut off while the connection of the same account changed, or with nobody signed in: the old connection comes back", async () => {
  const mark = async (tag) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(login(tag)))), (b) => b.toString(16).padStart(2, "0")).join("");
  await send("switch", { id: B }); const h = await mark("Bb02");
  local()["rx.accounts.restore"] = { had: true, target: h, enc: await V.seal(key, login("Bb02"), "restore:" + h), vpn: "Canada" }; net.on = "Japan";
  await boot(); assert.equal(net.on, "Canada"); assert.equal(who(), "Bb02"); assert.equal("rx.accounts.restore" in local(), false);
  jar = null; net.on = "Japan"; local()["rx.accounts.restore"] = { had: false, target: await mark("Cc03"), vpn: "" };
  await boot(); assert.equal(net.on, ""); assert.equal(jar, null); assert.equal("rx.accounts.restore" in local(), false);
});
test("a backup keeps the locations, and No VPN chosen while adding again counts", async () => {
  const { text } = await send("exportAll"); await send("remove", { id: B });
  let r = await send("importAll", { text }); assert.equal(r.added, 1, r.error);
  const bob = local()["rx.accounts"].accounts.find((a) => a.userId === 102); assert.equal(bob.vpn, "Canada");
  r = await send("preview", { cookie: login("Bb02"), vpn: "" }); r = await send("confirmAdd", { ticket: r.ticket }); assert.equal(r.ok, true, r.error); assert.equal(vpnOf(bob.id), undefined);
  r = await send("preview", { cookie: login("Cc03") }); await send("confirmAdd", { ticket: r.ticket }); assert.equal(vpnOf(C), "Japan", "not asked: it stays");
});

// ── found on a real VPN ──
test("the browser's requests fail for some seconds after a change: the login waits for that, and comes back when it never ends", async () => {
  const usual = fetch, change = globalThis.__rxVpn; let bad = 0, early = false;
  globalThis.__rxVpn = async (use) => { const n = await change(use); if (use !== undefined) bad = 3; return n; };
  globalThis.fetch = async (url) => { if (bad-- > 0) { early ||= !!jar; throw new TypeError("Failed to fetch"); } return usual(url); };
  let r = await send("switch", { id: B }); assert.equal(r.ok, true, r.error); assert.equal(who(), "Bb02"); assert.equal(net.on, "Canada"); assert.equal(early, false, "no login before the browser gets through");
  const now = Date.now; let t = 0;
  globalThis.fetch = async (url) => { if (net.on === "Japan") { t += 4000; throw new TypeError("Failed to fetch"); } return usual(url); };
  Date.now = () => now() + t;
  try { r = await send("switch", { id: C }); } finally { Date.now = now; }
  assert.equal(r.code, "vpn"); assert.match(r.error, /Japan/); assert.equal(who(), "Bb02"); assert.equal(net.on, "Canada");
  sawOnly({ "": ["Aa01"], Canada: ["Bb02"] });
});

// ── second review ──
test("another tab signs in while a location fails: that login keeps the connection it was made through", async () => {
  await send("switch", { id: B }); net.asked = [];
  const usual = globalThis.__rxVpn; net.dead = ["Japan"];
  globalThis.__rxVpn = async (use) => { try { return await usual(use); } finally { if (use === "Japan") { jar = cookie("Cc03"); note(); } } };
  const r = await send("addAnother", { vpn: "Japan" }); assert.equal(r.code, "changed"); assert.equal(who(), "Cc03"); assert.deepEqual([net.on, net.asked], ["Japan", ["Japan"]]);
  sawOnly({ "": ["Aa01"], Canada: ["Bb02"], Japan: ["Cc03"] });
});
test("cut off before anything moved, and the helper is not there: the login stays, and it sorts itself out later", async () => {
  await send("switch", { id: B });
  const h = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(login("Bb02")))), (b) => b.toString(16).padStart(2, "0")).join("");
  const cut = { had: true, target: h, enc: await V.seal(key, login("Bb02"), "restore:" + h), vpn: "Canada" };
  local()["rx.accounts.restore"] = cut; net.gone = true;
  await boot(); assert.equal(who(), "Bb02"); assert.deepEqual(local()["rx.accounts.restore"], cut, "kept as it was");
  assert.ok((await send("state")).recovery, "the page can still discard it"); assert.equal(who(), "Bb02");
  net.gone = false; await boot(); assert.equal(who(), "Bb02"); assert.equal(net.on, "Canada"); assert.equal("rx.accounts.restore" in local(), false);
  jar = null; net.on = "Japan"; net.gone = true; local()["rx.accounts.restore"] = { had: false, target: h, vpn: "" };
  await boot(); assert.ok(local()["rx.accounts.restore"], "nobody signed in: Japan is still on, so it is not forgotten"); assert.ok((await send("state")).recovery);
  net.gone = false; await boot(); assert.equal(net.on, ""); assert.equal("rx.accounts.restore" in local(), false);
});
test("Roblox is down during a switch: the old login still comes back, through its own connection", async () => {
  const usual = fetch, now = Date.now; let t = 0, down = false;
  const change = globalThis.__rxVpn; globalThis.__rxVpn = async (use) => { if (use) down = true; return change(use); };
  globalThis.fetch = async (url) => { if (down) { t += 4000; throw new TypeError("Failed to fetch"); } return usual(url); }; Date.now = () => now() + t;
  let r; try { r = await send("switch", { id: B }); } finally { Date.now = now; }
  assert.equal(r.code, "vpn"); assert.equal(who(), "Aa01"); assert.equal(net.on, ""); assert.equal("rx.accounts.restore" in local(), false);
});
test("the account that is signed in, added again with No VPN: its connection goes off too", async () => {
  await send("switch", { id: B });
  let r = await send("preview", { cookie: login("Bb02"), vpn: "" }); r = await send("confirmAdd", { ticket: r.ticket }); assert.equal(r.ok, true, r.error);
  assert.equal(vpnOf(B), undefined); assert.equal(net.on, ""); assert.equal(who(), "Bb02");
});

// ── third review ──
/** The server of the location that is on has died: nothing gets through any more. */
const dies = (at) => { const usual = fetch; net.dead.push(at); globalThis.fetch = async (url) => { if (net.on === at) throw new TypeError("Failed to fetch"); return usual(url); }; };
const cutAt = (use) => { const usual = globalThis.__rxVpn; let hit; const reached = new Promise((ok) => { hit = ok; }); globalThis.__rxVpn = (to) => to === use ? (net.on = use, hit(), new Promise(() => {})) : usual(to); return { reached, back: () => { globalThis.__rxVpn = usual; } }; };
test("the VPN server dies while signed in: switching away, another login and an unsaved login all still have a way out", async () => {
  await send("switch", { id: B }); dies("Canada");
  let r = await send("switch", { id: A }); assert.equal(r.ok, true, r.error); assert.equal(who(), "Aa01"); assert.equal(net.on, "");
  jar = cookie("Bb02"); net.on = "Canada";
  r = await send("addAnother", { vpn: "Japan" }); assert.equal(r.ok, true, r.error); assert.deepEqual([who(), net.on], [null, "Japan"]);
  jar = { ...cookie("Bb02"), value: login("Zz09") }; net.on = "Canada"; // Roblox renewed it, or it was never saved
  r = await send("switch", { id: A }); assert.equal(r.code, "unsaved", r.error); assert.equal(jar.value, login("Zz09"), "nothing is lost without a yes");
  r = await send("switch", { id: A, force: true, from: null }); assert.equal(r.ok, true, r.error); assert.equal(who(), "Aa01"); assert.equal(net.on, "");
});
test("nobody was signed in, cut off with the new login there, and the VPN refuses to go off once: tried again, not given up", async () => {
  const h = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(login("Bb02")))), (b) => b.toString(16).padStart(2, "0")).join("");
  jar = cookie("Bb02"); net.on = "Canada"; local()["rx.accounts.restore"] = { had: false, target: h, vpn: "" };
  const usual = globalThis.__rxVpn; globalThis.__rxVpn = async (use) => { if (use === "") throw new Error("still on"); return usual(use); };
  await boot(); assert.deepEqual([who(), net.on], [null, "Canada"]);
  globalThis.__rxVpn = usual; await boot(); assert.equal(net.on, ""); assert.equal("rx.accounts.restore" in local(), false);
});
test("adding a saved account again with a location that fails: it keeps the one it had", async () => {
  await send("switch", { id: B });
  const p = await send("preview", { cookie: login("Bb02"), vpn: "Japan" }); net.dead = ["Japan"];
  const r = await send("confirmAdd", { ticket: p.ticket }); assert.equal(r.code, "vpn"); assert.equal(vpnOf(B), "Canada"); assert.deepEqual([who(), net.on], ["Bb02", "Canada"]);
});
test("a login the browser refuses to take out: one try by ourselves, then the user is asked", async () => {
  await send("switch", { id: B });
  const h = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(login("Bb02")))), (b) => b.toString(16).padStart(2, "0")).join("");
  local()["rx.accounts.restore"] = { had: true, target: h, enc: await V.seal(key, login("Bb02"), "restore:" + h), vpn: "Canada" }; net.on = "Japan";
  let tries = 0; chrome.cookies.remove = async () => { tries++; };
  await boot(); const first = tries; assert.ok(first); assert.ok((await send("state")).recovery); await send("state"); assert.equal(tries, first);
});
// Breaks when an appeal's switch there or back skips the connection, or leaves the browser on the other account's.
test("an appeal as another account goes through its own connection, and back through the one from before", async () => {
  const as = async (userId) => W.mcp.actAs({ userId }, async () => { note(); return [who(), net.on]; });
  assert.deepEqual(await as(102), { value: ["Bb02", "Canada"], who: { userId: 102, name: "user102", displayName: "User 102" } });
  assert.deepEqual([who(), net.on], ["Aa01", ""]); sawOnly({ "": ["Aa01"], Canada: ["Bb02"] });
  // nobody signed in, the sign-in page open on Japan
  jar = null; net.on = "Japan"; seen = {}; assert.deepEqual((await as(102)).value, ["Bb02", "Canada"]);
  assert.deepEqual([jar, net.on], [null, "Japan"]); sawOnly({ Canada: ["Bb02"] }); assert.equal("rx.accounts.back" in local(), false);
  // as the account that is there, but not on its own connection
  jar = cookie("Bb02"); net.on = ""; assert.deepEqual((await as(102)).value, ["Bb02", "Canada"]);
  // the game is open: refused before anything is touched
  net.game = true; await assert.rejects(as(101), /Quit Roblox/); assert.deepEqual([who(), net.on, "rx.accounts.back" in local()], ["Bb02", "Canada", false]);
});
test("an appeal whose VPN server dies meanwhile still comes back", async () => {
  const ask = fetch; let down = false;
  globalThis.fetch = async (u) => { if (down && net.on === "Canada") throw new TypeError("Failed to fetch"); return ask(u); };
  const r = await W.mcp.actAs({ userId: 102 }, async () => { down = true; });
  assert.equal(r.note, undefined); assert.deepEqual([who(), net.on], ["Aa01", ""]);
});
test("the way back from an appeal is dead: login and connection stay together, it is said, and the next step tries again", async () => {
  await send("switch", { id: C }); seen = {};
  const r = await W.mcp.actAs({ userId: 102 }, async () => { net.dead = ["Japan"]; });
  assert.match(r.note, /Switching back to user103 failed.*Japan/); assert.deepEqual([who(), net.on], ["Bb02", "Canada"]);
  net.dead = []; await send("vpn"); assert.deepEqual([who(), net.on], ["Cc03", "Japan"]); sawOnly({ Canada: ["Bb02"], Japan: ["Cc03"] });
  // the user gives up and logs in to another account: nobody is pulled back to the old one
  await W.mcp.actAs({ userId: 102 }, async () => { net.dead = ["Japan"]; });
  assert.equal((await send("addAnother")).ok, true); net.dead = []; await send("vpn"); assert.equal(jar, null);
});
test("the worker dies at any moment of an appeal: after a restart login and connection are the ones from before", async () => {
  const start = structuredClone(local()), area = chrome.storage.local, { set, remove } = area, { set: put, remove: drop } = chrome.cookies, vpn = globalThis.__rxVpn;
  for (const [tag, on] of [["Aa01", ""], ["Cc03", "Japan"], [null, "Japan"]]) {
    let n = 1;
    for (; n < 120; n++) {
      for (const k of Object.keys(local())) delete local()[k];
      Object.assign(local(), structuredClone(start), on ? { "rx.accounts.vpn": on } : {}); jar = tag && cookie(tag); net.on = on; await boot(); seen = {};
      let step = 0, dead = false; const tick = () => { if (dead || ++step >= n) { dead = true; throw new Error("worker gone"); } };
      area.set = async (o) => { tick(); await set(o); }; area.remove = async (k) => { tick(); await remove(k); };
      chrome.cookies.set = async (c) => { tick(); return put(c); }; chrome.cookies.remove = async (c) => { tick(); return drop(c); };
      globalThis.__rxVpn = async (use) => { tick(); return vpn(use); };
      await W.mcp.actAs({ userId: 102 }, async () => tick()).catch(() => {});
      Object.assign(area, { set, remove }); Object.assign(chrome.cookies, { set: put, remove: drop }); globalThis.__rxVpn = vpn;
      if (!dead) break;
      await boot();
      const s = await send("state"); if (s.recovery) await send("resolveRecovery", { ticket: s.recovery.ticket, action: "restore" });
      await send("vpn"); // after a question the note is cleared by the next step
      assert.deepEqual([who(), net.on, "rx.accounts.back" in local()], [tag, on, false], `${tag} step ${n}`);
      for (const [k, v] of Object.entries(seen)) assert.deepEqual([...v], [{ "": "Aa01", Canada: "Bb02", Japan: "Cc03" }[k]], `${tag} step ${n}: seen on ${k || "no VPN"}`);
    }
    assert.ok(n > 15 && n < 120, `(control) ${tag}: ${n} steps to die in`);
  }
});
test("the browser is killed during Log in to another: the old login can be restored, through its own connection", async () => {
  await send("switch", { id: B }); const cut = cutAt("Japan");
  void send("addAnother", { vpn: "Japan" }); await cut.reached; assert.equal(who(), null); cut.back();
  assert.ok(local()["rx.accounts.restore"]); assert.equal(JSON.stringify(local()).includes(login("Bb02")), false, "sealed");
  // the dead worker's lock dies with it; here it lives on, so this test is the last one
  navigator.locks.request = async (_name, _mode, run) => run(); await boot();
  const q = (await send("state")).recovery; assert.equal(q?.canRestore, true);
  const r = await send("resolveRecovery", { ticket: q.ticket, action: "restore" }); assert.equal(r.ok, true, r.error); assert.deepEqual([who(), net.on], ["Bb02", "Canada"]);
});
