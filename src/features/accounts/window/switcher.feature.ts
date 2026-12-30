// Roblox's "Switch Accounts" opens RoExtra's switcher (window.ts). This small part comes with the page and not on hover: a fast click came before
// it then, and opened Roblox's. If the window can't load, Roblox's own opens after all.
import type { Feature, Start } from "../../../core";
import { gate } from "./gate";

export const feature: Feature = { on: "accounts.enabled", pages: "*", when: { near: "body" } }; // short: this line is part of every page. Not "#header": a banned account's notice may have none

export const start: Start = (ctx) => {
  if (chrome.extension?.inIncognitoContext) return; // saved accounts belong to normal windows
  const load = async () => {
    // Check for setup or recovery without bringing saved logins into the page.
    const local = chrome.storage.local, keys = ["rx.accounts", "rx.accounts.restore"];
    const ready = local.getBytesInUse ? await local.getBytesInUse(keys) : (await local.getKeys()).some((k) => keys.includes(k));
    return ready ? (await import("./window")).open : null;
  };
  let shut = gate(ctx, load); // loads only after a press
  if (/^\/not-approved\b/i.test(ctx.page.path)) void Promise.all([load(), import("./banned")]).then(([open, m]) => {
    if (!open || ctx.signal.aborted) return;
    const gear = shut, own = m.wayBack(ctx, open);
    shut = () => { gear(); own(); };
  });
  ctx.each("#rx-acct-switcher", () => () => shut()); // the page threw the window out: it is over, and the worker forgets it
};
