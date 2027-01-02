import fs from "node:fs";
import path from "node:path";
import { openBrowser } from "../browser.mjs";
import { press as pressBox } from "../look/page.mjs";
import { page as doc } from "../catalog-buying/world.mjs";
import { homePage, homeRoutes } from "../home-friends/mocks.mjs";
import { ME, profilePage, profileRoutes, put, stored } from "../profile/mocks.mjs";
import { welcomed } from "../fixtures/profile.mjs";
import { ACCOUNT } from "../settings-ui/account.mock.mjs";
import { checker, gamePage, ME as PLAYER, PLACE, press, roblox, soon } from "./mock.mjs";

const { check, end } = checker(), SHOTS = process.env.SHOTS, ALT = 888, LOWEST = 3, LOGIN = "https://users.roblox.com/v1/users/authenticated", GAME = "Tower Climb";
const b = await openBrowser({ viewport: { width: 1440, height: 900 } });
let loginTakes = 0;
const askLogin = async (withCookie) => { await new Promise((ok) => setTimeout(ok, loginTakes)); return withCookie ? { status: 200, json: { id: ME, name: "me", displayName: "Me" } } : { status: 401, json: {} }; };
async function blockThirdPartyCookies() {
  const s = await b.ctx.newPage(); await s.goto("chrome://settings/cookies");
  check("third-party cookies are blocked", await s.evaluate(() => new Promise((ok) => chrome.settingsPrivate.setPref("profile.cookie_controls_mode", 1, "", ok))) === true); await s.close();
}
try {
  await blockThirdPartyCookies();
  await b.ctx.route(LOGIN, async (r) => r.fulfill(await askLogin(true)));
  await welcomed(b.ctx);
  const now = Date.now(), day = (n) => new Date(now - n * 86_400_000).toLocaleDateString("sv"), month = (n, who) => `rx.pt.m.${day(n).slice(0, 7)}@${who}`, store = {};
  for (let i = 0; i < 330; i += 1 + (i % 3)) for (const who of [ME, PLAYER]) (store[month(i, who)] ??= {})[day(i)] = { 9001: 20 + (i * 37) % 200, 9002: 5 + i % 70, 9003: 3 + i % 20 };
  store[month(0, ALT)] = { [day(0)]: { 77: 17 } }; store[month(0, LOWEST)] = { [day(0)]: { 77: 13 } };
  store[`rx.pt.recent@${ME}`] = [1, 2, 3, 4].map((n) => ({ u: String(9000 + n % 3 + 1), rp: 5, p: 5, s: now - (6 - n) * 7_200_000, e: now - (6 - n) * 7_200_000 + 2_400_000, n: 40 }));
  await put(b, store);
  const keys = async (who) => (await b.worker.evaluate(() => chrome.storage.local.get(null).then(Object.keys))).filter((k) => k.startsWith("rx.pt.m.") && k.endsWith(`@${who}`)).length, mine = await keys(ME);

  const frame = (p) => p.locator('iframe[src*="options/playtime.html"]:not(#evil)'), view = (p) => frame(p).contentFrame();
  const tabs = () => b.ctx.pages().length, count = (p, n) => soon(() => frame(p).count(), (c) => c === n);
  const today = async (p) => (await view(p).locator(".pt-stat b .sr").first().textContent()).trim();
  const ready = async (p) => { await view(p).locator(".pg:not([aria-busy]) .pt-game").first().waitFor(); await p.waitForTimeout(500); };
  const shot = async (p, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await p.mouse.move(5, 890); await p.waitForTimeout(500); await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
  const focused = (p) => p.evaluate(() => { let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; return a?.textContent ?? ""; });
  const opens = async (p, where, button) => {
    const before = tabs(); await press(button); await ready(p);
    check(`${where}: a window on this page, no new tab`, await frame(p).count() === 1 && tabs() === before, [await frame(p).count(), before, tabs()]);
  };

  const tall = (html) => html.replace("</body>", '<div style="height:3000px"></div></body>'), named = { [LOGIN]: (q) => askLogin(!q.frame().parentFrame()), [`https://users.roblox.com/v1/users/${ME}`]: { id: ME, name: "me", description: "" }, "https://users.roblox.com/v1/users": (q) => ({ json: { data: JSON.parse(q.postData()).userIds.map((id) => ({ id, name: { [ALT]: "alt", [LOWEST]: "lowest" }[id] ?? "me", displayName: { [ALT]: "Alt", [LOWEST]: "Lowest" }[id] ?? "Me" })) } }) };
  const p = await b.page(`/users/${ME}/profile`, tall(profilePage()), profileRoutes([], named)), open = p.locator("#rx-playtime").getByRole("button", { name: "Open Playtime" });
  await open.waitFor(); await open.scrollIntoViewIfNeeded(); await p.waitForTimeout(800);
  await p.locator("#rx-playtime").evaluate((e) => { for (const x of e.shadowRoot.querySelectorAll("button")) x.click(); }); await p.waitForTimeout(600);
  check("a script's click opens nothing", await frame(p).count() === 0);
  await p.evaluate(() => { window.heard = []; addEventListener("message", (e) => window.heard.push(JSON.stringify(e.data)), true); });
  await opens(p, "profile", open);
  const f = view(p), own = await today(p);
  check("the signed-in account's own minutes, not another one's", own === "28m" && /Me \(@me\)/.test(await f.locator("#vu-select").textContent()), own);
  check("Chrome treats the window as a third party", await f.locator("body").evaluate(() => navigator.locks.request("x", () => "allowed").catch((e) => e.name)) === "SecurityError");
  check("names are kept for next time", (await soon(() => stored(b, "rx.pt.names"), Boolean))?.[9001]?.n === GAME);
  check("names are there", (await f.locator(".pt-game").first().textContent()).includes(GAME));
  check("nothing of the full page's own heading twice", await f.locator("h1").count() === 0);
  await shot(p, "playtime-window-dark");

  const at = () => p.evaluate(() => scrollY), stood = await at(); await p.mouse.move(700, 500);
  for (let i = 0; i < 4; i++) { await p.mouse.wheel(0, 1500); await p.waitForTimeout(200); }
  check("the wheel moves the window, at its end too, never the page behind", await at() === stood && await f.locator(".framed.rx").evaluate((e) => e.scrollTop) > 50, [stood, await at()]);
  await p.mouse.wheel(0, -9000); await p.waitForTimeout(300);

  const src = await frame(p).getAttribute("src"), secret = await p.evaluate(() => window.heard);
  check("the page reads nothing in it and hears nothing from it", !secret.length && await frame(p).evaluate((e) => { try { return e.contentDocument === null; } catch { return true; } }), secret);
  await p.evaluate(() => window.postMessage({ rxFrame: 1, close: true }, "*")); await p.waitForTimeout(200); check("nor can it close it with a message", await frame(p).count() === 1);
  await p.evaluate((u) => { const x = document.createElement("iframe"); x.id = "evil"; x.src = u; document.body.append(x); setInterval(() => x.contentWindow.postMessage({ rxFrame: 1, token: "0".repeat(32) }, "*"), 50); }, src);
  const evil = p.locator("#evil").contentFrame(); await evil.getByText("Playtime couldn't start").waitFor();
  check("a frame made by the page shows no history", await evil.locator(".pt-stat,.pt-game,#vu-select").count() === 0);
  await p.evaluate(() => document.getElementById("evil").remove());

  const more = async (name) => { await press(f.locator("#pt-more")); await press(f.getByRole("menuitem", { name })); };
  const [file] = await Promise.all([p.waitForEvent("download"), more("Export as a file")]), saved = JSON.parse(fs.readFileSync(await file.path(), "utf8"));
  check("export gives this account's file", file.suggestedFilename() === "roextra-playtime.json" && saved.userId === ME, [file.suggestedFilename(), saved.userId]);
  await press(f.locator("#pt-toggle")); check("the switch records", await soon(() => b.worker.evaluate(async () => (await chrome.storage.local.get("roxtra.settings"))["roxtra.settings"]?.["playtime.track"]), Boolean) === true);
  await press(f.locator("#pt-toggle")); await press(f.getByRole("tab", { name: "Recent sessions" })); check("recent sessions", await soon(() => f.locator("#pt-recent > li").count(), (n) => n === 4) === 4);

  await more(/Delete/); const ask = f.getByRole("alertdialog"); await ask.waitFor(); await p.waitForTimeout(400);
  await p.keyboard.press("Escape"); await ask.waitFor({ state: "detached" }); check("Escape closes the question first, the window stays", await frame(p).count() === 1 && await keys(ME) === mine);
  await press(f.locator("#vu-bar button")); await press(f.getByRole("option", { name: /Alt/ })); await soon(() => today(p), (t) => t === "17m"); check("the other account, once picked: its own minutes", await today(p) === "17m", await today(p));
  await more(/Delete/); await ask.waitFor(); await p.waitForTimeout(700); check("the question names it", /Alt \(@alt\)/.test(await ask.textContent())); await press(ask.getByRole("button", { name: "Delete" }));
  await soon(() => keys(ALT), (n) => n === 0); check("delete takes that account's history only", await keys(ALT) === 0 && await keys(ME) === mine, [await keys(ALT), await keys(ME), mine]);
  await ask.waitFor({ state: "detached" }); await p.waitForTimeout(500);

  await p.getByRole("button", { name: "Close", exact: true }).click(); await count(p, 0); check("X closes it, and the focus is back on the button", await frame(p).count() === 0 && /Open Playtime/.test(await focused(p)), await focused(p));
  await p.waitForTimeout(400); await opens(p, "again", open); check("your own account again, not the one picked before", await today(p) === own, await today(p));
  await f.locator(".year").focus(); await p.keyboard.press("Escape"); await count(p, 0); check("Escape closes it, and the focus is back", await frame(p).count() === 0 && /Open Playtime/.test(await focused(p)), await focused(p));
  await p.waitForTimeout(400); await opens(p, "once more", open); await p.mouse.click(40, 450); await count(p, 0); check("a press beside closes it, and the focus is back", await frame(p).count() === 0 && /Open Playtime/.test(await focused(p)), await focused(p));
  await p.waitForTimeout(400); await open.dblclick(); await ready(p); check("a double press opens one", await frame(p).count() === 1); await p.keyboard.press("Escape"); await count(p, 0);

  const closers = [["Escape", () => p.keyboard.press("Escape")], ["a press beside", () => p.mouse.click(40, 450)], ["X", () => p.getByRole("button", { name: "Close", exact: true }).click()], ["Escape outside the frame", () => p.keyboard.press("Escape")]];
  await p.waitForTimeout(400); await opens(p, "before a slow delete", open); await more(/Delete/); await ask.waitFor(); await p.waitForTimeout(700); loginTakes = 3_500; await press(ask.getByRole("button", { name: "Delete" })); await ask.waitFor({ state: "detached" });
  for (const [how, close] of closers) { await close().catch(() => {}); await p.waitForTimeout(150); check(`${how} leaves the window open while it deletes`, await frame(p).count() === 1 && await keys(ME) === mine, [await frame(p).count(), await keys(ME)]); if (!await frame(p).count()) break; }
  const says = (text) => f.getByText(text, { exact: true }).isVisible().catch(() => false);
  check("it says that it is deleting", await says("Deleting…")); await shot(p, "playtime-window-deleting");
  await soon(() => keys(ME), (n) => n === 0); check("the confirmed delete happens, for the account on screen only", await keys(ME) === 0 && await keys(LOWEST) === 1 && await keys(PLAYER) === mine, [await keys(ME), await keys(LOWEST), await keys(PLAYER)]);
  check("it says that it is done", await soon(async () => await says("Deleted") && !await says("Deleting…"), Boolean) === true);
  loginTakes = 0; await f.locator(".year").focus({ timeout: 2_000 }).catch(() => {}); await p.keyboard.press("Escape"); await count(p, 0); check("then Escape closes it again", await frame(p).count() === 0);
  await put(b, store);

  await p.waitForTimeout(400); await opens(p, "before a delete that is never answered", open);
  await f.locator("body").evaluate(() => { const ask = chrome.runtime.sendMessage.bind(chrome.runtime); chrome.runtime.sendMessage = (m, ...more) => m?.type === "rx-playtime-delete" ? new Promise(() => {}) : ask(m, ...more); });
  await more(/Delete/); await ask.waitFor(); await p.waitForTimeout(700); await press(ask.getByRole("button", { name: "Delete" })); await ask.waitFor({ state: "detached" }); const asked = Date.now();
  await f.locator(".year").focus(); await p.keyboard.press("Escape"); await p.waitForTimeout(300); check("without an answer Escape waits at first", await frame(p).count() === 1);
  await p.waitForTimeout(asked + 21_000 - Date.now()); await p.keyboard.press("Escape"); await count(p, 0); check("but not for longer than 20 seconds, also inside the frame", await frame(p).count() === 0);
  if (await frame(p).count()) { await p.getByRole("button", { name: "Close", exact: true }).click(); await count(p, 0); }

  await p.setViewportSize({ width: 620, height: 800 }); await p.emulateMedia({ reducedMotion: "reduce" }); await open.scrollIntoViewIfNeeded(); await p.waitForTimeout(500); await opens(p, "620 px wide, less motion", open);
  const wide = await f.locator(".framed.rx").evaluate((e) => [e.scrollWidth, e.clientWidth]), box = await frame(p).boundingBox(); check("it fits", wide[0] <= wide[1] && box.x >= 0 && box.x + box.width <= 620 && box.y + box.height <= 800, [wide, box]); await shot(p, "playtime-window-620"); await p.close();

  const light = await b.page(`/users/${ME}/profile`, profilePage().replace("dark-theme", "light-theme").replace("</head>", "<style>body{background:#fff!important;color:#202227!important}.radius-circle{background:#e3e5e8!important}</style></head>"), profileRoutes([], named)), lit = light.locator("#rx-playtime").getByRole("button", { name: "Open Playtime" });
  await lit.waitFor(); await lit.scrollIntoViewIfNeeded(); await light.waitForTimeout(600); await opens(light, "light", lit);
  check("light follows the page", await view(light).locator("body").evaluate((e) => e.classList.contains("light-theme"))); await shot(light, "playtime-window-light"); await light.close();

  const home = await b.page("/home", homePage(), homeRoutes()), line = home.locator('[data-rx="playtime"]').getByRole("button", { name: "Open Playtime" }); await line.waitFor(); await line.scrollIntoViewIfNeeded(); await home.waitForTimeout(600);
  await opens(home, "Home", line); await shot(home, "playtime-window-home"); await home.close();

  const r = roblox({ "https://apis.roblox.com/parental-controls-api/*": { universeWeeklyScreentimes: [{ universeId: 50, weeklyMinutes: 95 }] }, "https://users.roblox.com/v1/users/authenticated": { id: PLAYER, name: "me", displayName: "Me" } });
  const game = await b.page(`/games/${PLACE}/Tower`, gamePage(), r.routes), chip = game.locator("#rx-playtime-chip button"); await chip.waitFor(); await game.waitForTimeout(600);
  await opens(game, "game page", chip); await shot(game, "playtime-window-game"); await game.close();

  const settings = await b.page("/my/account", ACCOUNT, homeRoutes()); await settings.locator("#roxtra-panel #bar").waitFor(); await settings.locator("#roxtra").click();
  await settings.locator("#nav-games").waitFor(); await pressBox(settings.locator("#nav-games")); const card = settings.locator("#roxtra-panel").getByRole("button", { name: "Open Playtime" }); await card.scrollIntoViewIfNeeded(); await settings.waitForTimeout(600);
  await opens(settings, "settings panel", card); await shot(settings, "playtime-window-settings"); await settings.close();

  await b.set({ "search.button": true }); const search = await b.page("/charts", doc("Charts", "<main></main>"), homeRoutes()); await press(search.locator("#rx-ps-btn")); await search.locator(".rx-ps-in").waitFor(); await search.keyboard.insertText(">playtime");
  await opens(search, "search window", search.locator("#rx-ps-list .rx-ps-row").filter({ hasText: "Playtime" }).first()); await shot(search, "playtime-window-search"); await search.close();

  check("no page errors of ours", !b.errors.some((e) => /^\[RoExtra\] servers|playtime/i.test(e)), b.errors.filter((e) => /RoExtra/.test(e)));
} catch (e) { check("the run", false, String(e.stack).slice(0, 900)); } finally { await b.close(); end(); }
