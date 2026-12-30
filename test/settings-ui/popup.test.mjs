// The real popup, settings watcher and switch, with a made-up tab and no layout or network.
import assert from "node:assert/strict";
import { test } from "node:test";
import { event, fakeChrome, fakePage, fakeRoblox, later, load, startWorker } from "../kit.mjs";
import { pageTables, scan, settingsTables } from "../../build/tables.mjs";

const { features } = await scan(await settingsTables(), await pageTables());
const { build, popupRows } = await load("features/settings-ui/words.ts");
const { settings } = build(), popup = popupRows(settings, features);
const { switchesFor } = await load("features/settings-ui/popup/match.ts");
const site = "https://www.roblox.com", creator = "https://create.roblox.com";
const on = (path) => switchesFor(path.startsWith("/") ? site + path : path, popup).map((s) => s.id).sort();

test("page aliases, locale prefixes, subpages and unrelated hosts", () => {
  assert.deepEqual(on("/games/1818/home"), on("/de/games/1818/x"));
  assert.ok(on("/pt-br/home").includes("home.order") && !on("/games/1818/home").includes("home.order"));
  assert.ok(on("/users/42/profile").includes("profile.wearing"));
  assert.ok(on("/users/42/friends").includes("friends.tools"));
  assert.ok(on("/users/friends").includes("hide.ignoreAll") && !on("/users/42/friends").includes("hide.ignoreAll"));
  assert.ok(on("/my/avatar").includes("avatar.wrap"));
  assert.deepEqual(on("/groups/configure?id=1"), ["groups.configTools"]);
  assert.deepEqual(on("/my/communities"), on("/communities"));
  assert.ok(on("/communities").includes("groups.folders") && !on("/communities").includes("groups.layout"));
  assert.ok(on("/groups/42/home").includes("groups.layout"));
  assert.ok(on("/users/42/favorites").includes("inventory.panel"));
  assert.ok(!on("/users/42/favorites").includes("inventory.bulkBadges"));
  assert.ok(on("/users/42/inventory#!/badges").includes("inventory.bulkBadges"));
  assert.deepEqual(on("/discover"), on("/charts"));
  assert.ok(on("/charts").includes("discover.chartTools"));
  for (const url of ["", "junk", "chrome://settings", "https://www.roblox.com.evil.example/games/1", "http://www.roblox.com/games/1", "/gamesx", "/catalog/12x", "/bundles/"]) assert.deepEqual(on(url), [], url);
  const by = new Map(settings.map((o) => [o.id, o]));
  for (const o of popup) assert.ok(by.get(o.id).type === "toggle" && !by.get(o.id).parent, o.id);
});

test("the Marketplace grid, an item and a bundle offer different switches", () => {
  const grid = on("/catalog"), item = on("/de/catalog/123/x"), bundle = on("/pt-br/bundles/123/home");
  assert.ok(bundle.includes("item3d.enabled"));
  for (const page of [item, bundle]) {
    assert.ok(page.includes("items.extras") && page.includes("items.previousPrice"));
    assert.ok(!page.includes("catalog.quickBuy") && !page.includes("catalog.ownedMarker"));
  }
  assert.ok(item.includes("item.insights") && !bundle.includes("item.insights"));
  assert.ok(grid.includes("catalog.quickBuy") && !grid.includes("item3d.enabled"));
  assert.ok(!grid.includes("items.extras"), "only the Recently viewed child runs here");
  assert.ok(!on("/games/42").includes("avatar.tools"), "only the per-game outfit child runs here");
  assert.deepEqual(grid, on("/fr/catalog/?q=123"));
  for (const s of settings.filter((o) => o.page && !o.parent && o.type === "toggle"))
    assert.ok(popup.some((o) => o.id === s.id && o.pages.length), s.id);
});

test("Creator Store and dashboard shortcuts follow actual asset paths", () => {
  assert.deepEqual(on(creator + "/fr/store/asset/42/name"), ["item.assetTools", "item.offSalePage", "item.storeFavorite"]);
  assert.deepEqual(on(creator + "/dashboard/creations/marketplace/42"), ["item.assetTools"]);
  assert.deepEqual(on(creator + "/dashboard/creations/experiences/12/places/42/version-history"), ["item.assetTools"]);
  assert.deepEqual(on(creator + "/store/asset/42x"), []);
  assert.deepEqual(on(creator + "/home"), []);
});

