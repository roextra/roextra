// The same switcher on create.roblox.com: behind "Switch accounts" in the profile menu, and your other accounts in the picker of you and your groups.
// A feature of its own: "*" means www.roblox.com only.
import type { Feature, Start } from "../../../core";
import { gate } from "./gate";
import { isSetUp, load } from "./load";

export const feature: Feature = { on: "accounts.enabled", pages: ["create"], when: { near: "body" } };
export const start: Start = (ctx) => {
  if (chrome.extension?.inIncognitoContext) return; // saved accounts belong to normal windows
  const shut = gate(ctx, load);
  ctx.each("#rx-acct-switcher", () => () => shut());
  // only for a picker the user opened: a page script could open it by itself, under the cursor
  let pressed = -Infinity;
  for (const type of ["pointerdown", "keydown"]) ctx.on(window, type, (e) => { if (e.isTrusted && e.target instanceof Element && e.target.closest("button[aria-haspopup=dialog]")) pressed = performance.now(); }, { capture: true });
  ctx.each<HTMLElement>("[role=menu]:has(>div [role=menuitemcheckbox])", (menu) => {
    const list = menu.querySelector("[role=menuitemcheckbox]")?.parentElement?.parentElement, button = () => document.querySelector<HTMLElement>(`button[aria-controls="${CSS.escape(menu.closest("[role=dialog]")?.id || "-")}"][data-state=open]`);
    if (!list || !menu.contains(list) || performance.now() - pressed > 3000) return;
    let gone = false, end = () => {};
    void isSetUp().then(async (ready) => {
      if (!ready) return;
      const { addAccounts } = await import("./picker");
      if (!gone) end = addAccounts(ctx, list, () => button()?.click());
    }, () => {});
    return () => { gone = true; end(); };
  });
};
