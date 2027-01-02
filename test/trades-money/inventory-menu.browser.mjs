import { choose, press } from "./steps.mjs";
import { html, ME, run, shot, until, usual } from "./world.mjs";

const routes = { "https://inventory.roblox.com/v1/users/*/can-view-inventory": { canView: true },
  "https://inventory.roblox.com/v1/users/*/assets/collectibles*": { data: [], nextPageCursor: null },
  "https://inventory.roblox.com/v2/users/*/inventory/*": { data: [], nextPageCursor: null }, ...usual };
const FOLDED = ["Limiteds", "Accessories", "Clothing", "Classic clothing", "Makeup", "Emotes and animations", "Other"];

await run("the grouped category menu", {}, async (b, check, step) => {
  const page = await b.page(`/users/${ME}/inventory`, html("<h1>me's Inventory</h1>"), routes);
  await page.getByRole("button", { name: "Browse inventory" }).click();
  const d = page.getByRole("dialog", { name: "Browse inventory" }), button = d.getByRole("button", { name: /^Category/ });
  const tree = page.getByRole("tree", { name: "Category" }), rows = tree.getByRole("treeitem"), row = (name) => tree.getByRole("treeitem", { name });
  const texts = async () => (await rows.allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
  const at = () => tree.evaluate((e) => e.getRootNode().activeElement?.querySelector(".k-tx")?.textContent);
  const open = async () => { await press(button); await tree.waitFor(); await page.waitForTimeout(300); }, close = async () => { await page.keyboard.press("Escape"); await tree.waitFor({ state: "detached" }); };

  await step("folded", async () => {
    await open();
    check("one row per group, and no group name beside an item", (await texts()).join() === FOLDED.join(), await texts());
    await close(); check("Escape gives the focus back", await button.evaluate((e) => e.getRootNode().activeElement === e));
  });
  await step("keys", async () => {
    await page.keyboard.press("ArrowDown"); await tree.waitFor();
    for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowDown");
    check("the arrows go from group to group", await at() === "Makeup", await at());
    await page.keyboard.press("ArrowRight"); check("Right opens the group and stays on it", await at() === "Makeup" && await row("Makeup").first().getAttribute("aria-expanded") === "true");
    await page.keyboard.press("ArrowDown"); const first = await at(); check("Down reaches its items", first === "Faces (makeup)", first);
    await page.keyboard.press("ArrowLeft"); check("Left folds it and goes back to its row", await at() === "Makeup" && await rows.count() === FOLDED.length, await at());
    await page.keyboard.type("badg"); check("letters reach an item in a folded group", await at() === "Badges" && await row("Badges").isVisible(), await at());
    await page.keyboard.press("Enter"); await tree.waitFor({ state: "detached" });
    check("Enter picks it, and the button names it", await button.innerText().then((t) => /Category\s+Badges/.test(t)), await button.innerText());
  });
  await step("the chosen item", async () => {
    await choose(page, d, /^Category/, "Face accessories"); await open(); await shot(page, "inventory-menu");
    check("its group is open, and it is ticked", await row("Face accessories").first().getAttribute("aria-selected") === "true" && await row(/^Accessories/).getAttribute("aria-expanded") === "true" && await at() === "Face accessories");
    await press(row(/^Clothing/)); await shot(page, "inventory-menu-folded");
    check("one group is open at a time", await tree.locator("[aria-expanded=true]").count() === 1);
    check("its folded group says its name", (await texts()).includes("Accessories Face accessories"), await texts());
    await close();
  });
  for (const [width, height] of [[1440, 900], [620, 900], [620, 560]]) await step(`${width} x ${height}`, async () => {
    await page.setViewportSize({ width, height }); await page.waitForTimeout(300); await open();
    const spots = [], out = [];
    for (const name of FOLDED.slice(1)) {
      if (await row(new RegExp(`^${name}`)).getAttribute("aria-expanded") === "false") await press(row(new RegExp(`^${name}`)));
      await page.waitForTimeout(450);
      const menu = await tree.boundingBox(), room = await d.locator(".k-wn").boundingBox(), head = await row(new RegExp(`^${name}`)).boundingBox();
      spots.push([menu.x, menu.y, menu.width].join()); if (menu.y < room.y || menu.y + menu.height > Math.min(height, room.y + room.height) || head.y < menu.y || head.y + head.height > menu.y + menu.height) out.push([name, menu, room, head]);
    }
    check("the menu stays inside the window, with the pressed group in view", !out.length, out); check("it stays where it is, and as wide", new Set(spots).size === 1, spots);
    await close();
  });
  await until(page, "nothing left open", async () => await tree.count() === 0);
});
