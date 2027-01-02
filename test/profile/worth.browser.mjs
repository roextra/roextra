import { ME, profilePage, profileRoutes, put, run, THEM, until } from "./mocks.mjs";
import { shot } from "./shots.mjs";

const INV = `https://inventory.roblox.com/v1/users/${THEM}/`, LONG = "A display name of twenty wide letters WWWWWWWWWWWWWWWWW", WIDTHS = [1440, 1100, 960, 700, 400];
const SMALL = { success: true, value: 1_234_567, rap: 987_654 }, BIG = { success: true, value: 1_234_567_890, rap: 1_987_654_321 }, HUGE = { success: true, value: 987_654_321_098, rap: 987_654_321_098 }, SLOT = "[data-rx-slot='profile/rolimons']";
const own = (...raps) => ({ data: raps.map((recentAveragePrice, i) => ({ userAssetId: i + 1, assetId: i + 1, name: `Item ${i}`, recentAveragePrice })), nextPageCursor: null });
const CATEGORIES = ["Family", "Trading partners", "Old school friends", "Building team"].map((name, i) => ({ id: `c${i}`, name, color: "#3d7fd9" }));
const NARROW = "<style>@media(max-width:767px){:has(>.stylistic-alts-username){line-height:15px}}.icon{display:inline-block;width:16px;height:16px;background:currentColor}</style></head>";
const LIGHT = "<style>body{background:#fff!important;color:#202227!important}.radius-circle{background:#e3e5e8!important}</style></head>";
const drawnLikeRoblox = (html) => html.replace(/(<body[^>]*>)([\s\S]*)<script>([\s\S]*)<\/script><\/body>/, (_, body, page, script) => `${body}<script>setTimeout(() => { document.body.insertAdjacentHTML("afterbegin", ${JSON.stringify(page)}); ${script} }, 400)</script></body>`);
const pageOf = ({ name, light, badge }) => drawnLikeRoblox(profilePage({ name, me: ME })
  .replace(/(<div class="avatar avatar-card-fullbody" style=")([^>]*>)/, `$1position:relative;$2<div class="avatar-status" style="position:absolute;right:0;bottom:0;width:26px;height:26px;border-radius:50%;background:#0c9dff"></div>`)
  .replace(/<h1 style="([^"]*)">(.*?)<\/h1>/, (h1, style, text) => badge ? `<h1 style="display:flex;align-items:center;gap:4px;margin:0;font:700 28px/34px Arial;min-width:0"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${text}</span><i style="flex:none;width:24px;height:24px;background:#335fff"></i></h1>` : h1)
  .replace("</head>", NARROW).replace("</head>", light ? LIGHT : "</head>").replace("dark-theme", light ? "light-theme" : "dark-theme"));

await run("worth", { "profile.limiteds": false, "tags.profile": false }, async (b, check, part) => {
  let answer = {}, wait = null;
  await b.ctx.route("https://api.rolimons.com/players/**", async (r) => { await wait; return answer ? r.fulfill({ contentType: "application/json", body: JSON.stringify(answer) }) : r.fulfill({ status: 503, body: "" }); });
  await b.ctx.route("https://www.rolimons.com/player/**", (r) => r.fulfill({ contentType: "text/html", body: "Rolimons" }));
  await b.ctx.addInitScript(() => {
    window.moves = []; let was = "";
    const go = () => {
      const now = ["h1", ".stylistic-alts-username", ".buttons-show-on-desktop", "a.radius-circle"].map((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r ? `${Math.round(r.x)},${Math.round(r.y)}` : ""; }).join(" ");
      if (now !== was && document.querySelector("h1")) { window.moves.push(now); was = now; }
    };
    const asPainted = new ResizeObserver(go), frame = () => { asPainted.disconnect(); asPainted.observe(document.documentElement); requestAnimationFrame(frame); };
    requestAnimationFrame(frame);
  });
  const open = async (rolimons, { routes = {}, id = THEM, width = 1280, ...look } = {}) => {
    await b.worker.evaluate(() => chrome.storage.local.remove(["rx.rol.players", "rx.rol.meta", "rx.rol.playerPause"])); answer = rolimons;
    const p = await b.page(`/users/${id}/profile`, pageOf(look), profileRoutes([], routes));
    if (width !== 1280) { await p.setViewportSize({ width, height: 900 }); await p.reload(); }
    return p;
  };
  const line = (p) => p.locator("a[data-rx=rolimons]"), words = async (p) => { await line(p).waitFor(); await p.waitForTimeout(300); return [await line(p).locator(".icon-regular-robux").count() ? "icon" : "", (await line(p).innerText()).trim()].filter(Boolean).join(" "); };
  const place = (p) => p.evaluate(() => {
    const box = (s) => document.querySelector(s).getBoundingClientRect(), c = box("a[data-rx=rolimons]"), words = document.createRange(); words.selectNodeContents(document.querySelector("a[data-rx=rolimons]"));
    const covers = ["h1", ".stylistic-alts-username", "[data-rx=follows]", "#rx-tags", ".buttons-show-on-desktop", ".user-profile-header .radius-circle", ".avatar", ".avatar-status"]
      .filter((s) => [...document.querySelectorAll(s)].some((e) => { const r = e.getBoundingClientRect(); return r.width && r.height && c.left < r.right && c.right > r.left && c.top < r.bottom && c.bottom > r.top; }));
    return { left: words.getBoundingClientRect().left - box("h1").left, high: c.height, above: c.top - box(".stylistic-alts-username").bottom, below: box("a.radius-circle").top - c.bottom, right: innerWidth - c.right, covers };
  });
  const under = (s) => Math.abs(s.left) <= 1 && s.high >= 24 && s.above >= 1 && s.below >= 8 && s.right >= 0 && !s.covers.length, directly = (s) => under(s) && s.above <= 4;
  const fits = (p) => line(p).evaluate((e) => ({ cut: e.scrollWidth > e.clientWidth, how: getComputedStyle(e).textOverflow }));
  const moves = (p) => p.evaluate(() => window.moves), still = async (p) => (await moves(p)).length === 1;
  const header = (p) => p.evaluate(() => ["h1", "a.radius-circle"].map((s) => document.querySelector(s).getBoundingClientRect().top));
  const against = async (p) => {
    const on = await header(p); await b.set({ "profile.rolimons": false }); await until(p, "switched off", async () => await p.locator(SLOT).count() === 0);
    const off = await header(p); await b.set({ "profile.rolimons": true }); return { name: on[0] - off[0], pills: on[1] - off[1] };
  };

  await part("value", async () => {
    let go; wait = new Promise((r) => { go = r; }); const p = await open(SMALL); await p.locator("[data-rx=explore]").waitFor(); await p.waitForTimeout(600);
    check("no answer yet: nothing stands there", !await line(p).isVisible()); go(); wait = null;
    const t = await words(p); check("value, then RAP, on one line", t === "icon 1,234,567 · RAP 987,654", t); check("the title says what it is", await line(p).getAttribute("title") === "Value and RAP from Rolimons. Opens Rolimons.");
    check("the whole line is a link to Rolimons in a new tab", await line(p).evaluate((a) => [a.href, a.target, a.rel].join()) === `https://www.rolimons.com/player/${THEM},_blank,noopener noreferrer`);
    check("the answer moved nothing of Roblox's", await still(p), await moves(p)); await shot(p, "worth-value");
    for (const width of [1440, 1000, 767, 390, 1280]) { await p.setViewportSize({ width, height: 900 }); await p.waitForTimeout(300); const s = await place(p); check(`window made ${width} px wide: directly under the @username`, directly(s), s); }
    await p.keyboard.press("Tab"); await line(p).focus(); await p.waitForTimeout(200);
    const ring = await line(p).evaluate((a) => { const s = getComputedStyle(a), cut = []; for (let e = a.parentElement; e !== document.body; e = e.parentElement) if (getComputedStyle(e).overflow !== "visible") cut.push(e.className); return { style: s.outlineStyle, reach: parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset), cut }; });
    check("the focus ring is whole and stays off the @username", ring.style === "solid" && ring.reach === 2 && !ring.cut.length, ring); await shot(p, "worth-focus");
    const [tab] = await Promise.all([b.ctx.waitForEvent("page"), p.keyboard.press("Enter")]); await tab.waitForLoadState(); check("Enter opens Rolimons", tab.url() === `https://www.rolimons.com/player/${THEM}`, tab.url()); await tab.close();
  });
  for (const width of WIDTHS) await part(`${width} px`, async () => {
    const p = await open(SMALL, { width }); await words(p);
    const s = await place(p); check(`${width} px: left edge of the name, directly under the @username, above the pills, on nothing`, directly(s), s); const whole = await fits(p); check(`${width} px: no number is cut`, !whole.cut, whole);
    check(`${width} px: nothing jumped from the first frame on`, await still(p), await moves(p)); await shot(p, `worth-${width}`);
    const than = await against(p); check(`${width} px: the name and the pills stand where they do without the line`, than.name === 0 && than.pills === 0, than);
  });
  await part("tags", async () => {
    await b.set({ "tags.profile": true });
    for (const width of WIDTHS) {
      const p = await open(SMALL, { width }); await p.locator("#rx-tags").getByRole("button", { name: "Category" }).waitFor(); await words(p);
      const s = await place(p); check(`${width} px, tags: under them, left edge of the name, above the pills, on nothing`, under(s), s);
      check(`${width} px, tags: nothing jumped from the first frame on`, await still(p), await moves(p)); await shot(p, `worth-tags-${width}`);
      const top = await p.evaluate(() => document.querySelector("h1").getBoundingClientRect().top - document.querySelector(".user-profile-header").getBoundingClientRect().top);
      const than = await against(p); check(`${width} px, tags: the name stays clear of the picture above, the pills at most ${width < 768 ? 31 : 0} px lower`, top >= 19 && than.name >= -1 && than.name <= (width < 768 ? 15.5 : 0) && than.pills <= (width < 768 ? 31 : 0), { top, ...than }); await p.close();
    }
    await put(b, { [`roxtra.tags.cats@${ME}`]: { defs: CATEGORIES, assign: { [THEM]: CATEGORIES.map((c) => c.id) }, titles: {} } }); await b.set({ "profile.usernameColor": true });
    for (const width of WIDTHS) {
      const p = await open(BIG, { width, name: LONG, badge: true }); await p.locator("#rx-tags").getByText("Building team").waitFor(); await p.locator("[data-rx=follows]").waitFor(); await words(p);
      const s = await place(p); check(`${width} px, long name, badge, colour, Follows you and four tags: on nothing`, under(s), s); await shot(p, `worth-all-${width}`); await p.close();
    }
    await b.set({ "tags.profile": false, "profile.usernameColor": false });
  });
  for (const width of [1280, 400]) await part(`long words ${width}`, async () => {
    const p = await open(HUGE, { name: LONG, width, light: true }); await words(p);
    const s = await place(p); check(`${width} px, light, long name: directly under the @username`, directly(s), s); check(`${width} px, long name: nothing jumped`, await still(p), await moves(p)); await shot(p, `worth-long-${width}`);
    const whole = await fits(p); check(`${width} px: both numbers stand there whole`, !whole.cut, whole);
    await p.setViewportSize({ width: 320, height: 900 }); await p.waitForTimeout(300); const small = await fits(p); check("320 px: words that do not fit end in …", small.cut && small.how === "ellipsis" && directly(await place(p)), { ...small, ...await place(p) });
  });
  await part("RAP only", async () => {
    let p = await open({ success: false }, { routes: { [`${INV}assets/collectibles*`]: own(1000, 2500) } }), t = await words(p); check("Rolimons doesn't know them: Roblox's RAP, never called value", t === "icon 3,500 RAP" && await line(p).getAttribute("title") === "RAP from Roblox. Opens Rolimons.", t); await shot(p, "worth-rap"); await p.close();
    p = await open({ success: true, value: 0, rap: 700 }); t = await words(p); check("Rolimons knows only the RAP", t === "icon 700 RAP" && await line(p).getAttribute("title") === "RAP from Rolimons. Opens Rolimons.", t); check("RAP only: directly under the @username", directly(await place(p)), await place(p)); await p.close();
    p = await open({ success: false }, { routes: { [`${INV}assets/collectibles*`]: (q) => q.url().includes("cursor=more") ? { status: 500 } : { json: { ...own(1000, 2500), nextPageCursor: "more" } } } }); t = await words(p); check("only a part of their Limiteds was counted: a + after the RAP", t === "icon 3,500+ RAP" && await line(p).getAttribute("title") === "RAP from Roblox. Opens Rolimons.", t); await p.close();
    p = await open({ success: false }, { routes: { [`${INV}assets/collectibles*`]: own(null) } }); await p.waitForTimeout(1500); check("Limiteds without a price: no line, not 0", !await line(p).isVisible()); await p.close();
  });
  for (const width of [1280, 400]) await part(`none ${width}`, async () => { const p = await open({ success: false }, { width, routes: { [`${INV}assets/collectibles*`]: own() } }), t = await words(p); check("no Limiteds: only these words, no icon and no 0", t === "No Limiteds", t); check(`${width} px, no Limiteds: directly under the @username`, directly(await place(p)), await place(p)); await shot(p, `worth-none-${width}`); });
  await part("private", async () => { const p = await open({ success: true, privacy_enabled: true, value: 5, rap: 5 }, { routes: { [`${INV}can-view-inventory`]: { canView: false } } }), t = await words(p); check("private: only these words, no icon and no number", t === "Limiteds are private", t); check("private: directly under the @username", directly(await place(p)), await place(p)); await shot(p, "worth-private"); });
  for (const width of [1280, 400]) await part(`no answer ${width}`, async () => { const p = await open(null, { width, routes: { [`${INV}assets/collectibles*`]: () => ({ status: 500 }) } }); await p.waitForTimeout(3000); check(`${width} px, no answer at all: no line, and nothing moved`, !await line(p).isVisible() && await still(p), await moves(p)); });
  await part("your own", async () => {
    const p = await open({ success: true, value: 9000, rap: 8000 }, { id: ME, routes: { [`https://users.roblox.com/v1/users/${ME}`]: { id: ME, name: "me", description: "" }, [`https://avatar.roblox.com/v1/users/${ME}/avatar`]: { assets: [], bodyColors: {} } } });
    check("on your own profile too", (await words(p)).startsWith("icon 9,000")); check("your own: directly under the @username", directly(await place(p)), await place(p)); const blur = () => line(p).evaluate((e) => getComputedStyle(e).filter); check("readable", await blur() === "none");
    await b.set({ "streamer.preset": "streaming" }); await until(p, "streamer mode hides it", async () => await blur() !== "none"); check("streamer mode: your amount is hidden", true); await b.set({ "streamer.preset": "off" });
    await b.set({ "profile.rolimons": false }); await until(p, "switched off", async () => await line(p).count() === 0); check("off: gone", await p.locator(SLOT).count() === 0);
  });
});
