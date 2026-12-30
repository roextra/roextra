import assert from "node:assert/strict";
import test from "node:test";
import { fakeChrome, load } from "../kit.mjs";

const { rolimons, rolimonsRows, rolimonsPlayer, forget, worker } = await load("", { code: `
  export { worker } from "./features/trades-money/worker";
  export { rolimons } from "./features/mcp/groups/economy/read";
  export * from "./features/trades-money/rolimons/serve";
` });
worker.top();
const table = { success: true, items: { 1: ["Cap", "", 100, 200, 200, 2, 2, -1, -1, -1], 2: ["Hat", "", 90, -1, 90, 2, 2, -1, -1, -1] } };
const ok = () => Response.json(table, { headers: { etag: "abc" } });
const blocked = (seconds) => new Response(null, { status: 429, headers: { "retry-after": String(seconds) } });
const minute = 60000;

test("MCP asks once, then both callers read the same saved prices and ETag after sleep", async (t) => {
  fakeChrome(); forget();
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const calls = [], fetch = async (_, init) => { calls.push(init); return calls.length === 1 ? ok() : new Response(null, { status: 304 }); };
  globalThis.fetch = fetch;
  const { prices, from } = await rolimons([1, 2, 3]), at = new Date(now).toISOString();
  assert.deepEqual(from, { source: "Rolimons", fetchedAt: at, stale: false });
  assert.deepEqual([...prices], [[1, { name: "Cap", rap: 100, value: 200 }], [2, { name: "Hat", rap: 90, value: null }]]);
  assert.equal(calls[0].credentials, "omit");
  forget();
  assert.deepEqual((await rolimonsRows([1], { fetch })).rows, { 1: table.items[1] });
  assert.deepEqual((await rolimons([1, 2])).prices, prices);
  assert.equal(calls.length, 1);
  now += 11 * minute;
  assert.deepEqual((await rolimons([1, 2])).prices, prices);
  assert.equal(calls[1].headers["If-None-Match"], "abc");
  assert.equal(calls.length, 2);
  now += 11 * minute;
  globalThis.fetch = async () => Response.json({ success: true, items: { 1: { price: 7 } } });
  assert.deepEqual(await rolimons([1, 2]), { prices, from: { source: "Rolimons", fetchedAt: new Date(now - 11 * minute).toISOString(), stale: true } }, "a malformed refresh leaves the old prices intact, and says that they are old");
  forget();
  assert.equal((await rolimonsRows([1], { fetch })).stale, true);
  assert.equal(calls.length, 2);
});

test("a slow cache read cannot overwrite newer prices from the other caller", async (t) => {
  fakeChrome(); forget();
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const cache = await caches.open("rolimons"), started = Promise.withResolvers(), reply = Promise.withResolvers();
  let reads = 0, calls = 0;
  caches.open = async () => ({ ...cache, match: () => {
    if (++reads > 1) return undefined;
    started.resolve(); return reply.promise;
  } });
  const fetch = async () => { calls++; return ok(); };
  const seen = rolimonsRows([1], { fetch, wait: true });
  await started.promise; now += 100;
  globalThis.fetch = fetch;
  const mcp = await rolimons([1]);
  reply.resolve(Response.json({ 1: ["Cap", "", 80, 99, 99, 2, 2, -1, -1, -1] }));
  assert.equal(mcp.prices.get(1).value, 200);
  assert.equal((await seen).rows[1][3], 200);
  assert.equal(calls, 1);
});

test("cold MCP refusal stops the page and profiles even after a restart", async () => {
  fakeChrome(); forget();
  let calls = 0;
  const fetch = async () => { calls++; return blocked(1); };
  globalThis.fetch = fetch;
  assert.equal((await rolimons([1])).prices.size, 0);
  forget();
  await rolimonsPlayer(5, { fetch });
  await rolimonsRows([1], { fetch });
  assert.equal(calls, 1);
});

for (const playerFirst of [true, false]) for (const [tableWait, playerWait] of [[0, 3000], [60, 3000], [3000, 60]]) {
  test(`profile pause ${playerWait}s ${playerFirst ? "before" : "after"} table pause ${tableWait}s keeps the later deadline and table metadata`, async () => {
    const data = fakeChrome().storage.local.data; forget();
    const now = Date.now(), tableReply = Promise.withResolvers(), playerReply = Promise.withResolvers();
    const started = Promise.withResolvers();
    let calls = 0;
    const fetch = (url) => {
      if (++calls === 2) started.resolve();
      return url.includes("/players/") ? playerReply.promise : tableReply.promise;
    };
    const rows = rolimonsRows([1], { now, fetch }), player = rolimonsPlayer(2, { now, fetch });
    await started.promise;
    const page = () => { tableReply.resolve(tableWait ? blocked(tableWait) : ok()); return rows; };
    const profile = () => { playerReply.resolve(blocked(playerWait)); return player; };
    if (playerFirst) { await profile(); await page(); } else { await page(); await profile(); }
    forget();
    const meta = data["rx.rol.meta"];
    assert.equal(meta.backoffUntil, now + 3000000);
    assert.equal(meta.failed, !!tableWait);
    assert.equal(meta.etag, tableWait ? null : "abc");
    await rolimonsPlayer(3, { now: now + 40 * minute, fetch });
    await rolimonsRows([1], { now: now + 40 * minute, fetch, wait: true });
    assert.equal(calls, 2);
  });
}

test("an excessive profile retry is bounded and a clock rollback does not freeze profiles", async () => {
  const data = fakeChrome().storage.local.data; forget();
  const now = Date.now();
  let calls = 0;
  const fetch = async () => { calls++; return blocked(1e7); };
  await rolimonsPlayer(1, { now, fetch });
  assert.equal(data["rx.rol.meta"].backoffUntil, now + 360 * minute);
  await rolimonsPlayer(2, { now: now - 1440 * minute, fetch });
  assert.equal(calls, 2);
});

test("an MCP call that is cut off leaves the shared download to the page waiting on it", async () => {
  fakeChrome(); forget();
  const reply = Promise.withResolvers(), asked = Promise.withResolvers(), call = new AbortController();
  globalThis.fetch = () => { asked.resolve(); return reply.promise; };
  // what the call's own fetch does when the login changes; `rolimons` must not use it
  const own = () => { asked.resolve(); return new Promise((_, no) => call.signal.addEventListener("abort", () => no(call.signal.reason))); };
  const mcp = rolimons([1], own); await asked.promise;
  const page = rolimonsRows([1]); call.abort(); reply.resolve(ok());
  assert.deepEqual((await page).rows, { 1: table.items[1] }); await mcp;
});
