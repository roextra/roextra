// Your other saved accounts in create.roblox.com's picker of you and your groups. The rows are drawn by our own page in a frame, so Roblox's
// page can't read them. Loaded when somebody opens the picker.
import { type Ctx, h } from "../../../core";
import { mount } from "../../../ui";
import { unzoom } from "../../../ui/window.shared";
import { tellWindow } from "../link";
import { connect } from "./frame";

/** `list` holds Roblox's rows. `shut` closes the picker. The result takes ours out. */
export function addAccounts(ctx: Ctx, list: HTMLElement, shut: () => void): () => void {
  const off = new AbortController(), frame = h("iframe", { title: "Your other accounts" }), host = h("div", { "data-rx-accounts": "" });
  mount(host, { closed: true, signal: off.signal, css: "iframe{display:block;width:100%;height:0;border:0;color-scheme:normal}" }).box.append(frame);
  const inside = connect(frame, off.signal, {
    beat: () => { unzoom(host, frame); },
    close: () => { end(); shut(); },
    height: (px) => { frame.style.height = `${Math.min(Math.max(px, 0), 600)}px`; },
  });
  const out = ctx.place(host, { at: list, where: "last" });
  const end = () => { if (off.signal.aborted) return; off.abort(); void out(); void tellWindow(false); };
  void inside.start(list, "&v=rows").then((ok) => { if (!ok) end(); });
  return end;
}
