import path from "node:path";
import { noWindow, press, run, sameAs, until } from "./kit.mjs";
import { GID, routes, storePage } from "./mocks.mjs";

const TAX = { Accessories: "wNYJso48d1XnhMyFWT3oX3", Shirts: "2a2rf9qyeTd8W5iegK2Prc", Pants: "49cFNAJWuwiJJVUSADG6DR", Head: "thukPQUFe5EHxRrtsgq43u", Neck: "tvckLAbtDAGwF9Y2sph2Ce" };
const made = (from, n, name, assetType, taxonomy, price = 5) => Array.from({ length: n }, (_, i) => ({ id: from + i, itemType: "Asset", assetType, name: `${name} ${i + 1}`, price, taxonomy: [{ taxonomyId: taxonomy, taxonomyName: name }] }));
const SHIRTS = made(1000, 60, "Shirt", 11, TAX.Shirts), HEADS = made(2000, 9, "Cap", 8, TAX.Head, 105), NECKS = made(3000, 5, "Chain", 43, TAX.Neck, 0), SMALL = [...SHIRTS, ...HEADS, ...NECKS];
const LIST = "https://catalog.roblox.com/v2/search/items/details*", PROBE = "https://catalog.roblox.com/v1/search/items/details*", at = `/communities/${GID}/x#!/store`;
const pictures = { "https://thumbnails.roblox.com/v1/assets*": (q) => ({ json: { data: new URL(q.url()).searchParams.get("assetIds").split(",").map((id) => ({ targetId: Number(id), state: "Completed", imageUrl: `https://tr.rbxcdn.com/${id}.svg` })) } }) };
const drawn = () => ({ headers: { "content-type": "image/svg+xml" }, body: `<svg xmlns="http://www.w3.org/2000/svg" width="150" height="150"><circle cx="75" cy="75" r="40" fill="#4a6fa5"/></svg>` });

