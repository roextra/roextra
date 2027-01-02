import { send } from "../../../core/messages";
import { skeleton } from "../../../ui/flow.shared";
import { openFrame } from "../../../ui/frame.shared";
import { allowWindow } from "./messages";

let shown = false;
export function open(): void {
  if (shown) return;
  shown = true;
  openFrame({
    page: "options/playtime.html", tell: (token) => send(allowWindow, { token }),
    title: "Playtime", label: "Your playtime", size: "xl", lost: "Couldn't load your playtime.",
    css: ".k-wn.k-xl{width:min(900px,100%)}.rows{display:grid;align-content:start;gap:var(--rx-s4);padding:var(--rx-s2) var(--rx-s5)}iframe{height:min(760px,calc(100dvh - 120px))}",
    waiting: [72, 56, 180, 240].map((height) => skeleton("box", { height })),
    onClose: () => { shown = false; },
  });
}
