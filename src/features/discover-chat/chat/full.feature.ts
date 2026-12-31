// The enlarge button of Roblox's chat fills the page beside the top bar and the left menu.
import type { Feature, Start } from "../../../core";

const OPEN = "reactChatOpenDialogs"; // Roblox's own note per user: which chats are open, and whether the window is enlarged
export const feature: Feature = { on: "always", pages: "*", when: { near: ".react-chat-root" } };
export const start: Start = (ctx) => {
  const set = ctx.style("");
  // Measured: the menu can be narrow, closed, a drawer or a row along the top (look/nav, look/looks)
  const fit = () => {
    const menu = document.querySelector(".left-nav"), m = menu?.checkVisibility({ visibilityProperty: true }) ? menu.getBoundingClientRect() : null, row = !!m && m.width > m.height;
    const top = Math.max(0, document.getElementById("header")?.getBoundingClientRect().bottom ?? 0, row ? m.bottom : 0), left = m && !row ? Math.max(0, m.right) : 0;
    set(`.react-chat-window.react-chat-window-expanded{position:fixed;inset:${top}px 0 0 ${left}px;width:auto;height:auto;border-radius:0}.react-chat-window-expanded .react-chat-top-radius{border-radius:0}`);
  };
  fit();
  ctx.on(window, "resize", fit);
  ctx.on(document, "click", () => { fit(); ctx.after(400, fit); }, { capture: true }); // before the chat grows, and after the menu has slid
  // Roblox would open the next page enlarged too, and the chat would cover it
  ctx.on(window, "pagehide", () => {
    try {
      const all = JSON.parse(localStorage.getItem(OPEN) ?? "{}") as Record<string, { isExpanded?: boolean }>, big = Object.values(all).filter((x) => x?.isExpanded);
      for (const x of big) x.isExpanded = false;
      if (big.length) localStorage.setItem(OPEN, JSON.stringify(all));
    } catch { /* not readable: Roblox's to sort out */ }
  });
};