await run("store", {}, async (b, check, step) => {
  const same = sameAs(check), asked = [];
  const world = (over) => ({ ...pictures, "https://tr.rbxcdn.com/*": drawn, ...over, ...routes() });
  const small = world({ [LIST]: (q) => { asked.push(q.url()); return { json: { data: SMALL, nextPageCursor: null } }; } });
  const kinds = (p) => p.getByRole("toolbar", { name: "Item types" }), parts = (p) => p.getByRole("toolbar", { name: "Narrower types" }), tab = (row, name) => row.getByRole("button", { name });
  const cards = (p) => p.locator(".rx-store .item-card a"), roblox = (p) => p.locator("group-store-item").first();
  const names = (row) => row.getByRole("button").evaluateAll((l) => l.map((e) => e.textContent.replace(/(\d+) \1$/, "$1").replace(/(\D)(\d+)\2$/, "$1$2").trim()));
  const shot = async (p, name) => { if (process.env.SHOTS) { await p.waitForTimeout(500); await p.screenshot({ path: path.join(process.env.SHOTS, `store-${name}.png`) }); } };
  const page = await b.page(at, storePage, small);

  await step("a small store", async () => {
    await kinds(page).waitFor();
    same("its types, with how many", await names(kinds(page)), ["All", "Accessories 14", "Shirts 60"]);
    check("Roblox's list stays until a press", await roblox(page).isVisible() && await cards(page).count() === 0);
    check("one request for the whole store", asked.length === 1, asked); await shot(page, "all");
  });
  await step("a type", async () => {
    await press(tab(kinds(page), /^Shirts/)); await until("its items", async () => await cards(page).count() === 48);
    check("Roblox's list and its pager are away", !await roblox(page).isVisible() && !await page.locator(".pager-holder").isVisible());
    check("the pressed one says so", await tab(kinds(page), /^Shirts/).getAttribute("aria-pressed") === "true" && await tab(kinds(page), "All").getAttribute("aria-pressed") === "false");
    const first = cards(page).first(); same("a card like Roblox's", [await first.getAttribute("href"), (await first.innerText()).trim().split(/\s*\n\s*/)], ["/catalog/1000/Shirt-1", ["Shirt 1", "5"]]);
    await until("its picture", () => first.locator("img").evaluate((i) => i.complete && i.naturalWidth > 0)); await shot(page, "shirts");
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await until("the rest on scrolling", async () => await cards(page).count() === 60);
    check("without another request", asked.length === 1, asked); check("no second row for one kind", !await parts(page).isVisible());
  });
  await step("parts of a type", async () => {
    await page.evaluate(() => scrollTo(0, 0)); await press(tab(kinds(page), /^Accessories/)); await until("its items", async () => await cards(page).count() === 14);
    same("the parts", await names(parts(page)), ["All", "Head 9", "Neck 5"]);
    await press(tab(parts(page), /^Neck/)); await until("only necks", async () => await cards(page).count() === 5);
    check("free says Free", (await cards(page).first().innerText()).includes("Free")); await shot(page, "neck");
  });
  await step("keyboard", async () => {
    await tab(kinds(page), /^Shirts/).focus(); await page.keyboard.press("Enter"); await until("Enter picks", async () => await cards(page).count() === 48);
    check("the focus stays", await page.evaluate(() => document.activeElement?.shadowRoot?.activeElement?.textContent.startsWith("Shirts")));
  });
  await step("All again", async () => {
    await press(tab(kinds(page), "All")); check("Roblox's list is back, ours is empty", await roblox(page).isVisible() && await cards(page).count() === 0);
  });
  await step("another tab of the page and back", async () => {
    await press(tab(kinds(page), /^Shirts/)); await until("its items", async () => await cards(page).count() === 48);
    await page.evaluate(() => { const s = document.querySelector("group-store"); window.__store = s.innerHTML; s.innerHTML = ""; });
    await page.waitForTimeout(300);
    await page.evaluate(() => { document.querySelector("group-store").innerHTML = '<div class="group-store tab-content"><div class="container-header"><h2>Store</h2></div><ul class="hlist item-cards-stackable"><group-store-item><li class="list-item item-card"><a class="item-card-container" href="/catalog/1/a">One</a></li></group-store-item></ul><div class="pager-holder">Page 1</div></div>'; });
    await kinds(page).waitFor(); check("one bar, on All", await kinds(page).count() === 1 && await tab(kinds(page), "All").getAttribute("aria-pressed") === "true" && await roblox(page).isVisible());
  });
  await step("switched off", async () => {
    await press(tab(kinds(page), /^Shirts/)); await until("its items", async () => await cards(page).count() === 48);
    await b.set({ "groups.storeTabs": false }); await until("all gone", async () => await kinds(page).count() === 0 && await page.locator(".rx-store,[data-rx-store]").count() === 0);
    check("Roblox's list is back", await roblox(page).isVisible()); await b.set({ "groups.storeTabs": true });
  });

  await step("a big store", async () => {
    const seen = [], looked = []; let broken = true;
    const big = await b.page(at, storePage, world({
      [LIST]: (q) => { const u = new URL(q.url()).searchParams, kind = u.get("taxonomy"), cursor = u.get("cursor"); seen.push(`${kind ?? "all"} ${cursor ?? ""}`.trim());
        if (kind === TAX.Pants && broken) return { status: 400, json: { errors: [] } };
        if (kind === TAX.Pants) return { json: { data: cursor ? made(5100, 30, "Jeans", 12, TAX.Pants) : made(5000, 50, "Pants", 12, TAX.Pants), nextPageCursor: cursor ? null : "two" } };
        return { json: { data: SHIRTS, nextPageCursor: "more" } }; },
      [PROBE]: (q) => { const u = new URL(q.url()).searchParams, what = u.get("subcategory") ?? u.get("category"); looked.push(what); return what === "Body" ? { status: 500, json: {} } : { json: { data: what === "ClassicPants" ? made(5000, 30, "Pants", 12, TAX.Pants) : [], nextPageCursor: null } }; },
    }));
    await kinds(big).waitFor();
    same("what it sells, without numbers nobody knows; a type that could not be checked is offered", await names(kinds(big)), ["All", "Shirts", "Pants", "Hair & body"]);
    same("each missing type looked up once", [...new Set(looked)].sort(), ["Accessories", "Body", "ClassicPants", "ClassicTShirts", "Clothing"]);
    await press(tab(kinds(big), "Pants")); await big.getByRole("button", { name: "Try again" }).waitFor(); await shot(big, "failed"); check("no empty cards stay", await big.locator(".rx-store .item-card").count() === 0);
    broken = false; await press(big.getByRole("button", { name: "Try again" })); await until("after Try again", async () => await cards(big).count() === 48);
    await big.evaluate(() => scrollTo(0, document.body.scrollHeight)); await until("the next page on scrolling", async () => await cards(big).count() === 80);
    same("its two pages", seen.filter((s) => s.startsWith(TAX.Pants)).slice(-2), [TAX.Pants, `${TAX.Pants} two`]);
  });
  await step("Roblox's items come later", async () => {
    const slow = await b.page(at, storePage.replace(/<group-store-item>.*<\/group-store-item>/s, "").replace('<ul class="hlist', '<div class="spinner" style="height:200px"></div><ul class="hlist'), small), top = () => kinds(slow).evaluate((e) => e.getBoundingClientRect().top);
    await kinds(slow).waitFor(); const before = await top();
    await slow.evaluate(() => { document.querySelector(".spinner").style.display = "none"; document.querySelector(".group-store>ul:not(.rx-store)").innerHTML = '<group-store-item><li class="list-item item-card"><a class="item-card-container" href="/catalog/1/a">One</a></li></group-store-item>'; });
    await roblox(slow).waitFor(); same("the tabs stand still, so a press never lands on an item", await top(), before);
  });
  await step("nothing to split", async () => {
    const one = await b.page(at, storePage, world({ [LIST]: { data: SHIRTS, nextPageCursor: null } })); await one.waitForTimeout(1200);
    check("no bar", await kinds(one).count() === 0 && await roblox(one).isVisible());
  });
  await noWindow(page);
});
