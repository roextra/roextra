// "VPN" on the Accounts page, in the built extension with a pretend VPN: node build.mjs --test && node test/accounts/vpn.browser.mjs. SHOTS=<folder> also saves pictures.
// Breaks if: the choice shows without any location, a choice does not reach the worker or a refused one stays on screen, or a login seen through the wrong connection is not told.
import assert from "node:assert/strict";
import { openAccounts, PASS, press, until } from "./mocks.mjs";

const b = await openAccounts(), SHOTS = process.env.SHOTS;
try {
  await b.signIn("alice");
  const page = await b.own("accounts.html"), $ = (s) => page.locator(s), row = (id) => $(`[data-user="${id}"]`);
  const shot = async (n) => { if (SHOTS) { await page.waitForTimeout(600); await page.screenshot({ path: `${SHOTS}/${n}.png` }); } };
  const said = (t) => page.getByRole("status").filter({ hasText: t }).first().waitFor(), on = () => b.worker.evaluate(() => globalThis.vpnOn);
  await $("#ax-pass1").fill(PASS); await $("#ax-pass2").fill(PASS); await press($("#ax-setlock"));
  for (const [n, name] of [["alice", "Alice"], ["bob", "Bob"], ["carol", "Carol"]]) { await b.signIn(n); await press($("#ax-refresh")); await $("#ax-cur").getByText(name).first().waitFor(); await press($("#ax-save-cur")); await said("Saved " + name); }
  assert.equal(await row(101).locator(".ax-vpn").isVisible(), false, "no locations: nothing to choose"); assert.equal(await $("#ax-vpn-add").isVisible(), false);

  await b.worker.evaluate(() => { globalThis.vpnOn = ""; globalThis.vpnDead = ""; globalThis.__rxVpn = async (use) => { if (use !== undefined) { globalThis.vpnOn = use; if (use && use === globalThis.vpnDead) throw new Error("no connection"); } return { locations: ["Canada", "Netherlands", "Japan"], on: globalThis.vpnOn, game: false }; }; });
  await press($("#ax-refresh"));
  const choose = async (id, name) => { await press(row(id).locator(".ax-vpn")); await press(page.getByRole("option", { name, exact: true })); };
  await choose(101, "Canada"); await said("uses Canada"); await choose(102, "Netherlands"); await said("uses Netherlands");
  assert.equal(await on(), "", "Carol is signed in, and she uses none");
  await shot("vpn-1-list");
  await press(row(102).locator(".ax-vpn")); await page.getByRole("option", { name: "Japan" }).waitFor(); await shot("vpn-2-open"); await page.keyboard.press("Escape");
  await press(row(101).locator(".ax-switch")); await said("Switched to Alice"); assert.equal(await on(), "Canada"); assert.equal(await b.jar(), "alice");

  await b.worker.evaluate(() => { globalThis.vpnDead = "Japan"; });
  await choose(101, "Japan"); await $("#ax-msg").getByText("Japan").waitFor(); assert.equal(await b.jar(), "alice"); assert.equal(await on(), "Canada");
  await until("the choice is back", async () => (await row(101).locator(".ax-vpn").innerText()).includes("Canada"));
  await b.worker.evaluate(() => { globalThis.vpnOn = ""; }); await press($("#ax-refresh"));
  await $("#ax-vpn-wrong").getByText("set to Canada").waitFor(); await shot("vpn-3-wrong");
  await press($("#ax-vpn-fix")); await until("connected again", async () => await on() === "Canada"); await $("#ax-vpn-wrong").waitFor({ state: "hidden" });
  // no helper, or a slow one: nobody knows the connection, so nothing is claimed about it
  await b.worker.evaluate(() => { const usual = globalThis.__rxVpn; globalThis.__rxVpn = async () => { throw new Error("not connected"); }; globalThis.vpnBack = () => { globalThis.__rxVpn = async (use) => { await new Promise((r) => setTimeout(r, 1500)); return usual(use); }; }; });
  const quiet = async (why) => { await press($("#ax-refresh")); for (let i = 0; i < 12; i++) { assert.equal(await $("#ax-vpn-wrong").isVisible(), false, why); await page.waitForTimeout(100); } };
  const fresh = async () => { await page.reload(); await $("#ax-list .ax-row").first().waitFor(); };
  await fresh(); await quiet("no helper"); await b.worker.evaluate(() => globalThis.vpnBack()); await fresh(); await quiet("slow helper");
  assert.deepEqual(b.errors, []);
  console.log("ok");
} finally { await b.close(); }
