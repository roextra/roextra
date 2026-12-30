// A small button in the page's title line that opens one of our windows. The window is loaded by the first press. When Roblox shows no
// title, the button floats at the bottom right, clear of the chat, as in 0.8.0. A title that comes later still gets it.
import { h, type Ctx, type SettingId } from "../../../core";
import { button, mount, type Dialog } from "../../../ui";
import { iChart, iHistory, iSearch, iServer, iTrash } from "../../../ui/icons";

type Window = Pick<Dialog, "close" | "closed">;
const ICONS: Record<string, string> = { "rx-trades": iChart, "rx-spend": iHistory, "rx-inv-open": iSearch, "rx-badges-remove": iTrash, "rx-ps-bulk": iServer };
const TITLE = "#content h1", GRACE = 8000; // Roblox often writes it seconds late, and a button that jumps is worse than one that waits
// Right beside the title's words, inside it, like "Customize Home". Whichever loads first, the page's own button stands first and those of a single tab
// follow it. A hidden one leaves no gap, and one that finds no room starts a line of its own, right below the title's first letter.
const SIDE = "h1:has(>[data-rx-title]){display:flex;flex-wrap:wrap;align-items:center;gap:4px 16px}[data-rx-title]:not([hidden])~[data-rx-title]:not([hidden]){margin-inline-start:-8px}";
/** Page mode opens automatically under a title. Without one, the floating button always opens a window.
 *  `here` limits a button and its window to one tab of the page. */
export async function titleButton(ctx: Ctx, id: string, label: string, open: (inline: boolean, current: () => boolean) => Promise<Window | null>, pageMode: false | { id: SettingId; label: string } = false, here?: () => boolean): Promise<void> {
  let now: Window | null = null, inline = false, turn = 0, busy = false, b: ReturnType<typeof button>;
  const text = () => pageMode && inline ? pageMode.label : label;
  const press = async () => {
    if (busy || ctx.signal.aborted) return;
    if (now) return now.close();
    const mine = ++turn, current = () => turn === mine && !ctx.signal.aborted && here?.() !== false;
    b.set({ busy: busy = true });
    try {
      const d = await open(inline, current);
      if (!d || !current()) return d?.close();
      now = d;
      b.set({ pressed: true, label: text() });
      void d.closed.then(() => { if (now === d) { now = null; b.set({ pressed: false }); } });
    } catch { if (current()) b.set({ label: "Couldn't load, try again" }); }
    finally { if (turn === mine) b.set({ busy: busy = false }); }
  };
  // a new one for each place: the old one is still fading out when the title comes
  let host: HTMLElement | undefined;
  const sync = () => { if (!host) return; host.hidden = here?.() === false; if (host.hidden) now?.close(); };
  const make = (style: string, at?: "row" | "line") => {
    host = h("div", { id, style, "data-rx-title": at });
    sync();
    b = button({ label, icon: ICONS[id], size: "s", pressed: !!now, busy, onPress: () => press() });
    mount(host, { signal: ctx.signal }).box.append(b.el);
    return host;
  };
  ctx.undo(() => now?.close());
  ctx.style(SIDE); ctx.url(() => sync());

  let title = await ctx.find(TITLE, GRACE);
  if (!title && !ctx.signal.aborted) {
    const { dock } = await import("../../../ui/toast.shared");
    if (ctx.signal.aborted) return;
    const host = make("border-radius:var(--rx-r2);background:var(--rx-surface-1);box-shadow:var(--rx-shadow-2)"), leave = dock(host, "right");
    ctx.undo(leave);
    title = await ctx.find(TITLE, 2 ** 31 - 1);
    if (title && !ctx.signal.aborted) { host.removeAttribute("id"); leave(); }
  }
  if (!title || ctx.signal.aborted) return;
  // "row": the title stands in a flex row of Roblox's, and what opens in the page goes below all of it (inventory/panel.ts)
  // a button that is there already knows which: its window may have made the row tall by now
  const other = () => document.querySelector<HTMLElement>(`[data-rx-title]:not(#${id})`), first = other()?.dataset["rxTitle"], row = title.parentElement;
  const inRow = first ? first === "row" : !!row && row.id !== "content" && getComputedStyle(row).display.endsWith("flex") && row.getBoundingClientRect().height <= 120;
  const el = make("", inRow ? "row" : "line");
  ctx.place(el, { at: TITLE, where: "last" });
  if (!here) other()?.before(el);
  if (pageMode) {
    const refresh = () => {
      const next = !!ctx.get(pageMode.id);
      if (inline === next) return;
      inline = next; turn++;
      now?.close(); now = null;
      b.set({ busy: busy = false, pressed: false, label: text() });
      if (inline) void press();
    };
    ctx.watch([pageMode.id], refresh);
    refresh();
  }
}
