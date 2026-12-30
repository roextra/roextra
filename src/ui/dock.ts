import { each } from "../core";
import type { Dock } from "./api";
import { reorder } from "./flow.shared";
import { framed } from "./framed";
import { h, mount, use, windows } from "./index";

// The one place for everything that floats over the page: messages, the streamer pill, a launch notice. Three columns at the bottom, newest
// on top, never on Roblox's chat (bottom right), never on each other. The middle one scrolls, and what scrolls cuts off all outside it: so it has
// room for a shadow (44px) and its full height always, or a message would be cut while it leaves or glides.
const CSS = `
.k-dk{position:fixed;inset:auto 0 0;display:grid;grid-template-columns:1fr auto 1fr;align-items:end;gap:16px;width:auto;margin:0;padding:0 16px 16px;border:0;background:none;color:inherit;overflow:visible;pointer-events:none}
.k-dk>div{display:flex;flex-direction:column;align-items:center;gap:8px;min-width:0}.k-dk>:first-child{align-items:start}.k-dk>:last-child{align-items:end}
.k-dk>div:nth-child(2){height:calc(100dvh - var(--rx-top) - 28px);padding:44px;margin:-44px;overflow:auto;scroll-padding:44px;scrollbar-width:thin;visibility:hidden}
.k-dk>div:nth-child(2)>*{flex:none}.k-dk>div:nth-child(2)>:first-child{margin-top:auto}
.k-dk>div>*{pointer-events:auto;visibility:visible;max-width:100%}
[role=alertdialog]>.k-dk{visibility:hidden;--rx-shadow-2:0 0 0 1px var(--rx-line)}`; // over a question the area itself and the soft shadow count as a cover: its button would stay off
type Stand = { el: HTMLElement; host: HTMLElement | null; off: () => void };
let page: Stand | null = null;
const tops = new WeakMap<HTMLElement, Stand>();
/** Without the box around it on Messages and Avatar. */
const CHAT = "#chat-container,.react-chat-root";
const COLUMN = { left: 0, middle: 1, right: 2 } as const;

/** Lift the right column over the chat, whatever size it has now, and keep the middle one left of it. A window may stand on the chat bar instead of the window's edge. */
function clear(s: Stand): void {
  const chat = document.querySelector(CHAT), col = s.el.lastElementChild;
  let up = 0, from = innerWidth;
  for (const c of chat ? [chat, ...chat.children] : []) { const r = c.getBoundingClientRect(); if (r.width > 40 && r.height > 20 && r.width * r.height < innerWidth * innerHeight * 0.6 && r.bottom >= innerHeight - 72) { up = Math.max(up, innerHeight - r.top); from = Math.min(from, r.left); } }
  s.el.style.gridTemplateColumns = up ? `1fr auto minmax(${Math.min(innerWidth - from - 24, innerWidth * 0.45)}px,1fr)` : "";
  if (col instanceof HTMLElement) col.style.marginBottom = up ? `${Math.min(up, innerHeight * 0.7)}px` : "";
}

function stand(): Stand {
  use(CSS);
  const top = windows.at(-1), old = top ? tops.get(top.box) : page;
  if (old?.el.isConnected) return old;
  const el = h("div", { class: "k-dk", role: "region", "aria-label": "Messages from RoExtra", style: framed.seen ? { paddingBottom: "56px" } : null }, // in a frame nobody sees the chat bar over it
    h("div"), h("div"), h("div")), s: Stand = { el, host: null, off: () => {} };
  if (top) {
    tops.set(top.box, s); top.box.append(el);
    // the window goes, its messages stay. One that was already leaving goes with it: moved, it would never finish and stand there for good
    top.closing.add(() => { [...el.children].forEach((c, i) => { const left = [...c.children].filter((e) => !e.matches("[data-rx-leaving]")); if (left.length) up().el.children[i]?.append(...left); }); });
  } else {
    s.host = h("div", { "data-rx-dock": true }); document.body.append(s.host);
    el.popover = "manual";
    mount(s.host).box.append(el);
    const fit = () => clear(s);
    // Share the page observer for late chat and host removal. Only watch chat's own children locally.
    const stop = each(CHAT + ",[data-rx-dock]", (chat) => {
      if (chat === s.host) return () => { if (!chat.isConnected) s.off(); };
      const size = new ResizeObserver(fit);
      const bind = () => {
        size.disconnect();
        for (const c of [chat, ...chat.children]) size.observe(c);
        fit();
      };
      const kids = new MutationObserver(bind);
      kids.observe(chat, { childList: true }); bind();
      return () => { kids.disconnect(); size.disconnect(); fit(); };
    });
    addEventListener("resize", fit);
    s.off = () => { stop(); removeEventListener("resize", fit); };
    page = s;
  }
  clear(s);
  return s;
}

/** Where messages go now, on top of the page. */
function up(): Stand { const s = stand(); if (s.el.popover && !s.el.matches(":popover-open")) s.el.showPopover(); return s; }

/** Nothing left on the page: take the whole thing away again. */
function tidy(): void {
  if (!page || [...page.el.children].some((c) => c.childElementCount)) return;
  page.off(); page.host?.remove(); page = null;
}

export const dock: Dock = (el, side = "middle") => {
  const col = up().el.children[COLUMN[side]] as HTMLElement;
  void reorder(col, () => col.prepend(el));
  let there = true;
  return () => {
    if (!there) return;
    there = false;
    const now = el.parentElement;
    if (now) { now.style.minWidth = `${now.offsetWidth}px`; void reorder(now, () => el.remove()); } // a narrower column would squeeze and cut what leaves
    setTimeout(() => { if (now && !now.querySelector("[data-rx-leaving]")) now.style.minWidth = ""; tidy(); }, 400);
  };
};
/** What stands in the same column as `el`, oldest last. */
export const beside = (el: HTMLElement): HTMLElement[] => [...(el.parentElement?.children ?? [])].filter((c): c is HTMLElement => c instanceof HTMLElement && !c.inert);
