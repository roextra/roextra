// The button on inventory and favorites pages. Nothing is asked before it is pressed, unless the panel takes the page's place.
import type { Feature, Start } from "../../../core";
import { parsePath } from "./path";

export const feature: Feature = { on: "inventory.panel", pages: ["inventory"], when: "dom" };
export const start: Start = async (ctx) => {
  const path = location.pathname, where = parsePath(path) ?? parsePath(path, (await import("../../../core/net")).viewer()); // that file only where the address has no number
  if (!where || ctx.signal.aborted) return;
  const title = where.mode === "favorites" ? "Browse favorites" : "Browse inventory";
  ctx.style("#content #rx-inv:not([inert])~:not(#rx-inv,[data-rx-title]){display:none!important}");
  await (await import("../page/titleButton")).titleButton(ctx, "rx-inv-open", title, async (inline, current) => {
    const { openInventory } = await import("./panel");
    return current() ? openInventory(ctx, { ...where, title }, inline) : null;
  }, { id: "inventory.redesign", label: "RoExtra view" });
};
