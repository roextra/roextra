// "Switch account" under Roblox's notice for a banned account. That page has no gear menu, so nothing on it leads back to your other accounts,
// and nothing saves the one you just logged in to.
import { h, type Ctx } from "../../../core";
import { button, enter, mount } from "../../../ui";

/** `open` opens the window. The result closes it. */
export function wayBack(ctx: Ctx, open: (back: HTMLElement | null, closed: () => void) => () => void): () => void {
  let shut: (() => void) | null = null;
  const host = h("div", { style: { width: "fit-content", margin: "24px auto" } });
  mount(host, { signal: ctx.signal }).box.append(button({ label: "Switch account", onPress: () => { shut ??= open(host, () => { shut = null; }); } }).el);
  void ctx.place(host, { at: () => document.querySelector("#content") ?? document.body, where: "last" });
  void enter(host, { from: "fade" });
  ctx.each("#navbar-settings", () => { host.hidden = true; return () => { host.hidden = false; }; }); // the menu has it after all
  const close = () => shut?.();
  ctx.undo(close);
  return close;
}
