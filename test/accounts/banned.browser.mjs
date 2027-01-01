// Banned accounts in the switcher, in the built extension, all mocked: node build.mjs --test && RX_OUT=dist-test node test/accounts/banned.browser.mjs
// Breaks if: a banned account can't be opened, saved after its login, or left again; or its notice page has no way back.
import assert from "node:assert/strict";
import { openAccounts, PASS, press, until } from "./mocks.mjs";

const b = await openAccounts(), SHOTS = process.env.SHOTS, WIN = "#rx-acct-switcher";
try {
  await b.signIn("alice");
  const page = await b.own("accounts.html");
  await page.locator("#ax-pass1").fill(PASS); await page.locator("#ax-pass2").fill(PASS); await press(page.locator("#ax-setlock")); await press(page.locator("#ax-save-cur")); await page.locator('[data-user="101"]').waitFor();

  // somebody logs in to a banned account: Roblox shows its notice, and "Switch account" there opens our window, which saves it
  await b.signIn("zoe"); const site = await b.site(); await site.bringToFront();
  const win = site.frameLocator(`${WIN} iframe`), back = site.getByRole("button", { name: "Switch account" }), shot = async (n) => { if (SHOTS) { await site.waitForTimeout(500); await site.screenshot({ path: `${SHOTS}/b-${n}.png` }); } };
  const at = async (path, who) => { await site.waitForURL("https://www.roblox.com" + path); await until(`logged in as ${who}`, async () => await b.jar() === who); };
  const open = async () => { await press(back); await win.locator('[data-user="104"]').waitFor(); };
  await at("/not-approved", "zoe"); await back.waitFor(); await shot("notice");
  await open(); await win.locator("#save").waitFor(); await shot("save"); await press(win.locator("#save"));
  await until("it is saved", async () => (await b.vault()).accounts.some((a) => a.userId === 104 && a.name === "zoe_z" && a.enc)); await win.locator("#save").waitFor({ state: "detached" }); await shot("saved");

  // to another account, without a question, and to the banned one again from the gear menu
  await press(win.locator('[data-user="101"]')); await at("/home", "alice"); assert.equal(await back.count(), 0, "only on the notice");
  await site.click("#navbar-settings button"); await site.click("#sw"); await press(win.locator('[data-user="104"]')); await at("/not-approved", "zoe"); await back.waitFor();
  assert.equal((await b.vault()).accounts.length, 2);

  // the Accounts page says what is going on, and leaves it too
  await page.bringToFront(); await press(page.locator("#ax-refresh")); await page.getByText("Roblox has restricted this account").waitFor(); if (SHOTS) await page.screenshot({ path: `${SHOTS}/b-page.png` });
  await press(page.locator('[data-user="101"] .ax-switch')); await until("back to Alice", async () => await b.jar() === "alice"); await at("/home", "alice");
  await page.bringToFront(); await press(page.locator('[data-user="104"] .ax-switch')); await page.getByText("shows its notice", { exact: false }).waitFor(); assert.equal(await b.jar(), "zoe");
  await at("/not-approved", "zoe");

  // a notice without any of Roblox's usual page parts still has the way back
  b.roblox.bare = true; await site.bringToFront(); await site.reload(); await back.waitFor(); await shot("bare"); await open(); await press(win.locator('[data-user="101"]')); await at("/home", "alice");
  await site.click("#navbar-settings button"); await site.click("#sw"); await press(win.locator('[data-user="104"]')); await at("/not-approved", "zoe");

  b.roblox.dialog = true; await site.bringToFront(); await site.reload();
  const dots = site.locator("#dots"), item = site.getByRole("menuitem", { name: "Switch accounts" });
  await until("the option is in the dialog's menu", async () => { if (!await site.locator("#out").count()) await dots.click(); return await item.count() === 1; });
  assert.deepEqual(await site.getByRole("menuitem").allTextContents(), ["Switch accounts", "Log out"]); assert.equal(await back.isVisible(), false); await shot("dialog");
  await item.evaluate((x) => x.click()); await site.waitForTimeout(200); assert.equal(await site.locator(WIN).count(), 0, "the page can't open it");
  await site.keyboard.press("ArrowUp"); await site.keyboard.press("Enter"); await win.locator('[data-user="101"]').waitFor(); await shot("dialog-window");
  await site.keyboard.press("Escape"); await site.locator(WIN).waitFor({ state: "detached" }); assert.equal(await site.evaluate(() => document.activeElement.id), "dots");
  await dots.click(); await item.click(); await press(win.locator('[data-user="101"]')); await at("/home", "alice");
  await site.click("#navbar-settings button"); await site.click("#sw"); await press(win.locator('[data-user="104"]')); await at("/not-approved", "zoe");
  await b.set({ "accounts.enabled": false }); await site.waitForTimeout(400); await dots.click(); await site.waitForTimeout(200); assert.equal(await item.count(), 0); await b.set({ "accounts.enabled": true });
  b.roblox.dialog = false; await site.reload();

  // she logs in again: only a press replaces the saved login, and both places have the button for it
  const mine = async () => (await b.vault()).accounts.find((a) => a.userId === 104).enc.ct, old = await mine();
  await b.signIn("zoe2"); await site.bringToFront(); await site.reload(); await press(back); await win.locator("#save").waitFor(); await shot("again"); assert.equal(await mine(), old);
  await page.bringToFront(); await press(page.locator("#ax-refresh")); await page.getByText("The saved login is another one").waitFor(); await page.locator("#ax-update-cur").waitFor(); if (SHOTS) await page.screenshot({ path: `${SHOTS}/b-update.png` });
  assert.equal(await mine(), old); await press(page.locator("#ax-update-cur")); await until("the new login is saved", async () => await mine() !== old); await page.locator("#ax-update-cur").waitFor({ state: "hidden" });

  // no saved accounts: nothing extra on the notice
  await b.set({ "accounts.enabled": false }); await back.waitFor({ state: "detached" });
  assert.deepEqual(b.leaks.filter((l) => !/fonts|foundation/.test(l)), []); assert.deepEqual(b.errors, []);
  console.log("Banned accounts: ok");
} finally { await b.close(); }
