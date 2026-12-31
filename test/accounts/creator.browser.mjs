// "Switch accounts" on create.roblox.com in the built extension, all mocked: node build.mjs --test && node test/accounts/creator.browser.mjs
// Breaks if: Roblox's own switcher opens too, your other accounts are not in the group picker, or are there before setup, for a script's click or readable by the page, the site's rules keep our window empty, a switch doesn't reload the tabs of both sites exactly once, or an address loses its "#".
import assert from "node:assert/strict";
import { ask, openAccounts, PASS, press, solid, until } from "./mocks.mjs";

const b = await openAccounts(), WIN = "#rx-acct-switcher";
try {
  await b.signIn("alice");
  const early = await b.ctx.newPage(); await early.goto("https://create.roblox.com/dashboard/creations"); await early.waitForTimeout(800); await early.bringToFront(); await early.click("#pick"); await early.waitForTimeout(500);
  assert.equal(await early.locator("[data-rx-accounts]").count(), 0, "before setup: nothing of ours in the picker"); await early.close();
  const page = await b.own("accounts.html");
  await page.locator("#ax-pass1").fill(PASS); await page.locator("#ax-pass2").fill(PASS); await press(page.locator("#ax-setlock")); await press(page.locator("#ax-save-cur")); await page.locator('[data-user="101"]').waitFor();
  await b.signIn("bob"); await press(page.locator("#ax-refresh")); await page.getByText("Save it before you switch").waitFor(); await press(page.locator("#ax-save-cur")); await page.locator('[data-user="102"]').waitFor();
  assert.equal((await ask(page, "state")).accounts.length, 2);

  const www = await b.site(), hub = await b.ctx.newPage(); hub.on("pageerror", (e) => b.errors.push(String(e)));
  await hub.goto("https://create.roblox.com/dashboard/creations?a=1#tab"); await hub.waitForTimeout(800); await hub.bringToFront();
  const win = hub.frameLocator(`${WIN} iframe`), open = async () => { await hub.click("#who"); await hub.click("#sw"); await win.locator("#manage").waitFor(); await solid(win.locator("#manage")); };
  await hub.evaluate(() => { window.addEventListener("pagehide", () => sessionStorage.setItem("t.dialog", String(!!document.querySelector("#rx-acct-switcher")))); });
  await open(); assert.equal(await hub.evaluate(() => window.native), 0, "Roblox's own stays shut"); assert.equal(await hub.locator("#radix-2").count(), 0, "the menu closed");
  if (process.env.SHOTS) { await hub.waitForTimeout(500); await hub.screenshot({ path: `${process.env.SHOTS}/creator.png` }); }
  const before = b.roblox.loads, loaded = hub.waitForEvent("load"), other = www.waitForEvent("load");
  await press(win.locator('[data-user="101"]')); await loaded; await other;
  assert.equal(await b.jar(), "alice"); await hub.getByText("signed in as alice_a").waitFor(); await www.getByText("signed in as alice_a").waitFor();
  await hub.waitForTimeout(800); assert.equal(b.roblox.loads - before, 2, "each tab once");
  assert.equal(hub.url(), "https://create.roblox.com/dashboard/creations?a=1#tab");
  assert.equal(await hub.evaluate(() => performance.getEntriesByType("navigation")[0].type), "navigate", "a step, so the browser can fade over");

  // the picker of you and your groups
  const MINE = "[data-rx-accounts]", rows = hub.frameLocator(`${MINE} iframe`), bob = rows.locator('[data-user="102"]'), shown = async () => { await hub.click("#pick"); await bob.waitFor(); await solid(bob); };
  await hub.waitForTimeout(3200); await hub.evaluate(() => document.querySelector("#pick").click()); await hub.waitForTimeout(500); assert.equal(await hub.locator(MINE).count(), 0, "a script's click shows nothing"); await hub.click("#pick");
  await shown(); assert.equal(await rows.locator("[data-user]").count(), 1, "only who is not signed in"); assert.equal((await bob.textContent()).trim().endsWith("bobby_b"), true);
  assert.equal(await hub.locator(`#radix-3 [role=menuitemcheckbox]`).count(), 1); assert.equal(await hub.getByText("Create a Group").count(), 1);
  await until("the frame is as high as its row", () => hub.evaluate((s) => document.querySelector(s).getBoundingClientRect().height === 40, MINE));
  assert.equal(await hub.evaluate(() => /bobby|102/.test(document.documentElement.outerHTML)), false, "nothing of it in Roblox's page");
  if (process.env.SHOTS) await hub.screenshot({ path: `${process.env.SHOTS}/picker.png` });
  await hub.click("#pick"); await hub.locator(MINE).waitFor({ state: "detached" });
  await open(); await hub.keyboard.press("Escape"); await hub.locator(WIN).waitFor({ state: "detached" }); // the window still works after the picker
  await shown(); const again = hub.waitForEvent("load"); await press(bob); await again; await hub.getByText("signed in as bobby_b").waitFor(); assert.equal(await hub.evaluate(() => window.groups), 0);
  await hub.waitForTimeout(800); await hub.bringToFront();
  await ask(page, "lockNow"); await hub.click("#pick"); await rows.locator("#unlock").waitFor(); await press(rows.locator("#unlock")); await rows.locator('[data-ax="pass"]').fill(PASS); await rows.locator('[data-ax="pass"]').press("Enter");
  await rows.locator('[data-user="101"]').waitFor(); await hub.click("#pick"); await hub.locator(MINE).waitFor({ state: "detached" });

  // off: Roblox's own, at once
  await b.set({ "accounts.enabled": false }); await hub.waitForTimeout(400); await hub.click("#who"); await hub.click("#sw");
  await until("Roblox's own opens", () => hub.evaluate(() => window.native === 1)); assert.equal(await hub.locator(WIN).count(), 0);
  assert.deepEqual(b.errors, []);
  console.log("Switch accounts on create.roblox.com: ok");
} finally { await b.close(); }
