import type { Editor } from "./app";

/** Keep menus out of the initial frame. The editor can close or replace the card while loading. */
export function withMenu(e: Editor, anchor: HTMLElement, show: (menu: typeof import("../../../../ui/menu")) => void): void {
  void import("../../../../ui/menu").then((menu) => {
    if (anchor.isConnected && !e.ctx.signal.aborted) show(menu);
  }).catch((x: unknown) => e.oops("The menu couldn't open.", x));
}
