import { readPage, type PageName } from "../../../core/pages";
import { isConfigurePath } from "../../communities/public";
import { assetOnPage, cardItem, historyPlace, storeAsset } from "../../items/public";

export type PageSwitch = { readonly id: string; readonly title: string; readonly pages: readonly PageName[] };

/** Feature gates give the page. A few features only run on one part of it. */
export function switchesFor(url: string, all: readonly PageSwitch[]): PageSwitch[] {
  if (!URL.canParse(url)) return [];
  const u = new URL(url);
  if (u.protocol !== "https:" || (u.host !== "www.roblox.com" && u.host !== "create.roblox.com")) return [];
  const { name, path, id } = readPage(u);
  if ((name === "item" || name === "bundle") && !cardItem(path)) return [];
  return all.filter((o) => {
    if (!o.pages.includes(name)) return false;
    if (name === "create") return o.id === "item.assetTools" ? !!(assetOnPage(path) || historyPlace(u.pathname)) : !!storeAsset(path);
    if (name === "communities") {
      if (isConfigurePath(path)) return o.id === "groups.configTools";
      return o.id !== "groups.configTools" && (!!id || ["groups.listTools", "groups.folders", "groups.pendingRequests", "groups.bulkLeave"].includes(o.id));
    }
    if (o.id === "servers.privateBulk") return /private-?servers/i.test(u.hash) && !/other/i.test(u.hash);
    if (o.id === "inventory.bulkBadges") return /\/inventory(?:\/|$)/i.test(path) && /^#!\/badges(?:[/?]|$)/i.test(u.hash);
    if (o.id === "hide.ignoreAll") return /^\/users\/friends/i.test(path);
    if (o.id === "ui.hideRobuxBonus") return path.startsWith("/upgrades/robux");
    return true;
  });
}
