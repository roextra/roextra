// "Join in Browser" in Roblox's card of a friend in a game: node build.mjs --test && RX_OUT=dist-test node test/home-friends/join.browser.mjs
// Breaks if: it is not right under Join, stands in a card without Join, opens another server than the friend's, asks before the press, or says nothing when the server is not known.
import assert from "node:assert/strict";
import { openBrowser } from "../browser.mjs";
import { until } from "../look/page.mjs";
import { homePage, homeRoutes } from "./mocks.mjs";

const b = await openBrowser(), asked = []; let gameId = "11111111-2222-3333-4444-555555555555";
try {
  await b.ctx.route("https://play.roblox.com/**", (r) => r.fulfill({ contentType: "text/html", body: "client" }));
  const p = await b.page("/home", homePage({ friends: [[200, "ann", "Ann"]] }), homeRoutes([], {
    "https://presence.roblox.com/v1/presence/users": (q) => { asked.push(1); return { json: { userPresences: [{ userId: 200, userPresenceType: 2, lastLocation: "Tower", placeId: 51, rootPlaceId: 50, universeId: 7, gameId }] } }; } }));
  const card = (join) => p.evaluate((join) => {
    document.querySelector(".friend-tile-dropdown")?.remove(); const d = document.createElement("div"); d.className = "friend-tile-dropdown"; d.style.cssText = "position:fixed;left:200px;top:300px;z-index:99";
    d.innerHTML = `<div class="in-game-friend-card--iarc"><a href="/games/50/x">Ann is playing Tower</a><div class="in-game-friend-card-actions">${join ? '<button class="bg-action-emphasis">Join</button>' : ""}<button class="bg-action-standard">Chat</button><a href="/users/200/profile">View Profile</a></div></div>`; document.body.append(d);
  }, join);
  const web = p.locator(".rx-join-web"), words = () => p.locator(".in-game-friend-card-actions>*").allTextContents();
  await card(true); await web.waitFor(); assert.deepEqual(await words(), ["Join", "Join in Browser", "Chat", "View Profile"]); assert.match(await web.getAttribute("class"), /bg-action-standard/);
  await p.waitForTimeout(500); const before = asked.length; await web.evaluate((e) => e.click()); await p.waitForTimeout(300); assert.equal(asked.length, before, "not for a script's click");
  const came = b.ctx.waitForEvent("page"); await web.click(); const tab = await came; await tab.waitForURL(/play\.roblox/); const q = new URL(tab.url()).searchParams;
  assert.deepEqual([q.get("placeId"), q.get("gameInstanceId")], ["51", gameId]); await tab.close();
  gameId = null; await web.click(); await until(() => web.textContent(), "Can't join", "says so"); assert.equal(b.ctx.pages().filter((x) => x.url().includes("play.roblox")).length, 0);
  await card(false); await p.waitForTimeout(400); assert.equal(await web.count(), 0, "no Join, no button");
  await card(true); await web.waitFor(); await b.set({ "hide.playInBrowser": true }); await until(() => web.count(), 0, "hidden by the setting");
  console.log("Join in Browser: ok");
} finally { await b.close(); }
