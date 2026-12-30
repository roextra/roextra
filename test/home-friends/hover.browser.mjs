// The hover card in the built extension, everything mocked: node build.mjs --test && RX_OUT=dist-test node test/home-friends/hover.browser.mjs
// Breaks if: the card covers Roblox's own card or its Join button, opens for links inside that card, shows the person from before or the first link that was crossed, reads a name as HTML,
// asks for outfits before the press, cannot be reached from a friend in the top one of two rows, or gives up on a slow answer.
import assert from "node:assert/strict";
import { openBrowser } from "../browser.mjs";
import { closeWelcome } from "../discover-chat/world.mjs";
import { friendRoutes, homeRoutes, hoverRoutes, linksPage, profileRoutes, steps, wrong } from "./mocks.mjs";

const b = await openBrowser();
try {
  await closeWelcome(b.ctx); // a tab over ours draws no frames, so nothing would fade in or out
  const log = [], routes = { ...homeRoutes(log), ...friendRoutes(log), ...profileRoutes(log), ...hoverRoutes(log) }, page = await b.page("/home", linksPage(), routes);
  const card = page.locator("#rx-peek:popover-open"), out = async () => { await page.mouse.move(40, 870); await card.waitFor({ state: "hidden" }); };
  const covered = () => page.evaluate(() => { const j = document.querySelector("#join").getBoundingClientRect(), n = document.querySelector("#native").getBoundingClientRect(), c = document.querySelector("#rx-peek").shadowRoot.querySelector(".card").getBoundingClientRect(); return { join: document.elementFromPoint(j.x + j.width / 2, j.y + j.height / 2)?.id, meets: c.left < n.right && c.right > n.left && c.top < n.bottom && c.bottom > n.top, inView: c.left >= 0 && c.top >= 0 && c.right <= innerWidth && c.bottom <= innerHeight, side: c.left >= n.right ? "right" : c.right <= n.left ? "left" : "other" }; });
  const clear = () => page.evaluate(() => document.querySelector("#native")?.remove());
  // after a failure: Roblox's stand-in card gone, ours closed, the pointer on empty ground
  const { step, done } = steps("hover", b, async () => { await clear(); await page.keyboard.press("Escape"); await page.mouse.move(40, 870); await page.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0); }); await page.waitForTimeout(600); });

  await step("a player's card", async () => {
    await page.hover("#a"); await card.getByText("@them").waitFor();
    assert.ok(await card.locator('a[href*="/catalog/501"]').count() === 1 && await card.locator('a[href*="/catalog/502"]').count() === 0, "what they wear, no animations");
    assert.equal(await card.locator('a[href*="/catalog/501"]').getAttribute("aria-label"), "Red <b>Cap</b>");
    assert.equal(log.some((l) => /outfit/i.test(l)), false);
    await out();
  });

  await step("beside Roblox's own card", async () => {
    await page.evaluate(() => window.openRoblox("#a", "friend-tile-dropdown")); await page.hover("#a", { position: { x: 45, y: 10 } }); await card.getByText("@them").waitFor(); await page.waitForTimeout(300);
    assert.deepEqual(await covered(), { join: "join", meets: false, inView: true, side: "right" });
    await page.hover("#join"); await card.waitFor({ state: "hidden" });
    await page.hover("#inner"); await page.waitForTimeout(700); assert.equal(await card.count(), 0, "a link inside Roblox's card opens none of ours");
    await clear(); await out();
    await page.hover("#a", { position: { x: 45, y: 10 } }); await card.getByText("@them").waitFor(); await page.evaluate(() => window.openRoblox("#a", "some-new-name")); await page.waitForTimeout(400);
    assert.deepEqual(await covered(), { join: "join", meets: false, inView: true, side: "right" }, "it came late and has a name we never saw");
    await clear(); await out();
    await page.evaluate(() => window.openRoblox("#edge", "friend-tile-dropdown")); await page.hover("#edge", { position: { x: 45, y: 10 } }); await card.getByText("@them").waitFor(); await page.waitForTimeout(300);
    assert.deepEqual(await covered(), { join: "join", meets: false, inView: true, side: "left" });
    await clear(); await out();
  });

  await step("the link becomes somebody else", async () => {
    await page.hover("#a"); await card.getByText("@them").waitFor(); await page.evaluate(() => { document.querySelector("#a").href = "/users/101/profile"; });
    await card.waitFor({ state: "hidden" }); await out();
    await page.hover("#b"); await card.getByText("@zed").waitFor(); assert.equal(await card.getByText("@them").count(), 0); await out();
  });

  await step("a community, asked once", async () => {
    await page.hover("#c"); await card.getByText("Builders Guild").waitFor();
    const words = (await card.locator(".card").innerText()).replace(/\s+/g, " "); for (const w of ["@owner1", "12.3K members", "1.5M visits", "We <i>build</i>.", "Hello all"]) assert.ok(words.includes(w), `${w} in: ${words}`);
    assert.match(words, /request/i, "who wants in has to ask");
    await out(); await page.hover("#c"); await card.getByText("Builders Guild").waitFor(); assert.equal(log.filter((l) => l === "community").length, 1); await out();
    await page.hover("#d"); await page.waitForTimeout(700); assert.equal(await card.count(), 0, "Configure is no community page");
  });

  await step("the keyboard", async () => {
    await page.focus("#b"); await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab"); await card.getByText("@zed").waitFor();
    await page.keyboard.press("ArrowDown"); assert.equal(await page.evaluate(() => document.activeElement.id), "rx-peek");
    await page.keyboard.press("Escape"); await card.waitFor({ state: "hidden" }); assert.equal(await page.evaluate(() => document.activeElement.id), "b");
    await page.waitForTimeout(800); assert.equal(await card.count(), 0, "Escape means closed: the focus on the link does not open it again");
  });

  await step("the first card of a page: another link was crossed first, and by keyboard", async () => {
    // the first link that is pointed at fetches our code, and the pointer moves on meanwhile
    for (const reach of [async (p) => { await p.hover("#a"); await p.hover("#b"); }, async (p) => { await p.focus("#a"); await p.keyboard.press("Tab"); await p.keyboard.press("Tab"); }]) {
      const p = await b.page("/home", linksPage(), routes), first = p.locator("#rx-peek:popover-open");
      await reach(p); await first.getByText("@zed").waitFor(); assert.equal(await first.getByText("@them").count(), 0); await p.close();
    }
    await page.bringToFront();
  });

  await step("two rows of friends: the pointer gets to the card, and a look that takes 5 s still comes", async () => {
    const tile = (i) => `<div class="friends-carousel-tile" style="flex:none;width:100px;height:130px"><a href="/users/${i ? 101 : 42}/profile" style="display:block;width:90px;height:120px;background:#33353d">Friend</a></div>`;
    const LOOK = "https://avatar.roblox.com/v2/avatar/users/*/avatar", late = async (q) => { await new Promise((r) => setTimeout(r, 5000)); return routes[LOOK](q); };
    const p = await b.page("/home", linksPage().replace(/<a id="a"[\s\S]*/, `<div style="display:flex;flex-wrap:wrap;width:1100px;padding:120px 0 0 60px">${Array.from({ length: 22 }, (_, i) => tile(i)).join("")}</div></body></html>`), { ...routes, [LOOK]: late });
    const mine = p.locator("#rx-peek:popover-open"), view = mine.getByRole("link", { name: "View profile" });
    await p.hover(".friends-carousel-tile a"); await view.waitFor(); await p.waitForTimeout(300);
    const to = await view.boundingBox(); await p.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 25 }); await p.waitForTimeout(500);
    assert.match(await view.getAttribute("href", { timeout: 1000 }), /users\/42\//, "still the card of the friend it started from");
    await mine.locator('a[href*="/catalog/501"]').waitFor(); await p.close(); await page.bringToFront();
  });

  await step("scrolling and the switches", async () => {
    await page.hover("#a"); await card.waitFor(); await page.mouse.wheel(0, 200); await card.waitFor({ state: "hidden" }); await page.evaluate(() => scrollTo(0, 0));
    await b.set({ "peek.groups": false }); await page.waitForTimeout(300); await page.hover("#c"); await page.waitForTimeout(800); assert.equal(await card.count(), 0);
    await b.set({ "peek.enabled": false }); await page.waitForTimeout(500); await page.hover("#a"); await page.waitForTimeout(800);
    assert.deepEqual([await page.locator("#rx-peek").count(), wrong(b)], [0, []]);
  });
  done();
} finally { await b.close(); }
