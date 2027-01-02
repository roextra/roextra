import { answer, steps } from "../discover-chat/world.mjs";
import { checker, soon } from "../servers/mock.mjs";
import { ME, openEditorPage, ready, robloxShown } from "./mocks.mjs";

const DOT = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const { check, end } = checker(), b = await openEditorPage({ outfits: [{ id: 2001, name: "Beach look" }] }, { "avatar.rotator": true, "avatar.outfitPerGame": true });
let page, f;
const step = steps(check, () => page);
const stored = (key) => b.worker.evaluate((k) => chrome.storage.local.get(k).then((v) => v[k] ?? null), key), put = (items) => b.worker.evaluate((v) => chrome.storage.local.set(v), items);
const avatar = (name, date, over = {}) => ({ name, id: date, date, image: DOT, buffer: "AAAA", bg: 0, ...over });
const names = async () => ((await stored("localOutfits")) ?? []).map((x) => x.name ?? "?"), settles = (read, ok, ms = 8000) => soon(read, ok, ms);
const card = (on, name) => on.locator(".it").getByText(name, { exact: true });
const onDevice = async (on) => { await on.getByRole("tab", { name: "Avatars" }).click(); await on.getByRole("button", { name: "On this device", exact: true }).click(); await on.getByRole("button", { name: /Keep this avatar/ }).waitFor(); };
const pick = async (name, item) => { await f.getByRole("button", { name: `More for ${name}` }).click(); await f.getByRole("menuitem", { name: item, exact: true }).click(); };
const fill = async (name, press) => { const d = f.getByRole("dialog"); await d.getByRole("textbox").fill(name); await page.waitForTimeout(500); await d.getByRole("button", { name: press, exact: true }).click(); };
const shut = async () => { for (let i = 0; i < 5 && await f.locator("dialog[open], [role=dialog], [role=alertdialog]").count(); i++) { await page.keyboard.press("Escape"); await page.waitForTimeout(500); } };
const pour = (on, name, date) => on.locator('input[type="file"][accept^=".json"]').setInputFiles({ name: "localOutfits.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify([avatar(name, date)])) });
const openTool = async (name) => { await f.getByRole("button", { name: "Tools", exact: true }).first().click(); await f.getByRole("button", { name, exact: true }).click(); await f.getByRole("heading", { name, exact: true }).waitFor(); };

try {
  const s = await b.ctx.newPage(); await s.goto("chrome://settings/cookies");
  check("third-party cookies are blocked", await s.evaluate(() => new Promise((ok) => chrome.settingsPrivate.setPref("profile.cookie_controls_mode", 1, "", ok))) === true); await s.close();
  page = await b.open(); f = await ready(page);
  const lock = await f.evaluate(() => navigator.locks.request("x", () => "given").catch((e) => e.name));
  check("so the browser refuses the editor a lock", lock === "SecurityError", lock);

  await step("unsaved changes", async () => {
    await put({ "rxav.recovery-outfit": { ...avatar("Recovery", 5), creator: 999 } });
    await f.getByRole("button", { name: /^Red Fedora/ }).and(f.locator(".main")).click(); await f.getByText("1 change not saved").waitFor();
    check("a copy of them is kept on this computer", !!(await settles(() => stored(`rxav.recovery-outfit@${ME}`), Boolean))?.buffer && !!(await stored(`rxav.recovery-base@${ME}`))?.buffer);
    check("another account's old copy stays where it is", (await stored("rxav.recovery-outfit"))?.creator === 999);
    await page.close({ runBeforeUnload: false }); page = await b.open(); f = await ready(page);
    const offer = f.getByText("Last time you left 1 unsaved change"), offered = await offer.waitFor({ timeout: 10_000 }).then(() => true, () => false);
    check("they are offered the next time", offered);
    if (!offered) await f.getByRole("button", { name: /^Red Fedora/ }).and(f.locator(".main")).click(); else await f.getByRole("button", { name: "Bring back" }).click();
    check("and come back", await f.getByText("1 change not saved").waitFor().then(() => offered, () => false));
  });
  await step("On this device", async () => {
    await onDevice(f); await f.getByRole("button", { name: /Keep this avatar/ }).click(); await fill("Mine", "Keep");
    check("Keep", (await settles(names, (n) => n.includes("Mine"))).join() === "Mine", await names()); await shut();
    await put({ localOutfits: [avatar("Seeded", 7), { from: "a newer version" }] }); await card(f, "Seeded").waitFor();
    await pick("Seeded", "Rename"); await fill("Renamed", "Rename");
    check("Rename", (await settles(names, (n) => n.includes("Renamed"))).join() === "Renamed,?", await names()); await shut();
    const now = (await names())[0]; await card(f, now).waitFor();
    await pick(now, "Replace with this avatar"); await answer(f.getByRole("alertdialog"), "Replace");
    check("Replace", (await settles(() => stored("localOutfits"), (l) => l[0].buffer !== "AAAA"))[0].buffer.length > 4);
    await pick(now, "Delete"); await answer(f.getByRole("alertdialog"), "Delete");
    const left = await settles(names, (n) => n.length === 1); check("Delete", left.join() === "?", left);
    if (left.length === 1) { await f.getByRole("button", { name: "Undo", exact: true }).click(); await settles(names, (n) => n.length === 2); }
    check("and Undo puts it back in its place", left.length === 1 && (await names()).join() === `${now},?`, await names());
    await pour(f, "From a file", 8); check("Import", (await settles(names, (n) => n.length === 3)).join() === `${now},?,From a file`, await names());
  });
  await step("outfits by themselves", async () => {
    await openTool("Outfit rotator"); await f.getByRole("button", { name: "Beach look", exact: true }).click({ timeout: 8000 }).catch(() => {});
    const rotator = await settles(() => stored(`roxtra.outfitRotator@${ME}`), Boolean); check("the rotator keeps its outfits", rotator?.outfitIds?.join() === "2001", rotator);
    await f.getByRole("button", { name: "All tools", exact: true }).click(); await f.getByRole("button", { name: "Outfits per game", exact: true }).click();
    await f.getByRole("textbox", { name: /place ID of a game/ }).fill("1818"); await f.getByRole("button", { name: "Add game", exact: true }).click();
    await f.getByRole("button", { name: /Any body type/ }).click({ timeout: 8000 }).catch(() => {}); await f.getByRole("option", { name: "Beach look" }).click({ timeout: 4000 }).catch(() => {});
    const games = await settles(() => stored(`roxtra.gameOutfits@${ME}`), Boolean); check("and so does a game", games?.["1818"]?.default === 2001, games);
    await f.getByRole("button", { name: "Back to your items" }).click();
  });
  await step("two editors", async () => {
    await put({ localOutfits: [] }); const other = await b.open(), g = await ready(other); await onDevice(f); await onDevice(g);
    const want = [];
    for (let i = 0; i < 12; i++) {
      const pair = [`left ${i}`, `right ${i}`]; want.push(...pair);
      await Promise.all([pour(f, pair[0], 1000 + i), pour(g, pair[1], 2000 + i)]);
      await soon(names, (n) => pair.every((x) => n.includes(x)), 1500);
    }
    const got = await settles(names, (n) => n.length === want.length); check("24 avatars written by two of them at the same time are all there", want.every((n) => got.includes(n)) && got.length === want.length, got);
    await other.close({ runBeforeUnload: false });
  });
  await step("Use Roblox's editor", async () => {
    await page.bringToFront(); await f.getByRole("button", { name: "Settings", exact: true }).first().click(); await f.getByRole("button", { name: "Use Roblox's editor", exact: true }).click(); await page.waitForTimeout(1500);
    await f.getByRole("button", { name: "Leave", exact: true }).click();
    check("leaves, with changes that are not saved", await settles(() => robloxShown(page), Boolean)); check("which are still kept", !!await stored(`rxav.recovery-outfit@${ME}`));
  });
  check("nothing was sent to Roblox", b.w.sent.length === 0, b.w.sent); check("no errors on the page", b.errors.length === 0, b.errors);
} catch (e) { check("ran to its end", false, String(e?.stack ?? e)); } finally { await b.close(); }
end();
