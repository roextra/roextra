// "Quick outfits" under Play. Only the button: the window, the question and the wearing are in outfits.ts, loaded on the press.
import { h, type Feature, type Start } from "../../core";
import { viewer } from "../../core/net";
import { button, mount } from "../../ui";
import { iHanger } from "../../ui/icons";

export const feature: Feature = { on: "games.quickOutfits", pages: ["game"], when: "idle", slot: { at: ':is(html:has(meta[name="user-data"][data-userid]:not([data-userid="0"],[data-userid=""])),html[data-user]:not([data-user="0"],[data-user=""])) #game-details-play-button-container', where: "after", height: 44 } }; // the button and 12 px above it

export const start: Start = (ctx) => {
  const uid = viewer();
  if (uid === null || !ctx.slot) return;
  const host = h("div");
  mount(host, { signal: ctx.signal, css: ":host{display:block;padding-top:12px}" }).box.append(
    button({ label: "Quick outfits", icon: iHanger, size: "s", wide: true, onPress: async () => (await import("./outfits")).pickOutfit(ctx, uid) }).el);
  ctx.slot.append(host);
};
