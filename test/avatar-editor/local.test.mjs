import assert from "node:assert/strict";
import test from "node:test";
import { fakeChrome } from "../kit.mjs";
import { loadPage } from "./frame.mjs";

fakeChrome();
const m = await loadPage(`export { mayKeep, addsOnlyAvatars } from "./features/avatar/editor/local"; export { keepLocal } from "./features/avatar/editor/messages"; export { mayAsk } from "./core/messages";`);
const J = { name: "A", id: 1, date: 1, buffer: "AAAA", bg: 0 }, seen = "a".repeat(64), OWN = "rxav.recovery-outfit@10";
const taken = (next, keys = Object.keys(next), over = {}) => { const s = m.keepLocal.input({ keys, seen, next, ...over }); return !!s && m.mayKeep(s); };

test("the recovery copy, the kept avatars and the timed outfits can be written and removed", () => {
  assert.ok(taken({ [OWN]: J, "rxav.recovery-base@10": J })); assert.ok(taken({ [OWN]: null, "rxav.recovery-base@10": null }));
  assert.ok(taken({ [OWN]: JSON.stringify(J), "rxav.recovery-outfit": null })); assert.ok(taken({ localOutfits: [J] }));
  assert.ok(taken({ "roxtra.outfitRotator@10": { outfitIds: [1] }, "roxtra.outfitRotator": null, "rx.us.mig.of": { to: 10, at: 1 } })); assert.ok(taken({ "roxtra.gameOutfits@10": null }));
});
test("no other key, not even to read along", () => {
  for (const k of ["roxtra.settings", "rx.accounts", "roxtra.profile.notes@10", "rx.pt.m.2027-01@10", "rx.us.mig.fr", "localOutfits2", "rxav.recovery-outfit@x", "__proto__"]) { assert.ok(!taken({ [OWN]: J, [k]: null }, [OWN, k]), k); assert.ok(!taken({ [OWN]: J }, [OWN, k]), k); }
});
test("a wrong value is refused", () => {
  for (const [k, v] of [[OWN, {}], [OWN, "text"], [OWN, 5], [OWN, { ...J, buffer: "a".repeat(1 << 20) }], ["localOutfits", null], ["localOutfits", { 0: J }], ["rxav.recovery-outfit", J], ["roxtra.outfitRotator", { enabled: true }], ["roxtra.outfitRotator@10", "x"], ["rx.us.mig.of", { at: "x".repeat(200) }], ["rx.us.mig.of", null]]) assert.ok(!taken({ [k]: v }), `${k} ${JSON.stringify(v)?.slice(0, 40)}`);
});
test("a wrong shape is refused", () => {
  assert.ok(!taken({ [OWN]: J }, [])); assert.ok(!taken({ [OWN]: J }, ["localOutfits"])); assert.ok(!taken({ [OWN]: J }, Array(9).fill(OWN))); assert.ok(!taken({ [OWN]: J }, [OWN], { seen: "" })); assert.ok(!taken({ [OWN]: J }, [OWN], { seen: 5 })); assert.ok(!taken([], [OWN]));
  for (const v of [null, undefined, "x", []]) assert.equal(m.keepLocal.input(v), null);
});
test("the list takes nothing new that is no avatar, and loses nothing it can't read", () => {
  const odd = { from: "a newer version" };
  assert.ok(m.addsOnlyAvatars({ localOutfits: [J, odd] }, [odd])); assert.ok(!m.addsOnlyAvatars({ localOutfits: [J, odd] }, [J])); assert.ok(!m.addsOnlyAvatars({ localOutfits: [odd] }, undefined)); assert.ok(m.addsOnlyAvatars({ [OWN]: J }, null));
});
test("only our own page inside another page may send it", () => {
  const { id } = chrome.runtime, ours = chrome.runtime.getURL("avatar/page/index.html"), ask = (s) => m.mayAsk(m.keepLocal.from, { id, tab: { id: 1 }, frameId: 3, url: ours, ...s });
  assert.ok(ask({})); assert.ok(!ask({ url: "https://www.roblox.com/my/avatar", frameId: 0 })); assert.ok(!ask({ url: "https://www.roblox.com/my/avatar" })); assert.ok(!ask({ url: "https://evil.example/" })); assert.ok(!ask({ id: "another" }));
});
