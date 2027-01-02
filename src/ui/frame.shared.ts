import { reason } from "../core/messages";
import type { Dialog } from "./api";
import { connect, type OwnFrame } from "./frame";
import { LONGEST_HOLD_MS } from "./frame-token";
import { failed } from "./flow.shared";
import { h } from "./index";
import { openDialog, unzoom } from "./window.shared";

type FrameWindow = OwnFrame & { title: string; label: string; size: "s" | "xl"; css: string; waiting: HTMLElement[]; lost: string; onClose(): void };

export function openFrame(o: FrameWindow): Dialog {
  const frame = h("iframe", { title: o.label, "data-rx-first": true }), rows = h("div", { class: "rows" }, o.waiting), off = new AbortController();
  let heldUntil = 0;
  const win = openDialog({
    title: o.title, size: o.size, closed: true, staysOpen: () => performance.now() < heldUntil,
    css: `.k-wn>.k-bd{position:relative;padding:0;overflow:hidden}.rows{position:absolute;inset:0;padding:0 16px}.rows>.k-fa{padding:var(--rx-s2)}iframe{position:relative;display:block;width:100%;border:0;border-radius:0 0 var(--rx-r3) var(--rx-r3);color-scheme:normal}${o.css}`,
    body: [rows, frame, h("div", { tabindex: 0, onfocus: () => win.el.querySelector<HTMLElement>("header button")?.focus() })],
    onClose: () => { off.abort(); o.onClose(); },
  });
  const inside = connect(frame, o, off.signal, {
    beat: () => { unzoom(win.root.host, frame); },
    loaded: () => { rows.remove(); frame.focus(); },
    hold: (on) => { heldUntil = on ? performance.now() + LONGEST_HOLD_MS : 0; },
    close: () => win.close(),
  });
  const start = (): void => void inside.start(win.body).then((ok) => ok ? null : o.lost, (e) => `${o.lost} ${reason(e)}`).then((lost) => {
    frame.style.visibility = lost ? "hidden" : "";
    if (lost) rows.replaceChildren(failed(lost, null, () => { rows.replaceChildren(...o.waiting); start(); }));
  });
  start();
  return win;
}
