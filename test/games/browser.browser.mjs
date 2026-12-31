// "Play in Browser" on a game page: node build.mjs --test && RX_OUT=dist-test node test/games/browser.browser.mjs
// Breaks if: it is not between Notify and Playlist in one line, opens the wrong address or anything before a real press, or stays beside Roblox's own button, signed out, on a game nobody can play or when hidden.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { openBrowser } from "../browser.mjs";
import { gamePage, ROUTES, until } from "./page.mjs";

const b = await openBrowser(), WEB = "#rx-gx-web";
const html = gamePage().replace('id="game-detail-meta-data"', 'id="game-detail-meta-data" data-private-server-link-code="77"').replace("<li>Favorite</li>", '<li class="game-favorite-button-container" style="width:44px">Favorite</li><li class="game-follow-button-container" style="width:32px">Notify</li>').replace("</head>", "<style>ul.favorite-follow-vote-share{display:flex;flex-wrap:wrap;justify-content:space-between;width:300px;list-style:none;padding:0}</style></head>");
try {
  await b.ctx.route("https://play.roblox.com/**", (r) => r.fulfill({ contentType: "text/html", body: "client" }));
  const p = await b.page("/games/500/x?launchData=a%26b", html, ROUTES);
  await p.locator(WEB).waitFor(); await p.locator("#rx-gx-pl").waitFor();
  const row = await p.evaluate(() => [...document.querySelectorAll("ul.favorite-follow-vote-share>li")].filter((l) => !l.matches(".voting-panel")).map((l) => { const r = (l.querySelector("button") ?? l).getBoundingClientRect(); return { text: l.textContent, x: r.x, right: r.right, mid: r.y }; }));
  assert.deepEqual(row.map((r) => r.text), ["Favorite", "Notify", "Play in Browser", "Playlist"]);
  assert.ok(row.every((r, i) => !i || r.x >= row[i - 1].right), "side by side: " + JSON.stringify(row));
  const mids = row.map((r, i) => i < 2 ? r.x + [22, 16][i] : (r.x + r.right) / 2), steps = mids.slice(1).map((m, i) => m - mids[i]);
  assert.ok(Math.max(...steps) - Math.min(...steps) < 6, "the icons stand evenly: " + steps);
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/web.png` });
  await p.locator(WEB).evaluate((e) => e.click()); await p.waitForTimeout(400); assert.equal(b.ctx.pages().filter((x) => x.url().includes("play.roblox")).length, 0, "not for a script's click");
  const came = b.ctx.waitForEvent("page"); await p.locator(WEB).click(); const tab = await came; await tab.waitForURL(/play\.roblox/);
  const u = new URL(tab.url()), q = Object.fromEntries(u.searchParams);
  assert.equal(u.origin + u.pathname, "https://play.roblox.com/games/start"); assert.match(q.joinAttemptId, /^[0-9a-f-]{36}$/); assert.match(q.renderer, /^web(gl|gpu)$/);
  assert.deepEqual({ ...q, joinAttemptId: 0, renderer: 0 }, { placeId: "500", launchData: "a&b", privateServerLinkCode: "77", joinAttemptId: 0, renderer: 0, wasmJoinId: "3f" + createHash("sha256").update("wasm-hash-v1:1").digest("hex").slice(0, 16) });
  await p.evaluate(() => { const e = document.createElement("button"); e.dataset.testid = "play-on-web-button"; e.textContent = "theirs"; document.querySelector("#game-details-play-button-container").append(e); });
  await until(() => p.locator(WEB).isVisible().then(String), "false", "Roblox has its own");
  await p.evaluate(() => document.querySelector("[data-testid=play-on-web-button]").remove()); await until(() => p.locator(WEB).isVisible().then(String), "true", "back");
  await p.evaluate(() => { const e = document.createElement("button"); e.className = "game-play-button-unplayable"; document.querySelector("#game-details-play-button-container").append(e); }); await until(() => p.locator(WEB).isVisible().then(String), "false", "nobody can play it");
  await p.evaluate(() => document.querySelector(".game-play-button-unplayable").remove()); await until(() => p.locator(WEB).isVisible().then(String), "true", "back again");
  await b.set({ "hide.playInBrowser": true }); await until(() => p.locator(WEB).count(), 0, "hidden by the setting"); assert.equal(await p.locator("#rx-gx-pl").isVisible(), true);
  console.log("Play in Browser: ok");
} finally { await b.close(); }
