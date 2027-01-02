import { h } from "../../../core";
import { skeleton } from "../../../ui/flow.shared";
import { openFrame } from "../../../ui/frame.shared";
import { tellWindow } from "../link";

export function open(back: HTMLElement | null, closed: () => void): () => void {
  back?.focus({ preventScroll: true });
  const win = openFrame({
    page: "options/switcher.html", tell: (token) => tellWindow(true, token),
    title: "Switch Accounts", label: "Your accounts", size: "s", lost: "Couldn't load your accounts.",
    css: ".rows>:not(.k-fa){display:flex;align-items:center;gap:var(--rx-s3);min-height:64px;padding:var(--rx-s2)}.rows>:not(.k-fa)>:last-child{width:45%}iframe{height:min(360px,calc(100dvh - 120px))}",
    waiting: [1, 2, 3].map(() => h("div", null, skeleton("circle", { width: 48 }), skeleton("text"))),
    onClose: () => { closed(); void tellWindow(false); },
  });
  win.root.host.id = "rx-acct-switcher";
  return win.close;
}
