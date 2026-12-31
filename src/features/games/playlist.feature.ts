// The Playlist button in Roblox's Favorite row. The window behind it is discover-chat's and loads when you point at the button.
import { h, type Feature, type Start } from "../../core";
import { viewer } from "../../core/net";
import { gameOf } from "./game.shared";
import { ROW, rowButton, rowCss } from "./row-button";

// The name of discover-chat's attribute, checked by its type: its file is not loaded before a press
const LISTS: typeof import("../discover-chat/public").LISTS = "data-rx-lists";
export const feature: Feature = { on: "discover.playlists", pages: ["game"], when: "now" };

export const start: Start = async (ctx) => {
  if (!await ctx.find(ROW) || viewer() === null) return; // playlists belong to an account
  // before the first paint: Play and the tabs would move
  const css = ctx.style("#rx-gx-favs{display:contents}" + rowCss("rx-gx-pl")), game = await gameOf(ctx);
  if (!game) { css(""); return; }
  const { el: b, failed, ready } = rowButton("rx-gx-pl", "Playlist", "M4 6h16M4 12h9M4 18h9M18 11v8M14 15h8", { "aria-haspopup": "dialog", [LISTS]: "" });
  ctx.on(b, "click", (e) => {
    if (!e.isTrusted) return;
    void import("../discover-chat/public").then((m) => m.openAddToPlaylist(b, { universeId: game.universeId, placeId: game.rootPlaceId, name: game.name })).catch((err: unknown) => { failed(err); ctx.after(4000, ready); });
  });
  const li = h("li", { id: "rx-gx-favs" }, b);
  ctx.place(li, { at: () => { const votes = document.querySelector(`${ROW} > .voting-panel`); return votes?.previousElementSibling ?? document.querySelector(ROW)?.lastElementChild ?? null; }, where: "after" });
};
