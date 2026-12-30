// npm run test:release. A fresh Chrome package, with the same closed roots as the one we ship.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { openBrowser } from "../browser.mjs";
import { until } from "../profile/mocks.mjs";

const out = fs.mkdtempSync(path.resolve("dist-smoke-"));
try {
  execFileSync(process.execPath, ["build.mjs", "chrome"], { env: { ...process.env, RX_OUT: out }, stdio: "inherit" });
  const b = await openBrowser({ ext: path.join(out, "chrome"), args: ["--no-proxy-server"], settings: { "account.bulkUnblock": true } });
  try {
    const people = [900, 901].map((id) => ({ id, name: `fake${id}`, displayName: `fake${id}` }));
    const page = await b.page("/my/account#!/privacy", '<div id="settings-container"><div class="tab-content"></div></div>', {
      "https://users.roblox.com/v1/users/authenticated": { id: 10, name: "viewer" },
      "https://apis.roblox.com/user-blocking-api/v1/users/get-blocked-users*": { blockedUserIds: people.map((p) => p.id), cursor: "" },
      "https://users.roblox.com/v1/users": { data: people },
    });
    // The page sees only the host. Chromium's accessibility tree identifies the actual focused control.
    const cdp = await b.ctx.newCDPSession(page);
    const activeRoot = async () => {
      const { result } = await cdp.send("Runtime.evaluate", { expression: "document.activeElement" });
      const { node } = await cdp.send("DOM.describeNode", { objectId: result.objectId });
      return node.shadowRoots?.[0]?.shadowRootType;
    };
    const tree = async () => (await cdp.send("Accessibility.getFullAXTree")).nodes.filter((n) => !n.ignored);
    const focused = (n) => n.role.value === "button" && n.name.value === "Choose people" && n.properties.some((p) => p.name === "focused" && p.value.value);
    const rows = (names) => until(page, `blocked people: ${names}`, async () => {
      const nodes = await tree();
      return nodes.some((n) => n.role.value === "dialog" && n.name.value === "People you blocked")
        && nodes.filter((n) => n.role.value === "link").map((n) => n.name.value).join() === names;
    }, 5000);

    await page.locator("#rx-unblock").waitFor({ timeout: 5000 });
    await page.keyboard.press("Tab");
    assert.ok((await tree()).some(focused), "Tab reaches Choose people");
    assert.equal(await activeRoot(), "closed", "the opener must have a closed root");
    await page.keyboard.press("Enter");
    await rows("@fake900,@fake901");
    assert.equal(await activeRoot(), "closed", "the dialog must have a closed root");
    await page.keyboard.press("Tab"); // Close
    await page.keyboard.press("Tab"); // Search
    await page.keyboard.type("900");
    await rows("@fake900");
    await page.keyboard.press("Escape"); // clear search
    await rows("@fake900,@fake901");
    await page.keyboard.press("Escape"); // close dialog
    const after = await tree();
    assert.ok(!after.some((n) => n.role.value === "dialog"), "Escape closes the dialog");
    assert.ok(after.some(focused), "Escape restores focus to Choose people");
    assert.deepEqual(b.leaks, []);
    assert.deepEqual(b.errors, []);
    console.log("PASS Chrome release: closed roots, search, Escape and focus return");
  } finally { await b.close(); }
} finally { fs.rmSync(out, { recursive: true, force: true }); }
