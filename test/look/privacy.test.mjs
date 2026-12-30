import assert from "node:assert/strict";
import test from "node:test";
import { fakeChrome, fakePage, load } from "../kit.mjs";

const custom = (friends) => ({ "roxtra.settings": { "streamer.preset": "custom", "streamer.p.friends": friends } });

test("a stationary pointer or keyboard focus cannot keep a private hint across a Custom change", async () => {
  const p = fakePage(), c = fakeChrome({ local: custom(false) });
  const m = await load("", { code: `export { settingsReady } from "./core"; export { tip } from "./ui/guard"; export { tooltip } from "./ui/tooltip";`, stub: {
    "ui/float": `export const show = el => document.body.append(el), hide = el => el.remove(), place = () => {}, float = () => {};`,
    "ui/index": `export { later } from "./ui/guard"; export const around = () => [], focused = () => null, uid = () => "hint", use = () => {};
      export const attr = (e,k,v) => v === null ? e.removeAttribute(k) : e.setAttribute(k,v);
      export const h = (_,opts,text) => { const el = document.createElement("div"); el.setAttribute("id",opts.id); el.textContent = text; return el; };`,
  } });
  await m.settingsReady();
  const b = p.el("button"); p.body.append(b);
  b.matches = () => true; b.closest = () => null;
  m.tooltip(b, "Family (1)"); b.dispatchEvent(new Event("focus"));
  assert.equal(b.getAttribute("aria-describedby"), "hint");
  await c.storage.local.set(custom(true));
  assert.equal(b.getAttribute("aria-describedby"), null);
  assert.equal(p.body.textContent, "");
});

test("before the float code loads a private title also expires on a Custom change", async () => {
  const p = fakePage(), c = fakeChrome({ local: custom(false) });
  const m = await load("", { code: `export { settingsReady } from "./core"; export { tip } from "./ui/guard";` });
  await m.settingsReady();
  const b = m.tip(p.el("button"), "friends", "Family (1)");
  p.body.append(b); b.onpointerenter(new Event("pointerenter"));
  assert.equal(b.title, "Family (1)");
  await c.storage.local.set(custom(true));
  assert.equal(b.title, "");
  await c.storage.local.set(custom(false));
  b.onfocus(new Event("focus")); assert.equal(b.title, "Family (1)");
  b.title = "Open list"; await c.storage.local.set(custom(true));
  assert.equal(b.title, "Open list", "leave another owner's replacement title alone");
});
