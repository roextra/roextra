// The switcher's window: our own page in a frame (frame.ts). This file holds no account data and can't ask for any. Loaded when somebody opens it.
import { h } from "../../../core";
import { failed, skeleton } from "../../../ui/flow.shared";
import { openDialog, unzoom } from "../../../ui/window.shared";
import { tellWindow } from "../link";
import { connect } from "./frame";

/** `closed` runs when it is gone. The result closes it. */
export function open(back: HTMLElement | null, closed: () => void): () => void {
  const frame = h("iframe", { title: "Your accounts", "data-rx-first": true }), rows = h("div", { class: "rows" }, [1, 2, 3].map(() => h("div", null, skeleton("circle", { width: 48 }), skeleton("text")))), off = new AbortController();
  back?.focus({ preventScroll: true }); // the window gives the focus back to what has it now
  const win = openDialog({
    title: "Switch Accounts", size: "s", closed: true,
    css: ".k-wn>.k-bd{position:relative;padding:0;overflow:hidden}.rows{position:absolute;inset:0;padding:0 16px}.rows>:not(.k-fa){display:flex;align-items:center;gap:var(--rx-s3);min-height:64px;padding:var(--rx-s2)}.rows>:not(.k-fa)>:last-child{width:45%}.rows>.k-fa{padding:var(--rx-s2)}iframe{position:relative;display:block;width:100%;height:min(360px,calc(100dvh - 120px));border:0;border-radius:0 0 var(--rx-r3) var(--rx-r3);color-scheme:normal}",
    // never a filter or a fade on the frame: names are masked inside. Tab past the end comes back to the Close button
    body: [rows, frame, h("div", { tabindex: 0, onfocus: () => win.el.querySelector<HTMLElement>("header button")?.focus() })],
    onClose: () => { off.abort(); closed(); void tellWindow(false); },
  });
  win.root.host.id = "rx-acct-switcher";
  const inside = connect(frame, off.signal, {
    beat: () => { unzoom(win.root.host, frame); }, // the page can zoom our window to nothing
    loaded: () => { rows.remove(); frame.focus(); }, // the page inside draws its own
    close: () => win.close(),
  });
  const wait = [...rows.childNodes], tell = (): void => void inside.start(win.body).then((ok) => {
    frame.style.visibility = ok ? "" : "hidden"; // it still gives the window its height
    if (!ok) rows.replaceChildren(failed("Couldn't load your accounts.", null, () => { rows.replaceChildren(...wait); tell(); }));
  });
  tell();
  return win.close;
}
