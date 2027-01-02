import { hat, head, limited, ME, routes, run, until } from "./world.mjs";

const fact = (label, value) => `<div class="clearfix item-info-row-container"><div class="row-label">${label}</div><span class="text">${value}</span></div>`;
const robloxPage = (resale = "") => `${head(ME)}<body class="rbx-body dark-theme"><style>.item-name-container,.item-details-section{width:526px;float:right}.item-info-row-container{display:flex}.row-label{min-width:150px}</style>
  <div id="content" style="max-width:1154px;margin:auto"><div id="item-details-container"><div class="content"><div class="page-content" style="max-width:970px;margin:auto"><div>
    <div class="clearfix">
      <div id="item-thumbnail-container-frontend"><div class="item-details-thumbnail-container"><div class="thumbnail-holder"><span class="thumbnail-2d-container"><img alt=""></span></div></div></div>
      <div id="item-info-container-frontend"><div class="item-details-info-content">
        <div class="item-name-container"><div class="left"><div class="item-details-name-row"><h1>Blue hat</h1></div><div class="item-details-creator-container">By Maker</div></div><div class="right"><button>Cart</button></div></div>
        <div id="item-details" class="item-details-section"><div class="price-row-container"><div class="item-info-row-container"><div class="row-label price-label">Price</div><div class="price-info row-content"><div class="item-price-value"><span class="text-robux-lg">100</span></div><div class="item-purchase-btns-container"><div class="btn-container"><button>Buy</button></div><div class="btn-container"><button>Add to cart</button></div></div></div></div></div>
          ${fact("Tradable", "No")}${fact("Created", "Dec 5, 2025")}</div></div></div>
      <div id="favorites-button"><div>Star</div></div><div id="item-report-button-frontend"><button>Report</button></div>
    </div><br>
    <div id="asset-resale-data-container" data-is-bundle="false" data-asset-type="8">${resale}</div>
    <div id="item-list-container-recommendations"><div class="item-list-cards"><div class="item-list-item-card">One</div></div></div>
  </div></div></div></div></div></body></html>`;
const places = (page) => page.evaluate(() => Object.fromEntries(Object.entries({ picture: ".item-details-thumbnail-container", title: "h1", buy: ".btn-container button", cart: ".btn-container~.btn-container button", card: "#rx-item", chart: "#asset-resale-data-container", more: "#item-list-container-recommendations", tradable: ".price-row-container~.item-info-row-container", created: ".price-row-container~.item-info-row-container~.item-info-row-container" }).map(([k, s]) => { const r = document.querySelector(s).getBoundingClientRect(); return [k, { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }]; })));
const besidePicture = (p) => p.card.left > p.picture.right && p.card.top > p.buy.bottom;

await run("showroom", { "item.attributes": false }, async (b, check) => {
  const page = await b.page("/catalog/5/Blue-hat", robloxPage(), routes(hat, { "https://thumbnails.roblox.com/v1/assets?*": async (q) => ({ json: { data: [{ targetId: 5, state: "Completed", imageUrl: `https://tr.rbxcdn.com/${new URL(q.url()).searchParams.get("size")}` }] } }) }));
  await page.setViewportSize({ width: 1440, height: 900 }); await page.locator("#rx-item").getByText("Price floor").first().waitFor();
  let at = await places(page);
  check("one big picture, everything else beside it", at.picture.width > 600 && at.picture.height > 600 && at.title.left > at.picture.right && at.buy.left > at.picture.right && besidePicture(at), at);
  check("Buy and Add to cart stand side by side, Buy is the wide one", at.cart.left > at.buy.right && Math.abs(at.cart.top - at.buy.top) < 2 && at.buy.width > at.cart.width, at);
  check("short facts share a line", Math.abs(at.tradable.top - at.created.top) < 2, at);
  check("the recommendations come after both columns", at.more.top > at.picture.bottom && at.more.top > at.card.bottom && at.more.left <= at.picture.left + 1, at);
  check("the picture is asked for as sharp as it is shown", await until(page, "sharp", () => page.locator(".thumbnail-holder img").getAttribute("srcset")) === "https://tr.rbxcdn.com/700x700");
  await page.evaluate(() => { document.querySelector("#item-list-container-recommendations").style.height = "3000px"; scrollTo(0, 1500); });
  at = await places(page); check("scrolled down, the picture stays above the recommendations", at.picture.bottom <= at.more.top + 1, at);
  await page.evaluate(() => scrollTo(0, 0));
  check("it never makes the page wider than the window", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  await b.set({ "items.showroom": false }); await until(page, "Roblox's own layout", async () => !besidePicture(await places(page)));
  check("off, live: Roblox's layout and picture are back", await page.locator(".thumbnail-holder img").getAttribute("srcset") === null);
  await b.set({ "items.showroom": true }); await until(page, "the showroom", async () => besidePicture(await places(page))); check("on again, live", true);
  await page.setViewportSize({ width: 800, height: 900 }); at = await places(page); check("a narrow window keeps Roblox's layout", at.card.left <= at.picture.left && at.card.top > at.picture.bottom, at);
  await page.close();

  const rare = await b.page("/catalog/5/Blue-hat", robloxPage('<div id="price-chart" style="height:200px">chart</div><div><h2>Resellers</h2></div>'), routes(limited));
  await rare.setViewportSize({ width: 1440, height: 900 }); await rare.locator("#rx-item").getByText("Market insights").waitFor();
  at = await places(rare); check("a Limited: the market part is beside the picture, Roblox's chart below both", besidePicture(at) && at.chart.top > at.picture.bottom && at.chart.top >= at.card.bottom, at);
  await b.set({ "items.showroom": false }); await until(rare, "the card under the chart", () => rare.evaluate(() => document.querySelector("#rx-item").previousElementSibling?.id === "price-chart")); check("off, live: the card moves back under the chart", true);
  await rare.close();
});