test("the toolbar tracks the open tab and effective privacy through changes and shortcut restores", async () => {
  const { body } = fakePage(), { tabs, storage } = fakeChrome();
  const proto = HTMLElement.prototype;
  Object.defineProperty(proto, "id", { ...Object.getOwnPropertyDescriptor(proto, "id"), set(v) { this.setAttribute("id", v); } });
  proto.replaceChildren = function (...kids) { this.textContent = ""; this.append(...kids); };
  Object.defineProperty(proto, "dataset", { get() { return this.data ??= {}; } });
  tabs.query = async () => [{ id: 7, url: site + "/catalog" }];
  tabs.onUpdated = event();
  fakeRoblox(() => ({ json: popup }));
  await startWorker();
  const { PARTS, toggleStreamer } = await load(null, {
    code: `import "./features/settings-ui/pages/popup"; export { PARTS } from "./features/look/streamer/parts"; export { toggleStreamer } from "./features/look/streamer/toggle";`,
    stub: {
      "ui": `import { h } from "./core/dom"; export { h }; export const attr = (el,k,v) => v == null ? el.removeAttribute(k) : el.setAttribute(k,v), real = () => true, use = () => {}, icon = () => null, enter = () => {}, mount = box => ({ box, signal: new AbortController().signal }), button = o => ({ el: h("button", null, o.label) });`,
      "ui/index": 'export * from "./ui";',
      "ui/own-page": "export const ownPage = () => {};",
      "ui/forms.shared": 'export { toggle } from "./ui/check";',
      "ui/flow.shared": 'export const disclosure = () => {}, emptyState = o => o.title;',
      "features/settings-ui/logo": "export const logo = () => null;",
      "features/settings-ui/popup/remote": "export const remote = () => {};",
      "features/look/public": 'export * from "./features/look/streamer/parts";',
      "features/catalog-buying/public": "export const keyNames = () => [];",
      "features/mcp/public": "export const mcpSupported = () => false;",
    },
  });
  await later();
  const streamer = body.querySelector("#streamer"), checked = () => streamer.getAttribute("aria-checked");
  const put = (settings) => storage.local.set({ "roxtra.settings": settings });
  const empty = { "streamer.preset": "custom", ...Object.fromEntries(PARTS.map((p) => ["streamer.p." + p, false])) };
  assert.equal(checked(), "false");
  await put(empty);
  assert.equal(checked(), "false", "Custom without masks");
  assert.match(body.textContent, /Nothing hidden/);
  assert.equal(body.querySelector("a")?.getAttribute("href"), "options.html#privacy/streamer-mode");
  await put({ ...empty, "streamer.p.chat": true });
  assert.equal(checked(), "true");
  assert.match(body.textContent, /chat/i);
  assert.doesNotMatch(body.textContent, /balance/i);
  await toggleStreamer();
  assert.equal(checked(), "false");
  streamer.dispatchEvent(new Event("click"));
  assert.ok(!streamer.disabled, "a switch disabled while it saves loses the keyboard focus");
  streamer.dispatchEvent(new Event("click")); await later();
  assert.equal(checked(), "true", "a second press while it saves does nothing");
  assert.ok(body.querySelector("#save-error").hidden);
  assert.doesNotMatch(body.textContent, /balance/i);
  await put({ ...empty, "streamer.last": "custom", "streamer.preset": "off" });
  streamer.dispatchEvent(new Event("click"));
  assert.equal(checked(), "false", "no optimistic tick before the saved preset is read");
  await later();
  assert.equal(checked(), "false", "restored empty Custom from popup");
  await toggleStreamer(); await toggleStreamer();
  assert.equal(checked(), "false", "restored empty Custom from shortcut");
  await toggleStreamer();
  streamer.dispatchEvent(new Event("click"));
  await put({ "streamer.preset": "recording" });
  await later();
  assert.equal(storage.local.data["roxtra.settings"]["streamer.preset"], "recording", "a newer choice wins during restore");
  assert.match(body.textContent, /Recording.*balance.*chat.*amounts/);
  await put({ "streamer.preset": "streaming" });
  assert.equal(checked(), "true");
  assert.match(body.textContent, /Streaming.*All 10 masks on/);
  const ids = () => body.querySelectorAll("#here button").map((b) => b.dataset.id).sort();
  assert.deepEqual(ids(), on("/catalog"));
  tabs.onUpdated.fire(8, { url: site + "/home" });
  assert.deepEqual(ids(), on("/catalog"));
  tabs.onUpdated.fire(7, { url: site + "/bundles/42" });
  assert.deepEqual(ids(), on("/bundles/42"));
  tabs.onUpdated.fire(7, { url: creator + "/home" });
  assert.match(body.textContent, /Creator Hub pages are not masked/);
  assert.match(body.textContent, /No quick switches/);
  assert.ok(body.querySelector("#all"));
  tabs.onUpdated.fire(7, { url: site + "/home" });
  tabs.onUpdated.fire(7, { status: "loading" }, { id: 7 });
  assert.deepEqual(ids(), [], "a restricted tab URL clears the old switches");
  assert.match(body.textContent, /No Roblox page open/);
});
