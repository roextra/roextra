// From page to page: node build.mjs --test && RX_OUT=dist-test node test/look/move.browser.mjs
// Breaks if: a link shows an empty page before the new one has drawn, a page that never comes to rest keeps the old picture for good, reduced motion is ignored, or the popup's reload is forgotten when it closes, shows without need, or loses the fade, your place, the "#" or a step of Back; if a place left for another address or an earlier load is used, one is lost without a fade, or a path of "//name" leads to another site.
import assert from "node:assert/strict";
import { openBrowser } from "../browser.mjs";

const b = await openBrowser();
try {
  // /b draws late, /c never stops changing
  const page = await b.page("/charts", `<h1></h1><a id="b" href="/b">b</a><a id="c" href="/c">c</a><script>
    addEventListener("pagereveal", (e) => { window.t = { move: !!e.viewTransition }; const at = performance.now(); e.viewTransition?.finished.then(() => { t.ms = performance.now() - at; t.drawn = document.querySelector("h1").textContent; }); });
    if (location.pathname === "/b") { let n = 0; const id = setInterval(() => { document.body.append(document.createElement("i")); if (++n === 6) { clearInterval(id); document.querySelector("h1").textContent = "drawn"; } }, 50); }
    if (location.pathname === "/c") setInterval(() => document.body.append(document.createElement("i")), 30);</script>`);
  const go = async (id) => { const load = page.waitForEvent("load"); await page.click(id); await load; };
  const end = async () => { await page.waitForFunction(() => window.t?.ms, null, { timeout: 5000 }); return page.evaluate(() => window.t); };
  await go("#b"); let t = await end(); assert.equal(t.move, true); assert.equal(t.drawn, "drawn", "the old picture stays until the new page has drawn"); assert.ok(t.ms > 300 && t.ms < 1500, String(t.ms));
  await go("#c"); t = await end(); assert.ok(t.ms > 600 && t.ms < 1700, `it gives up waiting: ${t.ms}`);
  await page.emulateMedia({ reducedMotion: "reduce" }); await go("#b"); assert.equal(await page.evaluate(() => window.t.move), false, "reduced motion: as before");

  // the popup, opened as a page of its own that is told which tab it is for
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const home = await b.page("/home?x=1#tab", `<h1>home</h1><div style="height:4000px"></div><script>window.id = Math.random(); addEventListener("pagereveal", (e) => { window.t = !!e.viewTransition; });</script>`);
  const popup = async () => {
    const come = b.ctx.waitForEvent("page"); await b.worker.evaluate(() => chrome.windows.create({ url: "about:blank", type: "popup", width: 360, height: 600 })); const p = await come; // its own window: the page stays visible
    await p.addInitScript(() => { const all = chrome.tabs.query.bind(chrome.tabs); chrome.tabs.query = async () => (await all({})).filter((t) => t.url?.includes("/home?x=1")); window.close = () => { window.closed_ = true; }; });
    await p.goto(await b.worker.evaluate(() => chrome.runtime.getURL("options/popup.html"))); await p.locator("[data-id='home.privacy']").waitFor(); return p;
  };
  const toggle = async (p) => { await p.locator("[data-id='home.privacy']").click(); await p.waitForTimeout(400); }, shown = (p) => p.locator("#reload").isVisible();
  let p = await popup(); assert.equal(await shown(p), false, "nothing changed yet"); await toggle(p); assert.equal(await shown(p), true); await p.close();
  p = await popup(); assert.equal(await shown(p), true, "still there after closing the popup"); await toggle(p); assert.equal(await shown(p), false, "changed back: no need"); await toggle(p); assert.equal(await shown(p), true);
  await home.bringToFront(); await home.evaluate(() => scrollTo(0, 900)); await home.waitForTimeout(200);
  const old = await home.evaluate(() => [window.id, history.length]), loaded = home.waitForEvent("load"); await p.locator("#reload").click(); await loaded; await home.waitForTimeout(1000);
  const now = await home.evaluate(() => ({ id: window.id, steps: history.length, fades: window.t, y: scrollY, at: location.pathname + location.search + location.hash }));
  assert.notEqual(now.id, old[0]); assert.deepEqual({ ...now, id: 0 }, { id: 0, steps: old[1], fades: true, y: 900, at: "/home?x=1#tab" });
  await p.close(); p = await popup(); assert.equal(await shown(p), false, "the page was loaded again"); await toggle(p); await p.close();
  await home.reload(); p = await popup(); assert.equal(await shown(p), false, "also by the browser's own button"); await p.close();

  // what was left for a load: for that address, once, also without a fade and on a page that grows late
  await home.emulateMedia({ reducedMotion: "reduce" });
  await b.ctx.route("https://www.roblox.com/late*", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><script>addEventListener("pagereveal", (e) => { window.t = !!e.viewTransition; }); setTimeout(() => { const d = document.createElement("div"); d.style.height = "4000px"; document.body.append(d); }, 60);</script><h1>late</h1>` }));
  const late = async (at) => { const load = home.waitForEvent("load"); await home.evaluate((at) => { sessionStorage.setItem("rx.back", JSON.stringify({ at: location.origin + at, y: 700, hash: "#tab" })); location.replace("/late?a=1"); }, at); await load; await home.waitForTimeout(900); return home.evaluate(() => ({ y: scrollY, hash: location.hash, fades: window.t, left: sessionStorage.getItem("rx.back") })); };
  assert.deepEqual(await late("/late?a=1"), { y: 700, hash: "#tab", fades: false, left: null }, "no fade: still back at your place");
  await home.goto("https://www.roblox.com/late?a=2"); assert.deepEqual(await late("/late?a=2"), { y: 0, hash: "", fades: false, left: null }, "left for another address: thrown away");
  await home.close();
  const odd = await b.page("https://www.roblox.com//evil.test/home?x=1", "<h1>odd</h1>"); const again = odd.waitForEvent("load"); await b.worker.evaluate(async () => { const t = (await chrome.tabs.query({})).find((t) => t.url?.includes("//evil.test")); await chrome.tabs.sendMessage(t.id, { type: "rx-again" }, { frameId: 0 }); }); await again; // what the popup sends
  assert.equal(odd.url(), "https://www.roblox.com//evil.test/home?x=1", "still on Roblox");
  console.log("From page to page: ok");
} finally { await b.close(); }
