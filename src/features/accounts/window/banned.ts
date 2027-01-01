import { h, type Ctx } from "../../../core";
import { button, enter, mount } from "../../../ui";
import { nextMenuIndex } from "../../settings-ui/public";

const DIALOG_MENU = "[role=dialog] button[aria-haspopup=dialog][data-state=open]";

/** `open` opens the window. The result closes it. */
export function wayBack(ctx: Ctx, open: (back: HTMLElement | null, closed: () => void) => () => void): () => void {
  let shut: (() => void) | null = null;
  const show = (back: HTMLElement) => { shut ??= open(back, () => { shut = null; }); };
  const host = h("div", { style: { width: "fit-content", margin: "24px auto" } });
  mount(host, { signal: ctx.signal }).box.append(button({ label: "Switch account", onPress: () => show(host) }).el);
  void ctx.place(host, { at: () => document.querySelector("#content") ?? document.body, where: "last" });
  void enter(host, { from: "fade" });
  ctx.each("#navbar-settings", () => { host.hidden = true; return () => { host.hidden = false; }; });
  ctx.each("[role=menu]", (menu) => {
    const trigger = [...document.querySelectorAll<HTMLElement>(DIALOG_MENU)].find((b) => document.getElementById(b.getAttribute("aria-controls") ?? "")?.contains(menu));
    const logOut = [...menu.querySelectorAll<HTMLElement>("button[role=menuitem]")].at(-1);
    if (!trigger || !logOut) return;
    const item = logOut.cloneNode(true) as HTMLElement, label = [...item.querySelectorAll("*")].find((x) => !x.childElementCount && x.textContent?.trim());
    if (!label) return;
    label.textContent = "Switch accounts";
    for (const a of ["id", "data-highlighted", "aria-labelledby"]) item.removeAttribute(a);
    item.setAttribute("data-rx-switch", "");
    const off = new AbortController(), { signal } = off;
    ctx.on(item, "click", (e) => {
      if (!e.isTrusted) return;
      trigger.click();
      ctx.after(30, () => show(trigger));
    }, { signal });
    ctx.on(menu, "keydown", (e) => {
      const items = [...menu.querySelectorAll<HTMLElement>("[role=menuitem]")], next = nextMenuIndex(items.length, items.findIndex((x) => x.contains(document.activeElement)), e.key);
      if (next === null) return;
      e.preventDefault(); e.stopPropagation();
      items[next]!.focus();
    }, { capture: true, signal });
    logOut.before(item);
    return () => { off.abort(); item.remove(); };
  });
  const close = () => shut?.();
  ctx.undo(close);
  return close;
}
