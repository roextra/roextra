// Friend notifications (discover-chat) on the once-a-minute check (servers), joined the way the real worker will join them.
// Breaks if: the two sides stop fitting, a pin doesn't start the check, friends need a request of their own, or switching off leaves the alarm on.
import assert from "node:assert/strict";
import { test } from "node:test";
import { event, fakeChrome, fakeRoblox, later, startWorker } from "../kit.mjs";

const CODE = `import { rideAlong } from "./features/servers/public"; import { friendRider } from "./features/discover-chat/notify/rider"; import { read } from "./core/worker";
  rideAlong(friendRider(() => (url, body) => read({ signal: AbortSignal.timeout(5000) }, url, { parse: (v) => v, fresh: true, retry: false, ...(body ? { body } : {}) })));
  export { worker } from "./features/servers/worker";`;

const shared = async (ids) => {
  const c = fakeChrome({ local: { "roxtra.settings": { "notify.friends": true } } });
  const w = await startWorker('export { worker } from "./features/servers/worker"; export { rideAlong } from "./features/servers/public";');
  w.api.login.mark = async () => "mock-login";
  w.mod.rideAlong({ keys: [], wants: (get) => get("notify.friends"), ids, handle: async () => {} });
  fakeRoblox((q) => q.url.includes("/users/authenticated") ? { json: { id: 42 } }
    : { json: { userPresences: q.body.userIds.map((id) => ({ userId: id, userPresenceType: 0 })) } });
  const { runTick, ensureAlarm } = globalThis.__rxPlaytime;
  await ensureAlarm();
  return { c, runTick, ensureAlarm, alarm: () => c.alarms.list.has("rx-playtime") };
};

test("an old empty list cannot clear newly enabled tracking", async () => {
  const begun = Promise.withResolvers(), reply = Promise.withResolvers();
  const { c, runTick, ensureAlarm, alarm } = await shared(async () => { begun.resolve(); return reply.promise; });
  const now = Date.now(), tick = runTick({ now }); await begun.promise;
  await c.storage.local.set({ "roxtra.settings": { "playtime.track": true } }); await ensureAlarm();
  reply.resolve([]); await tick;
  assert.equal(alarm(), true);
  assert.equal(await runTick({ now: now + 60_000 }), "idle");
});

test("two failed friend lookups keep the retry, only a confirmed empty list stops it", async () => {
  let failures = 0, ids = [5];
  const { runTick, alarm } = await shared(async () => { if (failures > 0) { failures--; throw new Error("read failed"); } return ids; });
  const now = Date.now();
  assert.equal(await runTick({ now }), "watching");
  failures = 2;
  await runTick({ now: now + 60_000 });
  assert.equal(alarm(), true);
  assert.equal(await runTick({ now: now + 120_000 }), "watching");
  ids = []; assert.equal(await runTick({ now: now + 180_000 }), "off"); assert.equal(alarm(), false);
});

test("a pinned friend starts the check, comes along in one request, and is announced once", async () => {
  const c = fakeChrome(), made = []; let type = 1;
  c.notifications = { onClicked: event(), create: async (id, o) => void made.push(o), clear: async () => {} };
  const asked = fakeRoblox((q) => {
    if (q.url.includes("/users/authenticated")) return { json: { id: 42 } };
    if (q.url.includes("presence.roblox.com")) return { json: { userPresences: q.body.userIds.map((id) => ({ userId: id, userPresenceType: id === 5 ? type : 0, rootPlaceId: 9, placeId: 9, universeId: 90, lastLocation: "Doors" })) } };
    return { json: { data: [{ id: 5, name: "ann", displayName: "Ann" }] } };
  });
  const w = await startWorker(CODE), { runTick } = globalThis.__rxPlaytime, now = Date.now(), alarm = () => c.alarms.list.has("rx-playtime");
  w.api.login.mark = async () => "mock-login";
  await c.storage.local.set({ "roxtra.settings": { "notify.friends": true, "notify.friendsPinned": true, "streamer.preset": "off" }}); await later(30);
  assert.equal(await runTick({ now }), "off", "nobody chosen: nothing to do"); assert.equal(asked.filter((q) => q.url.includes("presence")).length, 0); assert.equal(alarm(), false);
  await w.as((api) => api.updateFor(42, ["roxtra.friends.pins"], () => ({ "roxtra.friends.pins": [5] }))); await later(30);
  assert.equal(alarm(), true, "a new pin starts the check");
  const first = await runTick({ now: now + 60_000 }); type = 2; const second = await runTick({ now: now + 120_000 });
  assert.deepEqual([first, second], ["watching", "watching"]);
  assert.deepEqual(asked.filter((q) => q.url.includes("presence")).map((q) => q.body.userIds), [[5], [5]], "one request a minute, only for the friend");
  assert.equal(made.length, 1); assert.match(made[0].title + made[0].message, /Ann.*Doors/);
  await runTick({ now: now + 180_000 }); assert.equal(made.length, 1, "still in the same game: silent");
  assert.ok(!Object.keys(c.storage.local.data).some((k) => k.startsWith("rx.pt.m.")), "playtime is off: nothing counted");
  await c.storage.local.set({ "roxtra.settings": { "notify.friends": false } }); await globalThis.__rxPlaytime.ensureAlarm(); assert.equal(alarm(), false);
});
