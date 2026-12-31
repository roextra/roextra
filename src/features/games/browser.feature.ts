// "Play in Browser" between Notify and Playlist: Roblox's own web client, which Roblox offers on some systems only (not on Linux).
// The way in is from MeowerGirl's userscript "Roblox: Play in browser (Linux)". Nothing is asked before a press.
import { h, type Feature, type Start } from "../../core";
import { viewer } from "../../core/net";
import { iWeb } from "../../ui/icons";
import { gameOf } from "./game.shared";
import { ROW, rowButton, rowCss } from "./row-button";

const PLAY = "#game-details-play-button-container", THEIRS = `${PLAY} [data-testid="play-on-web-button"]`;
export const feature: Feature = { on: { id: "hide.playInBrowser", not: true }, pages: ["game"], when: "now" };

// as wide as Favorite, with the longer name over both edges: the row shares out the space between its parts, and the four icons must stand evenly
const BOX = "#rx-gx-webs:not([hidden]){display:flex;justify-content:center;width:44px}#rx-gx-web{flex:none;white-space:nowrap}"
  + `body:has(${PLAY}>.game-play-button-unplayable) #rx-gx-webs{display:none}`; // Roblox says "Unavailable": nobody gets in

export const start: Start = async (ctx) => {
  if (!await ctx.find(ROW) || viewer() === null) return; // the client needs a login
  const id = "rx-gx-web", css = ctx.style(rowCss(id) + BOX), game = await gameOf(ctx);
  if (!game) { css(""); return; }
  const b = rowButton(id, "Play in Browser", iWeb, { "aria-label": "Play in Browser (opens a new tab)" });
  let busy = false;
  ctx.on(b.el, "click", (e) => {
    if (!e.isTrusted || busy) return;
    busy = true;
    void import("./web-client").then((m) => m.openPage(ctx, game)).catch((err: unknown) => { b.failed(err); ctx.after(4000, b.ready); }).finally(() => { busy = false; });
  });
  const li = h("li", { id: "rx-gx-webs" }, b.el);
  ctx.place(li, { at: () => document.querySelector(`${ROW}>.game-follow-button-container`) ?? document.querySelector(`${ROW}>.game-favorite-button-container`) ?? document.querySelector(ROW)?.firstElementChild ?? null, where: "after" });
  ctx.each(THEIRS, () => { li.hidden = true; return () => { li.hidden = false; }; }); // Roblox offers it itself
};
